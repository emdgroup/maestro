//! The flow against an agent played by the test, over the wire on both sides.

use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Duration;

use agent_client_protocol as acp;
use maestro_protocol::{InterruptTarget, ServerResponse};
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, DuplexStream};
use tokio_util::compat::{TokioAsyncReadCompatExt, TokioAsyncWriteCompatExt};

use super::connection::connect;
use super::{Opening, Start};
use crate::client_sink::ClientSink;
use crate::sessions::{ActiveSession, AgentConnection, AgentConnectionHandle, SessionCommand};

const SOON: Duration = Duration::from_secs(5);

struct Agent {
    from_maestro: tokio::io::Lines<BufReader<DuplexStream>>,
    to_maestro: DuplexStream,
}

impl Agent {
    async fn send(&mut self, message: Value) {
        let line = format!("{message}\n");
        self.to_maestro.write_all(line.as_bytes()).await.unwrap();
    }

    /// The next message from Maestro, which has to be `method`.
    async fn gets(&mut self, method: &str) -> Value {
        let message = self.next().await;
        assert_eq!(message["method"], method, "{message}");
        message
    }

    async fn next(&mut self) -> Value {
        let line = tokio::time::timeout(SOON, self.from_maestro.next_line())
            .await
            .expect("a message from Maestro")
            .unwrap()
            .expect("an open connection");
        serde_json::from_str(&line).unwrap()
    }

    async fn answers(&mut self, request: &Value, result: Value) {
        self.send(json!({ "jsonrpc": "2.0", "id": request["id"], "result": result }))
            .await;
    }

    async fn refuses(&mut self, request: &Value, code: i32, message: &str) {
        let error = json!({ "code": code, "message": message });
        self.send(json!({ "jsonrpc": "2.0", "id": request["id"], "error": error }))
            .await;
    }

    async fn says(&mut self, update: Value) {
        self.send(json!({
            "jsonrpc": "2.0", "method": "session/update",
            "params": { "sessionId": "acp-1", "update": update },
        }))
        .await;
    }

    async fn is(&mut self, state: &str) {
        self.says(json!({ "sessionUpdate": "state_update", "state": state }))
            .await;
    }

    async fn idles(&mut self, stop_reason: &str) {
        self.says(json!({
            "sessionUpdate": "state_update", "state": "idle", "stopReason": stop_reason,
            "_meta": { "quota": { "model_usage": [{ "model": "m" }] } },
        }))
        .await;
    }
}

struct Window(DuplexStream);

impl Window {
    async fn next(&mut self) -> ServerResponse {
        tokio::time::timeout(SOON, maestro_protocol::read_message(&mut self.0))
            .await
            .expect("a message for the window")
            .unwrap()
    }

    async fn update(&mut self) -> Value {
        match self.next().await {
            ServerResponse::SessionUpdate(update) => update.payload,
            other => panic!("expected a session update, got {other:?}"),
        }
    }

    async fn turn_starts(&mut self) {
        let next = self.next().await;
        assert!(matches!(next, ServerResponse::TurnStarted(_)), "{next:?}");
    }

    async fn turn_ends(&mut self) -> maestro_protocol::TurnEnded {
        match self.next().await {
            ServerResponse::TurnEnded(ended) => ended,
            other => panic!("expected the turn to end, got {other:?}"),
        }
    }
}

async fn window() -> (Window, crate::ClientOut) {
    let (ours, theirs) = tokio::io::duplex(1 << 20);
    let sink = ClientSink::detached();
    sink.lock().await.attach(Box::new(ours)).await;
    (Window(theirs), ClientSink::everyone(&sink).await)
}

/// Starts the connection and answers its `initialize` with `result`.
async fn started(out: &crate::ClientOut, result: Value) -> (Agent, Start) {
    let (ours, from_maestro) = tokio::io::duplex(1 << 20);
    let (to_maestro, theirs) = tokio::io::duplex(1 << 20);
    let mut agent = Agent {
        from_maestro: BufReader::new(from_maestro).lines(),
        to_maestro,
    };
    let transport = acp::ByteStreams::new(ours.compat_write(), theirs.compat());
    let (start, ()) = tokio::join!(connect("v2-test", transport, out, async {}), async {
        let asked = agent.gets("initialize").await;
        assert_eq!(asked["params"]["protocolVersion"], 2);
        agent.answers(&asked, result).await;
    });
    (agent, start)
}

fn speaks_v2() -> Value {
    json!({
        "protocolVersion": 2,
        "info": { "name": "played", "version": "1" },
        "capabilities": { "session": { "systemPrompt": {}, "options": {} } },
        "authMethods": [],
    })
}

