//! Loopback gateway from the per-session MCP shims back into the running server.
//!
//! Each shim (`maestro mcp`, see `mcp_stdio`) opens one short-lived TCP connection per tool call.
//! The listener is bound to `127.0.0.1` only and every request carries a token minted at startup
//! and handed to the shim as an environment variable on its `McpServerStdio` entry — any other
//! local process can connect, so the token is what decides whether it is answered.
//!
//! Canvas calls are answered here: they are session updates, and the server already owns that
//! channel. So are the task tools, from the project store, so an agent can reach its board with no
//! window open. The prompt tools are split: the project's collection is answered here, the shared
//! one is forwarded (see `prompt_call`). Everything else is forwarded to Tauri as a
//! `HostToolCall` and parked in `PendingHostTools` until the matching `HostToolResult` comes back.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, OnceLock};

use maestro_protocol::{HostToolCall, HostToolResult, ServerResponse, SessionUpdate};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::sync::{mpsc, oneshot};

use crate::helpers::send_response;
use crate::project_store::Store;
use crate::send_diag;
use crate::sessions::SessionMap;

mod loop_tools;
mod prompt_tools;
pub(crate) mod task_tools;

use prompt_tools::{prompt_call, PROMPT_TOOLS};
use task_tools::{task_tool, TASK_TOOLS};

/// What the MCP shim writes to the gateway, framed with `write_frame`. The reply is a bare
/// [`HostToolResult`].
///
/// The token is checked before anything else is read from the call: the listener is on loopback,
/// which any local process can reach.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct GatewayRequest {
    pub token: String,
    pub call: HostToolCall,
}

/// Environment variables the `McpServerStdio` entry carries to the shim.
pub const MCP_GATEWAY_PORT_ENV: &str = "MAESTRO_MCP_PORT";
pub const MCP_GATEWAY_TOKEN_ENV: &str = "MAESTRO_MCP_TOKEN";
pub const MCP_GATEWAY_SESSION_ENV: &str = "MAESTRO_MCP_SESSION";
/// Set, to the bot's id, only for a session that runs as a bot: the shim lists the memory tools
/// then. Carried on the entry because `tools/list` comes while `session/new` is still in flight,
/// before the session is in the map for the gateway to look up.
pub const MCP_GATEWAY_BOT_ENV: &str = "MAESTRO_MCP_BOT";

/// Name of the MCP server Maestro injects. A `.mcp.json` entry using it is skipped.
pub const MCP_SERVER_NAME: &str = "maestro";

/// A call waiting for an answer, and where to send it.
pub(crate) type GatewayItem = (HostToolCall, oneshot::Sender<HostToolResult>);

/// Host-bound calls in flight, keyed by the id the server assigned them. The session id is kept
/// alongside the sender so `Cancel` can fail everything a closing session was waiting on.
pub(crate) type PendingHostTools = HashMap<String, (String, oneshot::Sender<HostToolResult>)>;

/// Port and token of the running gateway, once it has bound. `None` if binding failed, in which
/// case no `maestro` MCP server is injected and sessions run without canvas or task tools.
static GATEWAY: OnceLock<(u16, String)> = OnceLock::new();

/// How long a shim gets to send its request after connecting.
const READ_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(5);
/// How long the host gets to answer before the call is failed.
const HOST_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(90);

pub(crate) fn gateway_address() -> Option<&'static (u16, String)> {
    GATEWAY.get()
}

/// Bind the gateway and start accepting. Returns the channel the main loop reads calls from.
pub(crate) async fn start() -> Option<mpsc::Receiver<GatewayItem>> {
    let listener = match tokio::net::TcpListener::bind(("127.0.0.1", 0)).await {
        Ok(listener) => listener,
        Err(e) => {
            send_diag(
                "warn",
                format!("[mcp] cannot bind the MCP gateway, canvas and task tools are off: {e}"),
            );
            return None;
        }
    };
    let port = match listener.local_addr() {
        Ok(addr) => addr.port(),
        Err(e) => {
            send_diag(
                "warn",
                format!("[mcp] cannot read the gateway address: {e}"),
            );
            return None;
        }
    };
    let token = uuid::Uuid::new_v4().to_string();
    if GATEWAY.set((port, token.clone())).is_err() {
        return None;
    }

    let (tx, rx) = mpsc::channel::<GatewayItem>(16);
    tokio::spawn(async move {
        loop {
            let Ok((stream, _)) = listener.accept().await else {
                break;
            };
            let tx = tx.clone();
            let token = token.clone();
            tokio::spawn(async move {
                serve_connection(stream, token, tx).await;
            });
        }
    });
    send_diag(
        "info",
        format!("[mcp] gateway listening on 127.0.0.1:{port}"),
    );
    Some(rx)
}

