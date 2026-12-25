//! Tools an agent calls on Maestro's own MCP server and only the host can answer.
//!
//! `maestro-server` answers the canvas rendering tools and the task tools itself — the first are
//! session updates it already owns the channel for, the second rows it holds. What reaches here is
//! the rest: `canvas_await`, which needs a user, the prompt tools, the automation and template tools
//! in `automation_tools`, and the bot tools in `bot_tools`.

use std::future::Future;
use std::sync::Arc;
use std::time::Duration;
use tauri::Emitter;

use crate::acp::{automation_tools, bot_tools};
use crate::core::AppState;
use maestro_protocol::{HostToolCall, HostToolResult, ServerRequest};
use serde_json::{json, Value};

/// Ceiling on one `canvas_await`, matching the tool's own schema. The shim's gateway connection
/// and the MCP client's tool timeout both sit above this.
const MAX_AWAIT_SECONDS: u64 = 60;
const DEFAULT_AWAIT_SECONDS: u64 = 30;

/// How long a tool that asks the user first waits for them before answering that it is still
/// waiting. Under the 90 seconds the server holds a host call open for.
const CONFIRM_SECONDS: u64 = 60;

/// The option id the confirmation's approving button answers with.
const APPROVE_OPTION: &str = "approve";

/// Run one host tool and send its result back to `maestro-server`.
///
/// Spawned off the reader loop by its callers: `canvas_await` blocks for up to a minute.
pub(crate) async fn handle(app_state: Arc<AppState>, session_id: &str, call: HostToolCall) {
    let outcome = match call.name.as_str() {
        "list_automations" => automation_tools::list_automations(&app_state, session_id).await,
        "get_automation" => {
            automation_tools::get_automation(&app_state, session_id, &call.arguments).await
        }
        "create_automation" => {
            automation_tools::create_automation(&app_state, session_id, &call.arguments).await
        }
        "update_automation" => {
            automation_tools::update_automation(&app_state, session_id, &call.arguments).await
        }
        "delete_automation" => {
            automation_tools::delete_automation(&app_state, session_id, &call.arguments).await
        }
        "run_automation" => automation_tools::run_automation(&app_state, session_id, &call).await,
        "create_bot" => bot_tools::create_bot(&app_state, session_id, &call).await,
        "get_bot" => bot_tools::get_bot(&app_state, session_id, &call.arguments).await,
        "update_bot" => bot_tools::update_bot(&app_state, session_id, &call).await,
        "delete_bot" => bot_tools::delete_bot(&app_state, session_id, &call).await,
        "list_automation_runs" => {
            automation_tools::list_automation_runs(&app_state, session_id, &call.arguments).await
        }
        "get_automation_run" => {
            automation_tools::get_automation_run(&app_state, session_id, &call.arguments).await
        }
        "list_templates" => automation_tools::list_templates(&app_state),
        "get_template" => automation_tools::get_template(&app_state, &call.arguments),
        "update_template" => automation_tools::update_template(&app_state, &call.arguments),
        "save_as_template" => {
            automation_tools::save_as_template(&app_state, session_id, &call.arguments).await
        }
        "delete_template" => automation_tools::delete_template(&app_state, &call.arguments),
        "canvas_await" => canvas_await(&app_state, session_id, &call).await,
        "canvas_create" | "canvas_update" | "canvas_data" => {
            canvas_ack(&app_state, session_id, &call.arguments).await
        }
        other => Err(format!("unknown Maestro tool: {other}")),
    };

    let (result, error) = match outcome {
        Ok(result) => (result, None),
        Err(message) => (Value::Null, Some(message)),
    };
    let reply = ServerRequest::HostToolResult(HostToolResult {
        session_id: call.session_id,
        request_id: call.request_id,
        result,
        error,
    });
    if let Err(e) = crate::acp::write_to_acp_session(&app_state, session_id, &reply).await {
        log::warn!(
            "[acp] could not answer {} for session-{session_id}: {e}",
            call.name
        );
    }
}

const PROMPT_TOOLS: [&str; 5] = [
    "list_prompts",
    "get_prompt",
    "create_prompt",
    "update_prompt",
    "delete_prompt",
];

pub(crate) fn is_prompt_tool(name: &str) -> bool {
    PROMPT_TOOLS.contains(&name)
}