fn opening<'a>(sid: &str, out: &crate::ClientOut, cwd: &'a str) -> Opening<'a> {
    Opening {
        maestro_session_id: sid.to_string(),
        agent_id: "v2-test",
        cwd,
        additional_directories: &[],
        system_prompt: Some("Be strict."),
        bot_id: None,
        initial: &[],
        stdout: Arc::clone(out),
    }
}

struct Open {
    agent: Agent,
    window: Window,
    session: ActiveSession,
    _connection: Box<AgentConnection>,
    _cwd: tempfile::TempDir,
}

/// A session that is open and idle. `sid` has to be the test's own: turns are kept process-wide.
async fn open(sid: &str) -> Open {
    let (mut window, out) = window().await;
    let (mut agent, start) = started(&out, speaks_v2()).await;
    let Start::Ready(connection) = start else {
        panic!("the agent speaks v2");
    };
    let handle = AgentConnectionHandle::from(&*connection);
    let crate::sessions::AgentLink::V2(link) = &handle.connection else {
        panic!("a v2 connection");
    };
    let dir = tempfile::tempdir().unwrap();
    let cwd = dir.path().to_string_lossy().into_owned();
    let (spawned, ()) = tokio::join!(
        super::create_session(&handle, link, opening(sid, &out, &cwd)),
        async {
            let asked = agent.gets("session/new").await;
            let params = &asked["params"];
            assert_eq!(params["systemPrompt"]["content"][0]["text"], "Be strict.");
            let result = json!({
                "sessionId": "acp-1",
                "configOptions": [{
                    "configId": "model", "name": "Model", "category": "model", "type": "select",
                    "currentValue": "m", "options": [{ "value": "m", "name": "M" }],
                }],
                "availableCommands": [{ "type": "command", "name": "go", "description": "Go" }],
            });
            agent.answers(&asked, result).await;
            // Right behind the answer, and not lost for it.
            agent
                .says(json!({ "sessionUpdate": "usage_update", "used": 1, "size": 2 }))
                .await;
        }
    );
    let spawned = spawned.expect("a session");
    assert_eq!(spawned.acp_session_id, "acp-1");
    assert_eq!(spawned.models.unwrap().current_model_id, "m");
    assert_eq!(spawned.config_options.unwrap()[0]["id"], "model");
    let mut kinds = [window.update().await, window.update().await].map(|update| {
        assert_eq!(update["protocolVersion"], 2);
        update["sessionUpdate"].as_str().unwrap().to_string()
    });
    kinds.sort();
    assert_eq!(kinds, ["available_commands_update", "usage_update"]);
    Open {
        agent,
        window,
        session: spawned.session,
        _connection: connection,
        _cwd: dir,
    }
}

impl Open {
    /// Sends a prompt as far as the agent, which has not answered it yet.
    async fn prompt(&mut self, text: &str) -> Value {
        let command = SessionCommand::Prompt(text.to_string());
        self.session.cmd_tx.send(command).await.ok().unwrap();
        let shown = self.window.update().await;
        assert_eq!(shown["sessionUpdate"], "user_message");
        assert_eq!(shown["content"], text);
        self.window.turn_starts().await;
        let asked = self.agent.gets("session/prompt").await;
        assert_eq!(asked["params"]["prompt"][0]["text"], text);
        asked
    }

    /// Sends a prompt and has the agent take it in and start on it.
    async fn works_on(&mut self, text: &str) {
        let asked = self.prompt(text).await;
        let echo = json!({
            "sessionUpdate": "user_message", "messageId": "u1",
            "content": [{ "type": "text", "text": text }],
        });
        self.agent.says(echo).await;
        self.agent
            .answers(&asked, json!({ "messageId": "u1" }))
            .await;
        self.agent.is("running").await;
    }

    /// Sends a prompt while the agent works, and gives the request and the id it waits under.
    async fn prompt_into_the_turn(&mut self, text: &str) -> (Value, Value) {
        let command = SessionCommand::Prompt(text.to_string());
        self.session.cmd_tx.send(command).await.ok().unwrap();
        let shown = self.window.update().await;
        assert_eq!(shown["content"], text);
        assert!(shown["waitingId"].is_string(), "{shown}");
        let asked = self.agent.gets("session/prompt").await;
        (asked, shown["waitingId"].clone())
    }

    async fn asks_to_stop(&self, target: InterruptTarget) {
        let command = SessionCommand::CancelOne(target);
        self.session.cmd_tx.send(command).await.ok().unwrap();
    }