async fn serve_connection(
    mut stream: tokio::net::TcpStream,
    token: String,
    tx: mpsc::Sender<GatewayItem>,
) {
    let request = match tokio::time::timeout(
        READ_TIMEOUT,
        maestro_protocol::read_frame::<_, GatewayRequest>(&mut stream),
    )
    .await
    {
        Ok(Ok(request)) => request,
        Ok(Err(e)) => {
            send_diag("warn", format!("[mcp] unreadable gateway request: {e}"));
            return;
        }
        Err(_) => {
            send_diag("warn", "[mcp] gateway request timed out before it arrived");
            return;
        }
    };

    if request.token != token {
        send_diag(
            "warn",
            format!(
                "[mcp] rejected a gateway request for {:?} with a bad token",
                request.call.name
            ),
        );
        reply(&mut stream, fail(&request.call, "unauthorized")).await;
        return;
    }

    let call = request.call;
    let (reply_tx, reply_rx) = oneshot::channel::<HostToolResult>();
    if tx.send((call.clone(), reply_tx)).await.is_err() {
        reply(&mut stream, fail(&call, "Maestro is shutting down")).await;
        return;
    }

    let result = match tokio::time::timeout(HOST_TIMEOUT, reply_rx).await {
        Ok(Ok(result)) => result,
        Ok(Err(_)) => fail(&call, "Maestro dropped the call"),
        Err(_) => fail(&call, "host did not answer"),
    };
    reply(&mut stream, result).await;
}

async fn reply(stream: &mut tokio::net::TcpStream, result: HostToolResult) {
    if let Err(e) = maestro_protocol::write_frame(stream, &result).await {
        send_diag("warn", format!("[mcp] cannot answer the shim: {e}"));
    }
}

fn fail(call: &HostToolCall, message: &str) -> HostToolResult {
    HostToolResult {
        session_id: call.session_id.clone(),
        request_id: call.request_id.clone(),
        result: serde_json::Value::Null,
        error: Some(message.to_string()),
    }
}