/// The shared collection only: the gateway answers a project's prompts itself.
fn prompt_tool(app_state: &Arc<AppState>, call: &HostToolCall) -> Result<Value, String> {
    let write = !matches!(call.name.as_str(), "list_prompts" | "get_prompt");
    crate::prompts::with_shared(app_state, write, |conn| {
        crate::prompts::tool(conn, &call.name, &call.arguments)
    })
}

/// Answer a shared prompt call on the connection it came in on rather than through the session,
/// which this window may not hold.
pub(crate) async fn answer_prompt_tool(
    app_state: &Arc<AppState>,
    connection_key: crate::acp::ConnectionKey,
    call: HostToolCall,
) {
    let (result, error) = match prompt_tool(app_state, &call) {
        Ok(result) => (result, None),
        Err(message) => (Value::Null, Some(message)),
    };
    let reply = ServerRequest::HostToolResult(HostToolResult {
        session_id: call.session_id,
        request_id: call.request_id,
        result,
        error,
    });
    if let Err(e) =
        crate::acp::connection_server::send_via_server(connection_key, app_state, reply).await
    {
        log::warn!("[acp] could not answer {}: {e}", call.name);
    }
}

/// What `ask_first` shows the user, and what it tells an agent whose user has not answered yet.
pub(super) struct Question {
    pub title: String,
    pub text: String,
    /// The approving button.
    pub approve: &'static str,
    pub pending: &'static str,
}

/// Do `action` once the user has said yes to `question`.
///
/// The question is a permission prompt like any other: the same event, the same sheet, answered
/// through `respond_acp_permission`, which hands the answer back here rather than to the server.
/// The answer is acted on by a task of its own, so a user who replies after this call has given
/// up waiting still gets what they approved.
pub(super) async fn ask_first(
    app_state: &Arc<AppState>,
    session_id: &str,
    call: &HostToolCall,
    question: Question,
    action: impl Future<Output = Result<Value, String>> + Send + 'static,
) -> Result<Value, String> {
    let (answer_tx, answer_rx) = tokio::sync::oneshot::channel::<Value>();
    app_state
        .acp
        .pending_host_tools
        .lock()
        .await
        .insert((session_id.to_string(), call.request_id.clone()), answer_tx);

    let task = {
        let sessions = app_state.acp.sessions.lock().await;
        sessions
            .get(session_id)
            .and_then(|session| session.task_key())
    };
    if let Some(task) = task {
        crate::acp::reader_task::mark_task_blocked(app_state, task).await;
    }

    let payload = json!({
        "toolCall": {
            "toolCallId": call.request_id,
            "title": question.title,
            "kind": "other",
            "content": [{ "type": "text", "text": question.text }],
        },
        "options": [
            { "optionId": "deny", "name": "Deny", "kind": "reject_once" },
            { "optionId": APPROVE_OPTION, "name": question.approve, "kind": "allow_once" },
        ],
    });
    if let Err(e) = app_state.app_handle.emit(
        &format!("acp://permission-request/{session_id}"),
        &json!({ "session_id": session_id, "request_id": call.request_id, "payload": payload }),
    ) {
        log::warn!("[acp] emit permission-request/{session_id} failed: {e}");
    }

    let (done_tx, done_rx) = tokio::sync::oneshot::channel();
    tokio::spawn(async move {
        // A dropped sender is a question nobody answered, which is not a yes.
        let approved =
            matches!(answer_rx.await, Ok(Value::String(option)) if option == APPROVE_OPTION);
        let outcome = if approved {
            action.await
        } else {
            Ok(json!({ "denied": true }))
        };
        if let Err(Err(e)) = done_tx.send(outcome) {
            // Approved after the call gave up waiting, so no agent is left to hear of it.
            log::warn!("[acp] an approved action failed: {e}");
        }
    });

    match tokio::time::timeout(Duration::from_secs(CONFIRM_SECONDS), done_rx).await {
        Ok(Ok(outcome)) => outcome,
        Ok(Err(_)) => Err("the confirmation was dropped".to_string()),
        Err(_) => Ok(json!({ "pending": true, "note": question.pending })),
    }
}

pub(super) async fn session_project_id(
    app_state: &Arc<AppState>,
    session_id: &str,
) -> Result<i32, String> {
    app_state
        .acp
        .sessions
        .lock()
        .await
        .get(session_id)
        .and_then(|session| session.project_id)
        .ok_or_else(|| "this session is not attached to a Maestro project".to_string())
}