    fn busy(&self) -> bool {
        self.session.turn_active.load(Ordering::SeqCst)
    }
}

#[tokio::test]
async fn a_turn_runs_from_the_prompt_to_idle() {
    let mut open = open("v2-turn").await;
    open.works_on("hi").await;
    open.agent
        .says(json!({
            "sessionUpdate": "agent_message_chunk", "messageId": "a1",
            "content": { "type": "text", "text": "hello" },
        }))
        .await;
    // The prompt is not shown a second time, so the agent's words are what comes next.
    let said = open.window.update().await;
    assert_eq!(said["sessionUpdate"], "agent_message_chunk");
    assert_eq!(said["protocolVersion"], 2);
    assert!(open.busy());
    open.agent.idles("end_turn").await;
    let ended = open.window.turn_ends().await;
    assert_eq!(ended.stop_reason, "end_turn");
    assert_eq!(ended.model_usage, Some(json!([{ "model": "m" }])));
    assert!(!open.busy());
}

#[tokio::test]
async fn work_the_agent_starts_itself_is_shown_as_a_turn() {
    let mut open = open("v2-own-turn").await;
    open.agent.is("running").await;
    open.window.turn_starts().await;
    assert!(open.busy());
    open.agent.idles("end_turn").await;
    assert_eq!(open.window.turn_ends().await.stop_reason, "end_turn");
}

#[tokio::test]
async fn a_failure_is_told_whether_or_not_the_prompt_was_taken_in() {
    let mut open = open("v2-failures").await;
    open.works_on("hi").await;
    open.agent
        .says(json!({
            "sessionUpdate": "state_update", "state": "idle", "stopReason": "error",
            "error": { "code": -32000, "message": "Authentication required" },
        }))
        .await;
    assert_eq!(open.window.turn_ends().await.stop_reason, "auth_required");

    let asked = open.prompt("again").await;
    open.agent.refuses(&asked, -32603, "no").await;
    assert_eq!(open.window.turn_ends().await.stop_reason, "error");

    open.works_on("more").await;
    open.agent.is("idle").await;
    assert_eq!(open.window.turn_ends().await.stop_reason, "unknown");
}

#[tokio::test]
async fn cancelling_waits_for_the_agent_when_it_works() {
    let mut open = open("v2-cancel").await;
    open.works_on("hi").await;
    let cancel = || SessionCommand::CancelTurn;
    open.session.cmd_tx.send(cancel()).await.ok().unwrap();
    open.agent.gets("session/cancel").await;
    assert!(open.busy());
    open.agent.idles("cancelled").await;
    assert_eq!(open.window.turn_ends().await.stop_reason, "cancelled");

    // Dropped before the agent took it in.
    let asked = open.prompt("again").await;
    open.session.cmd_tx.send(cancel()).await.ok().unwrap();
    open.agent.gets("session/cancel").await;
    open.agent
        .refuses(&asked, -32800, "Request cancelled")
        .await;
    assert_eq!(open.window.turn_ends().await.stop_reason, "cancelled");

    // Nothing to cancel, so the agent is not asked and the window is told at once.
    open.session.cmd_tx.send(cancel()).await.ok().unwrap();
    assert_eq!(open.window.turn_ends().await.stop_reason, "cancelled");
}

#[tokio::test]
async fn a_prompt_sent_into_a_turn_waits_until_the_agent_reads_it_or_lets_go_of_it() {
    let mut open = open("v2-waiting").await;
    open.works_on("hi").await;
    let (asked, id) = open.prompt_into_the_turn("also this").await;
    open.agent
        .answers(&asked, json!({ "messageId": "u2" }))
        .await;
    let taken = open.window.update().await;
    assert_eq!(taken["sessionUpdate"], "prompt_taken");
    assert_eq!(taken["waitingId"], id);

    // Taken back: the agent is asked to, and its refusal is what settles it.
    let (asked, id) = open.prompt_into_the_turn("not this").await;
    let target = InterruptTarget::Prompt(id.as_str().unwrap().to_string());
    open.asks_to_stop(target).await;
    let cancel = open.agent.gets("$/cancel_request").await;
    assert_eq!(cancel["params"]["requestId"], asked["id"]);
    open.agent
        .refuses(&asked, -32800, "Request cancelled")
        .await;
    let dropped = open.window.update().await;
    assert_eq!(dropped["sessionUpdate"], "prompt_dropped");
    assert_eq!(dropped["waitingId"], id);

    // Refused for a reason of the agent's, which the user is told without ending the session.
    let (asked, _) = open.prompt_into_the_turn("nor this").await;
    open.agent.refuses(&asked, -32602, "no").await;
    let dropped = open.window.update().await;
    assert_eq!(dropped["sessionUpdate"], "prompt_dropped");
    assert_eq!(open.window.update().await["sessionUpdate"], "notice");

    assert!(open.busy());
    open.agent.idles("end_turn").await;
    assert_eq!(open.window.turn_ends().await.stop_reason, "end_turn");
}