/// Answer a call from a shim, or park it until the host answers.
pub(crate) async fn handle_host_tool_call(
    call: HostToolCall,
    reply_tx: oneshot::Sender<HostToolResult>,
    sessions: &SessionMap,
    project_store: Option<&Store>,
    automation_store: Option<&crate::automation_runner::Store>,
    pending_host_tools: &mut PendingHostTools,
    stdout: &crate::ClientOut,
) {
    // Not "no longer open": the shim is handed its session id while `session/new` is still in
    // flight, so an id absent from the map may be one that has not been registered yet.
    let Some(session) = sessions.get(&call.session_id) else {
        let _ = reply_tx.send(fail(&call, "no Maestro session with this id is open"));
        return;
    };

    if crate::look_around::is(&call.session_id) {
        if !crate::look_around::ALLOWED_TOOLS.contains(&call.name.as_str()) {
            let message = "A look-around only reads and suggests; this tool is refused";
            let _ = reply_tx.send(fail(&call, message));
            return;
        }
        if call.name == "suggest" {
            let answer = crate::look_around::suggest_call(&call, automation_store).await;
            let _ = reply_tx.send(match answer {
                Ok(()) => HostToolResult {
                    session_id: call.session_id.clone(),
                    request_id: call.request_id.clone(),
                    result: serde_json::json!({ "text": "Suggested." }),
                    error: None,
                },
                Err(message) => fail(&call, &message),
            });
            return;
        }
    } else if call.name == "suggest" {
        let _ = reply_tx.send(fail(&call, "Only a look-around can suggest"));
        return;
    }

    if crate::memory_tidy::is(&call.session_id) {
        let answer = match call.name.as_str() {
            "rewrite_memory" => crate::memory_tidy::rewrite_call(&call, automation_store).await,
            _ => Err("A memory tidy-up may only call rewrite_memory; this tool is refused".into()),
        };
        let _ = reply_tx.send(match answer {
            Ok(text) => HostToolResult {
                session_id: call.session_id.clone(),
                request_id: call.request_id.clone(),
                result: serde_json::json!({ "text": text }),
                error: None,
            },
            Err(message) => fail(&call, &message),
        });
        return;
    } else if call.name == "rewrite_memory" {
        let _ = reply_tx.send(fail(&call, "Only a memory tidy-up can rewrite memory"));
        return;
    }

    if crate::bot_memory::MEMORY_TOOLS.contains(&call.name.as_str()) {
        let meta = session.project.as_ref().map(|project| &project.meta);
        let answer = memory_call(
            &call,
            meta.and_then(|meta| meta.bot_id.as_deref()),
            meta.and_then(|meta| meta.session_name.as_deref()),
            automation_store,
        )
        .await;
        let _ = reply_tx.send(match answer {
            Ok(line) => HostToolResult {
                session_id: call.session_id.clone(),
                request_id: call.request_id.clone(),
                result: serde_json::json!({ "line": line }),
                error: None,
            },
            Err(message) => fail(&call, &message),
        });
        return;
    }

    // A bot's runs are unattended, so one that could make bots could make them without end. The
    // shim does not list these there either.
    if crate::mcp_stdio::BOT_ADMIN_TOOLS.contains(&call.name.as_str())
        && session
            .project
            .as_ref()
            .is_some_and(|project| project.meta.bot_id.is_some())
    {
        let _ = reply_tx.send(fail(&call, "A bot cannot manage bots; ask the user to"));
        return;
    }

    if call.name == "list_bots" {
        let project = session.project.as_ref();
        let answer = crate::handoffs::list_bots_call(
            project.and_then(|project| project.meta.bot_id.as_deref()),
            project.map(|project| project.project_path.as_str()),
            automation_store,
        )
        .await;
        let _ = reply_tx.send(match answer {
            Ok(text) => HostToolResult {
                session_id: call.session_id.clone(),
                request_id: call.request_id.clone(),
                result: serde_json::json!({ "text": text }),
                error: None,
            },
            Err(message) => fail(&call, &message),
        });
        return;
    }

    if call.name == "leave_question" {
        let answer = leave_question(&call, session, project_store, automation_store).await;
        let _ = reply_tx.send(match answer {
            Ok(project_path) => {
                crate::helpers::broadcast(
                    stdout,
                    ServerResponse::AsksChanged(maestro_protocol::ProjectRef { project_path }),
                )
                .await;
                HostToolResult {
                    session_id: call.session_id.clone(),
                    request_id: call.request_id.clone(),
                    result: serde_json::json!({ "text": "Asked. End your turn." }),
                    error: None,
                }
            }
            Err(message) => fail(&call, &message),
        });
        return;
    }

    if PROMPT_TOOLS.contains(&call.name.as_str()) {
        let project_path = session
            .project
            .as_ref()
            .map(|project| project.project_path.clone());
        prompt_call(
            call,
            reply_tx,
            project_path,
            project_store.cloned(),
            pending_host_tools,
            stdout,
        )
        .await;
        return;
    }

    // Off the loop: `create_task` reads the project's settings and runs `git`.
    if TASK_TOOLS.contains(&call.name.as_str()) {
        let binding = session.project.as_ref().map(|project| SessionTask {
            project_path: project.project_path.clone(),
            task_id: project.meta.task_id,
            loop_session: crate::loop_engine::session_of(session),
        });
        let store = project_store.cloned();
        let automations = automation_store.cloned();
        let stdout = Arc::clone(stdout);
        let bot_id = session
            .project
            .as_ref()
            .and_then(|project| project.meta.bot_id.clone());
        tokio::spawn(async move {
            // A task an automation's agent creates says which run it came from. One a bot creates
            // is the bot's, and so is a comment it writes.
            let (draft, bot) =
                match (&automations, call.name.as_str()) {
                    (Some(automations), "create_task" | "comment_task") => {
                        let conn = automations.lock().await;
                        let draft = crate::automations::run_for_session(&conn, &call.session_id)
                            .map(|run| maestro_protocol::TaskDraft {
                                automation: run.automation_name,
                                run: run.ordinal,
                            });
                        let bot = bot_id.and_then(|id| crate::bots::get(&conn, &id).ok().flatten());
                        (draft, bot)
                    }
                    _ => (None, None),
                };
            let answered = task_tool(store, binding, &call.name, &call.arguments, draft, bot).await;
            let result = match answered {
                Ok((result, pushes)) => {
                    for push in pushes {
                        crate::helpers::broadcast(&stdout, push).await;
                    }
                    HostToolResult {
                        session_id: call.session_id.clone(),
                        request_id: call.request_id.clone(),
                        result,
                        error: None,
                    }
                }
                Err(message) => fail(&call, &message),
            };
            let _ = reply_tx.send(result);
        });
        return;
    }

    // A canvas call is a session update — the server owns that channel, so the surface is drawn
    // from here. It is *also* forwarded to the host below, whose answer carries back whatever the
    // frame has failed at; the agent never sees its own surface and this is the only way it hears.
    if crate::mcp_stdio::is_canvas_tool(&call.name) {
        let payload = crate::mcp_stdio::canvas_payload(&call.name, &call.arguments);
        if let Err(e) = send_response(
            stdout,
            &ServerResponse::SessionUpdate(SessionUpdate {
                session_id: call.session_id.clone(),
                payload,
            }),
        )
        .await
        {
            let _ = reply_tx.send(fail(&call, &format!("cannot reach Maestro: {e}")));
            return;
        }
    }

    let mut arguments = call.arguments.clone();
    if AUTOMATION_WRITE_TOOLS.contains(&call.name.as_str()) {
        let bot_id = session
            .project
            .as_ref()
            .and_then(|project| project.meta.bot_id.clone());
        let bot = match (bot_id, automation_store) {
            (Some(id), Some(store)) => crate::bots::get(&*store.lock().await, &id).ok().flatten(),
            _ => None,
        };
        stamp_bot(&call.name, &mut arguments, bot.as_ref());
    }
    forward(&call, arguments, reply_tx, pending_host_tools, stdout).await;
}