/// The branch new work is cut from, in the same order the create dialog resolves it: the
/// project's configured default, else whatever the repository is on.
pub(super) async fn default_base_branch(
    app_state: &Arc<AppState>,
    project_id: i32,
    config: &crate::project::models::ProjectConfig,
) -> String {
    match config.base_branch.clone() {
        Some(branch) => branch,
        None => match crate::core::get_project_with_git_conn(app_state, project_id).await {
            Ok((_, conn)) => crate::git::ops::get_current_branch(&conn)
                .await
                .unwrap_or_else(|_| "main".to_string()),
            Err(_) => "main".to_string(),
        },
    }
}

/// Make a surface's controls live, and return the first thing the user does with them.
///
/// A poll rather than an open wait: MCP clients time tool calls out, so the tool promises at most
/// a minute and tells the agent to call again. Controls answer nothing outside this window, so a
/// click landing between two polls is impossible rather than silently dropped.
///
/// Answer a canvas tool, carrying back whatever that surface's frame has failed at since the last
/// one.
///
/// The surface itself was already drawn by the server, which owns the session-update channel; this
/// arm exists so the agent hears about a blocked asset, an offline CDN or a thrown exception. They
/// arrive on the *next* call by necessity — the frame has not rendered this one yet.
async fn canvas_ack(
    app_state: &Arc<AppState>,
    session_id: &str,
    arguments: &Value,
) -> Result<Value, String> {
    let Some(surface_id) = arguments.get("surfaceId").and_then(Value::as_str) else {
        return Ok(json!({ "ok": true }));
    };
    let drained = app_state
        .acp
        .canvas_errors
        .lock()
        .await
        .remove(&(session_id.to_string(), surface_id.to_string()));
    match drained {
        Some(errors) if !errors.is_empty() => Ok(json!({ "ok": true, "errors": errors })),
        _ => Ok(json!({ "ok": true })),
    }
}

/// `surfaceId` is optional. Omitted, the wait takes whichever canvas the user acts on — they can
/// page between all of them, so tying the wait to one is a guess about where they will look. The
/// event names the surface either way.
async fn canvas_await(
    app_state: &Arc<AppState>,
    session_id: &str,
    call: &HostToolCall,
) -> Result<Value, String> {
    let surface_id = match call.arguments.get("surfaceId") {
        None | Some(Value::Null) => None,
        Some(value) => Some(
            value
                .as_str()
                .ok_or_else(|| format!("surfaceId must be a string, got {value}"))?
                .to_string(),
        ),
    };
    let seconds = call
        .arguments
        .get("timeoutSeconds")
        .and_then(Value::as_u64)
        .unwrap_or(DEFAULT_AWAIT_SECONDS)
        .clamp(1, MAX_AWAIT_SECONDS);

    let key = (session_id.to_string(), call.request_id.clone());
    let (tx, rx) = tokio::sync::oneshot::channel::<Value>();
    app_state
        .acp
        .pending_host_tools
        .lock()
        .await
        .insert(key.clone(), tx);

    let task = {
        let sessions = app_state.acp.sessions.lock().await;
        sessions
            .get(session_id)
            .and_then(|session| session.task_key())
    };
    if let Some(task) = task {
        crate::acp::reader_task::mark_task_blocked(app_state, task).await;
    }

    // `surface_id` is null for a wait that takes any surface; the panel reads it that way.
    if let Err(e) = app_state.app_handle.emit(
        &format!("acp://canvas-await/{}", session_id),
        &json!({ "request_id": call.request_id, "surface_id": surface_id }),
    ) {
        log::warn!("[acp] emit canvas-await/{session_id} failed: {e}");
    }

    let outcome = match tokio::time::timeout(Duration::from_secs(seconds), rx).await {
        Ok(Ok(event)) => json!({ "event": event }),
        // Dropped sender: the entry was taken out by something other than an answer.
        Ok(Err(_)) => json!({ "timeout": true }),
        Err(_) => {
            app_state.acp.pending_host_tools.lock().await.remove(&key);
            json!({ "timeout": true })
        }
    };

    if let Err(e) = app_state.app_handle.emit(
        &format!("acp://canvas-await-ended/{}", session_id),
        &json!({ "request_id": call.request_id }),
    ) {
        log::warn!("[acp] emit canvas-await-ended/{session_id} failed: {e}");
    }
    crate::acp::prompt_handlers::clear_task_blocked(app_state, task).await;

    Ok(outcome)
}