#[tokio::test]
async fn background_work_is_listed_ahead_of_the_turn_s_end_and_stopped_one_by_one() {
    let mut open = open("v2-background").await;
    open.works_on("hi").await;
    let listed = json!([{ "type": "terminal", "terminalId": "term-1" }]);
    open.agent
        .says(json!({
            "sessionUpdate": "state_update", "state": "idle", "stopReason": "end_turn",
            "background": listed,
        }))
        .await;
    let update = open.window.update().await;
    assert_eq!(update["sessionUpdate"], "background_update");
    assert_eq!(update["protocolVersion"], 2);
    assert_eq!(update["background"], listed);
    assert_eq!(open.window.turn_ends().await.stop_reason, "end_turn");

    open.asks_to_stop(InterruptTarget::Terminal("term-1".into()))
        .await;
    let asked = open.agent.gets("terminal/cancel").await;
    assert_eq!(asked["params"]["terminalId"], "term-1");
    open.agent.answers(&asked, json!({})).await;

    open.asks_to_stop(InterruptTarget::ToolCall("t1".into()))
        .await;
    let asked = open.agent.gets("tool_call/cancel").await;
    assert_eq!(asked["params"]["toolCallId"], "t1");
    open.agent.refuses(&asked, -32602, "it has ended").await;
    let notice = open.window.update().await;
    assert_eq!(notice["sessionUpdate"], "notice");
    assert_eq!(notice["severity"], "error");
}

fn asks(id: u32, subject: Value) -> Value {
    json!({
        "jsonrpc": "2.0", "id": id, "method": "session/request_permission",
        "params": {
            "sessionId": "acp-1", "title": "Run ls?", "subject": subject,
            "options": [{ "optionId": "yes", "name": "Yes", "kind": "allow_once" }],
        },
    })
}

#[tokio::test]
async fn a_permission_request_carries_the_whole_call_and_can_be_withdrawn() {
    let mut open = open("v2-permission").await;
    open.works_on("hi").await;
    open.agent
        .says(json!({
            "sessionUpdate": "tool_call_update", "toolCallId": "t1", "name": "Bash",
            "title": "ls", "kind": "execute", "status": "pending",
        }))
        .await;
    assert_eq!(open.window.update().await["kind"], "execute");

    let subject = json!({
        "type": "tool_call",
        "toolCall": { "toolCallId": "t1", "rawInput": { "command": "ls" } },
    });
    open.agent.send(asks(71, subject.clone())).await;
    let ServerResponse::PermissionRequest(asked) = open.window.next().await else {
        panic!("expected a permission request");
    };
    assert_eq!(asked.payload["protocolVersion"], 2);
    assert_eq!(asked.payload["title"], "Run ls?");
    assert_eq!(asked.payload["toolCall"]["kind"], "execute");
    assert_eq!(asked.payload["toolCall"]["rawInput"]["command"], "ls");
    let mut pending = open.session.pending_permissions.lock().await;
    let (_, answer) = pending.remove(&asked.request_id).unwrap();
    drop(pending);
    answer.send(Some("yes".to_string())).unwrap();
    let answer = open.agent.next().await;
    assert_eq!(answer["id"], 71);
    assert_eq!(
        answer["result"]["outcome"],
        json!({ "outcome": "selected", "optionId": "yes" })
    );

    open.agent.send(asks(72, subject)).await;
    let ServerResponse::PermissionRequest(asked) = open.window.next().await else {
        panic!("expected a permission request");
    };
    open.agent
        .send(json!({
            "jsonrpc": "2.0", "method": "$/cancel_request", "params": { "requestId": 72 },
        }))
        .await;
    let gone = open.window.update().await;
    assert_eq!(gone["sessionUpdate"], "request_withdrawn");
    assert_eq!(gone["requestId"], asked.request_id.as_str());
    let answer = open.agent.next().await;
    assert_eq!(answer["result"]["outcome"]["outcome"], "cancelled");
    assert!(open.session.pending_permissions.lock().await.is_empty());
}