/// The automation tools that make, change or delete one.
const AUTOMATION_WRITE_TOOLS: [&str; 3] = [
    "create_automation",
    "update_automation",
    "delete_automation",
];

/// Say which bot, if any, the session calling an automation tool runs as, in `bot_id`: the host
/// makes the automation that bot's, and lets it change only the bot's own. Never the agent's say,
/// so whatever it passed there goes. A bot's new automation runs on the bot's agent unless the
/// agent named one.
fn stamp_bot(tool: &str, arguments: &mut Value, bot: Option<&maestro_protocol::Bot>) {
    let Some(object) = arguments.as_object_mut() else {
        return;
    };
    object.remove("bot_id");
    let Some(bot) = bot else {
        return;
    };
    object.insert("bot_id".into(), bot.id.clone().into());
    if tool == "create_automation" && !object.contains_key("agent_id") {
        object.insert("agent_id".into(), bot.agent_id.clone().into());
        for (field, value) in [
            ("model", &bot.model),
            ("effort", &bot.effort),
            ("permission_mode", &bot.permission_mode),
        ] {
            if let Some(value) = value {
                object.entry(field).or_insert_with(|| value.clone().into());
            }
        }
    }
}

/// Record a `leave_question` and mark the session waiting. Answers with the project's path.
async fn leave_question(
    call: &HostToolCall,
    session: &crate::sessions::ActiveSession,
    project_store: Option<&Store>,
    automation_store: Option<&crate::automation_runner::Store>,
) -> Result<String, String> {
    let project = session
        .project
        .as_ref()
        .ok_or("This session has no project, so it cannot leave a question")?;
    let (context, questions) = crate::asks::parse(&call.arguments)?;
    let run = match automation_store {
        Some(store) => crate::automations::run_for_session(&*store.lock().await, &call.session_id),
        None => None,
    };
    let project_path = crate::project_path::canonical_project_path(&project.project_path);
    let store = project_store.ok_or(crate::project_store::UNAVAILABLE)?;
    crate::asks::insert(
        &*store.lock().await,
        crate::asks::NewAsk {
            project_path: &project_path,
            session_id: &call.session_id,
            run_id: run.as_ref().map(|run| run.id.as_str()),
            task_id: project.meta.task_id,
            bot_id: project.meta.bot_id.as_deref(),
            context,
            questions,
        },
    )?;
    crate::asks::set_waiting(&call.session_id, true);
    Ok(project_path)
}

/// `remember` or `forget` for the bot a session runs as. Answers with the line written or removed.
async fn memory_call(
    call: &HostToolCall,
    bot_id: Option<&str>,
    session_name: Option<&str>,
    automation_store: Option<&crate::automation_runner::Store>,
) -> Result<String, String> {
    let bot_id = bot_id.ok_or("This session is not a bot's, so it has no memory")?;
    let store = automation_store.ok_or(crate::automations::UNAVAILABLE)?;
    let (bot, run) = {
        let conn = store.lock().await;
        let bot = crate::bots::get(&conn, bot_id)?;
        (
            bot,
            crate::automations::run_for_session(&conn, &call.session_id),
        )
    };
    let bot = bot.ok_or("This bot has been deleted")?;
    let home = crate::bots::home(&bot.project_path, &bot.slug);
    let text = call
        .arguments
        .get("text")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let topic = call.arguments.get("topic").and_then(Value::as_str);
    if call.name == "forget" {
        return crate::bot_memory::forget(&home, text, topic);
    }
    let source = match (run, session_name) {
        (Some(run), _) => format!("run {} #{}", run.automation_name, run.ordinal.unwrap_or(1)),
        (None, Some(name)) => format!("session {name}"),
        (None, None) => "a session".to_string(),
    };
    let today = chrono::Local::now().format("%Y-%m-%d").to_string();
    crate::bot_memory::remember(&home, text, topic, &source, &today)
}

/// Send `call` to the host with `arguments`, and park `reply_tx` for its answer. A failure to send
/// is answered on `reply_tx` at once.
async fn forward(
    call: &HostToolCall,
    arguments: Value,
    reply_tx: oneshot::Sender<HostToolResult>,
    pending_host_tools: &mut PendingHostTools,
    stdout: &crate::ClientOut,
) {
    let forwarded = host_call(call, arguments);
    let request_id = forwarded.request_id.clone();
    if let Err(e) = send_response(stdout, &ServerResponse::HostToolCall(forwarded)).await {
        let _ = reply_tx.send(fail(call, &format!("cannot reach Maestro: {e}")));
        return;
    }
    pending_host_tools.insert(request_id, (call.session_id.clone(), reply_tx));
}

/// `call` as the host sees it: `arguments`, and an id of the server's own.
fn host_call(call: &HostToolCall, arguments: Value) -> HostToolCall {
    static NEXT_ID: AtomicU64 = AtomicU64::new(0);
    HostToolCall {
        session_id: call.session_id.clone(),
        request_id: format!("host-{}", NEXT_ID.fetch_add(1, Ordering::Relaxed)),
        name: call.name.clone(),
        arguments,
    }
}

/// Send a shared prompt call to one window, and park a receiver for its answer. Any window can
/// answer it, held session or not, so it goes to exactly one or two would race. `None` when no
/// window is attached to take it.
async fn forward_to_one(
    call: &HostToolCall,
    arguments: Value,
    pending_host_tools: &mut PendingHostTools,
    stdout: &crate::ClientOut,
) -> Option<oneshot::Receiver<HostToolResult>> {
    let forwarded = host_call(call, arguments);
    let request_id = forwarded.request_id.clone();
    let message = ServerResponse::HostToolCall(forwarded);
    let buf = match maestro_protocol::encode_message(None, &message) {
        Ok(buf) => buf,
        Err(e) => {
            send_diag("warn", format!("[mcp] cannot encode a host call: {e}"));
            return None;
        }
    };
    if !stdout
        .lock()
        .await
        .write_to_one(&call.session_id, &buf)
        .await
    {
        return None;
    }
    let (tx, rx) = oneshot::channel();
    pending_host_tools.insert(request_id, (call.session_id.clone(), tx));
    Some(rx)
}

/// The project a calling session belongs to, and the task it was started for.
struct SessionTask {
    project_path: String,
    task_id: Option<i32>,
    /// What the session is to its task's loop, when it is one of the loop's own.
    loop_session: Option<crate::loop_engine::LoopSession>,
}

impl SessionTask {
    /// Whether `task_id` is the loop this session works for: it may not see that loop's commands
    /// or sealed paths, which would let it game the checks, nor change its task.
    fn owns_loop(&self, task_id: i32) -> bool {
        self.loop_session.is_some() && self.task_id == Some(task_id)
    }
}

/// Fail every call a closing session was waiting on, so its shim is not left hanging.
pub(crate) fn cancel_session(pending_host_tools: &mut PendingHostTools, session_id: &str) {
    let ids: Vec<String> = pending_host_tools
        .iter()
        .filter(|(_, (session, _))| session == session_id)
        .map(|(id, _)| id.clone())
        .collect();
    for id in ids {
        if let Some((session, sender)) = pending_host_tools.remove(&id) {
            let _ = sender.send(HostToolResult {
                session_id: session,
                request_id: id,
                result: serde_json::Value::Null,
                error: Some("session closed".to_string()),
            });
        }
    }
}

#[cfg(test)]
mod tests;