#[tokio::test]
async fn setting_an_option_answers_under_the_names_windows_read() {
    let mut open = open("v2-options").await;
    let command = SessionCommand::SetConfigOption {
        config_id: "fast".to_string(),
        value: "true".to_string(),
        boolean: Some(true),
    };
    open.session.cmd_tx.send(command).await.ok().unwrap();
    let asked = open.agent.gets("session/set_config_option").await;
    assert_eq!(asked["params"]["configId"], "fast");
    assert_eq!(asked["params"]["type"], "boolean");
    assert_eq!(asked["params"]["value"], true);
    let option = json!({
        "configId": "fast", "name": "Fast", "type": "boolean", "currentValue": true,
    });
    open.agent
        .answers(&asked, json!({ "configOptions": [option.clone()] }))
        .await;
    let ServerResponse::ConfigOptionUpdated(updated) = open.window.next().await else {
        panic!("expected the options");
    };
    assert_eq!(updated.config_options[0]["id"], "fast");

    open.agent
        .says(json!({ "sessionUpdate": "config_option_update", "configOptions": [option] }))
        .await;
    assert_eq!(open.window.update().await["configOptions"][0]["id"], "fast");
}

#[tokio::test]
async fn a_session_comes_back_with_its_history_or_is_gone() {
    let (mut window, out) = window().await;
    let (mut agent, start) = started(&out, speaks_v2()).await;
    let Start::Ready(connection) = start else {
        panic!("the agent speaks v2");
    };
    let handle = AgentConnectionHandle::from(&*connection);
    let crate::sessions::AgentLink::V2(link) = &handle.connection else {
        panic!("a v2 connection");
    };
    let load = |sid: &str| {
        super::load_session(&handle, link, "acp-1".to_string(), opening(sid, &out, "/"))
    };
    let (loaded, ()) = tokio::join!(load("v2-load"), async {
        let asked = agent.gets("session/resume").await;
        assert_eq!(asked["params"]["replayFrom"]["type"], "start");
        for update in [
            json!({
                "sessionUpdate": "user_message", "messageId": "u1",
                "content": [{ "type": "text", "text": "before" }],
            }),
            json!({ "sessionUpdate": "replay_complete" }),
            json!({ "sessionUpdate": "state_update", "state": "idle", "stopReason": "end_turn" }),
        ] {
            agent.says(update).await;
        }
        agent.answers(&asked, json!({})).await;
    });
    let (session, ..) = loaded.unwrap().expect("a session");
    let history = window.update().await;
    assert_eq!(history["content"][0]["text"], "before");
    assert!(!session.turn_active.load(Ordering::SeqCst));

    let (loaded, ()) = tokio::join!(load("v2-gone"), async {
        let asked = agent.gets("session/resume").await;
        agent.refuses(&asked, -32002, "Resource not found").await;
    });
    assert!(loaded.unwrap().is_none());
    let ServerResponse::Error(error) = window.next().await else {
        panic!("expected an error");
    };
    assert!(error
        .message
        .starts_with(maestro_protocol::SESSION_GONE_ERROR));
    assert_eq!(error.session_id.as_deref(), Some("v2-gone"));
}

#[tokio::test]
async fn an_agent_that_answers_v1_is_not_used_as_v2() {
    let (_window, out) = window().await;
    let v1 = json!({ "protocolVersion": 1, "agentCapabilities": {} });
    let (_agent, start) = started(&out, v1).await;
    assert!(matches!(start, Start::Older));
}

/// An agent that answers v1 is started again with v1, and the next time with v1 only.
#[tokio::test]
async fn an_agent_that_speaks_only_v1_is_started_with_v1() {
    // Not on every Windows machine.
    let sh = std::process::Command::new("sh")
        .args(["-c", "exit"])
        .status();
    if sh.is_err() {
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    let script = dir.path().join("agent.sh");
    let body = r#"echo x >> "$(dirname "$0")/starts"
while read -r line; do
  id=$(printf '%s' "$line" | sed 's/.*"id":\([^,}]*\).*/\1/')
  printf '{"jsonrpc":"2.0","id":%s,"result":{"protocolVersion":1}}\n' "$id"
done
"#;
    std::fs::write(&script, body).unwrap();
    let args = [script.to_string_lossy().replace('\\', "/")];
    let (_window, out) = window().await;
    for starts in [2, 3] {
        let connection = crate::session::connection::pre_initialize_agent(
            "v1-test",
            "sh",
            &args,
            &Default::default(),
            &dir.path().to_string_lossy(),
            Arc::clone(&out),
        )
        .await
        .expect("a connection");
        assert!(matches!(
            connection.connection,
            crate::sessions::AgentLink::V1(_)
        ));
        let log = std::fs::read_to_string(dir.path().join("starts")).unwrap();
        assert_eq!(log.lines().count(), starts);
    }
}
