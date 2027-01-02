//! What Maestro asks of an open session: prompts, settings, cancelling and closing.

use std::sync::Arc;

use acp::v2::schema::{
    CancelSessionNotification, CancelTerminalRequest, CancelToolCallRequest, CloseSessionRequest,
    ContentBlock, PromptRequest, SessionConfigOptionValue, SetSessionConfigOptionRequest,
};
use agent_client_protocol as acp;
use maestro_protocol::{ConfigOptionUpdatedResponse, InterruptTarget, ServerResponse, TurnEnded};
use serde_json::{json, Value};
use tokio::sync::mpsc;

use super::handlers::{end_turn, prompt_refused, tell, tell_failure};
use super::{convert, lock, Link, Session};
use crate::send_response;
use crate::session::command_loop::{announce_prompt, announce_turn, serialize_config_options};
use crate::sessions::{SessionCommand, SessionRouter};

/// The counterpart of `session::command_loop::run_command_loop`.
pub(super) async fn run(
    mut commands: mpsc::Receiver<SessionCommand>,
    link: Link,
    acp_sid: String,
    session: Arc<Session>,
    router: Arc<SessionRouter>,
    out: crate::ClientOut,
) {
    let cx = &link.cx;
    let sid = session.maestro_sid.clone();
    while let Some(command) = commands.recv().await {
        match command {
            SessionCommand::CloseSession => {
                let _ = tokio::time::timeout(
                    std::time::Duration::from_secs(5),
                    cx.send_request(CloseSessionRequest::new(acp_sid.clone()))
                        .block_task(),
                )
                .await;
                break;
            }
            SessionCommand::Prompt(text) => {
                let content = vec![ContentBlock::from(text.as_str())];
                if !prompt(cx, &acp_sid, &session, content, text.into(), &out).await {
                    break;
                }
            }
            SessionCommand::PromptStructured(blocks) => {
                let content = blocks
                    .iter()
                    .filter_map(|block| serde_json::from_value(block.clone()).ok())
                    .collect();
                if !prompt(cx, &acp_sid, &session, content, blocks.into(), &out).await {
                    break;
                }
            }
            SessionCommand::CancelOne(target) => cancel_one(cx, &acp_sid, &session, target, &out),
            SessionCommand::CancelTurn => {
                crate::turn::note_interrupted(&sid);
                if session.turns(|turns| turns.can_cancel()) {
                    let _ = cx.send_notification(CancelSessionNotification::new(acp_sid.clone()));
                    continue;
                }
                // The agent has nothing to cancel and would never answer, so it is ended here, or
                // the window would show it working for ever.
                let ended = TurnEnded {
                    session_id: sid.clone(),
                    stop_reason: "cancelled".to_string(),
                    usage: None,
                    model_usage: None,
                };
                match session.turns(|turns| turns.abandon()) {
                    Some(turn) => end_turn(turn, ended, &out).await,
                    None => {
                        let _ = send_response(&out, &ServerResponse::TurnEnded(ended)).await;
                    }
                }
            }
            // The same request in both versions, and not waited on: a prompt behind it must not be
            // held up by a slow answer.
            SessionCommand::SetTitle(title) => {
                let request = acp::v1::schema::SetSessionTitleRequest::new(
                    acp::v1::schema::SessionId::new(acp_sid.clone()),
                    title.clone(),
                );
                let (sid, out) = (sid.clone(), Arc::clone(&out));
                let sent = cx
                    .send_request(request)
                    .on_receiving_result(async move |result| {
                        crate::session_title::answered(&sid, &title, result, &out).await;
                        Ok(())
                    });
                if let Err(e) = sent {
                    crate::send_diag("warn", format!("[title] could not name the session: {e}"));
                }
            }
            SessionCommand::SetModel(value) => {
                let id = crate::sessions::MODEL_OPTION.to_string();
                set_option(cx, &acp_sid, &sid, id, value, None, &out).await;
            }
            SessionCommand::SetMode(value) => {
                let id = crate::sessions::MODE_OPTION.to_string();
                set_option(cx, &acp_sid, &sid, id, value, None, &out).await;
            }
            SessionCommand::SetConfigOption {
                config_id,
                value,
                boolean,
            } => set_option(cx, &acp_sid, &sid, config_id, value, boolean, &out).await,
        }
    }
    router.unregister(&acp_sid).await;
    lock(&link.sessions).remove(&sid);
    crate::helpers::forget_session(&sid);
}

/// Asks the agent to stop one thing. What came of it shows in that thing's own updates, so only a
/// refusal is told here.
fn cancel_one(
    cx: &acp::v2::ConnectionTo<acp::Agent>,
    acp_sid: &str,
    session: &Session,
    target: InterruptTarget,
    out: &crate::ClientOut,
) {
    let (sid, out) = (session.maestro_sid.clone(), Arc::clone(out));
    let refused = async move |error: Option<acp::Error>| {
        if let Some(e) = error {
            tell_failure(&out, &sid, "The agent could not stop it", &e).await;
        }
        Ok(())
    };
    let sent = match target {
        InterruptTarget::Subagent(child) => {
            cx.send_notification(CancelSessionNotification::new(child))
        }
        InterruptTarget::Terminal(id) => cx
            .send_request(CancelTerminalRequest::new(acp_sid.to_string(), id))
            .on_receiving_result(async move |result| refused(result.err()).await),
        InterruptTarget::ToolCall(id) => cx
            .send_request(CancelToolCallRequest::new(acp_sid.to_string(), id))
            .on_receiving_result(async move |result| refused(result.err()).await),
        // The prompt itself is answered: refused when this came in time, taken in when not.
        InterruptTarget::Prompt(id) => match lock(&session.state).waiting.get(&id) {
            Some(request) => cx.send_cancel_request(request.clone()),
            None => Ok(()),
        },
    };
    if let Err(e) = sent {
        crate::send_diag("warn", format!("[session] could not ask for a stop: {e}"));
    }
}

/// Sends one prompt. `false` when the connection is gone, which ends the loop.
async fn prompt(
    cx: &acp::v2::ConnectionTo<acp::Agent>,
    acp_sid: &str,
    session: &Arc<Session>,
    content: Vec<ContentBlock>,
    shown: Value,
    out: &crate::ClientOut,
) -> bool {
    let sid = &session.maestro_sid;
    crate::send_diag("info", format!("[prompt] sent session={sid}"));
    crate::turn::note_turn_started(sid);
    let joins = session.turns(|turns| {
        let open = turns.is_open();
        turns.prompted();
        open
    });
    // When an agent at work reads a prompt is up to the agent, so the window shows it as waiting.
    let waiting = joins.then(|| uuid::Uuid::new_v4().to_string());
    announce_prompt(out, sid, shown, waiting.as_deref()).await;
    if !joins {
        announce_turn(out, sid).await;
    }
    let request = cx.send_request(PromptRequest::new(acp_sid.to_string(), content));
    if let Some(id) = &waiting {
        let request = request.id().clone();
        lock(&session.state).waiting.insert(id.clone(), request);
    }
    let answered = (Arc::clone(session), Arc::clone(out), waiting.clone());
    // Handled before the updates behind the answer, which may already end the turn.
    let sent = request.on_receiving_result(async move |result| {
        let (session, out, waiting) = answered;
        let taken = result.is_ok();
        settle(&session, waiting.as_deref(), taken, &out).await;
        match result {
            Ok(_) => session.turns(|turns| turns.taken()),
            Err(e) => prompt_refused(&session, e, &out).await,
        }
        Ok(())
    });
    if let Err(e) = sent {
        settle(session, waiting.as_deref(), false, out).await;
        session.turns(|turns| turns.abandon());
        prompt_refused(session, e, out).await;
        return false;
    }
    true
}

/// Tells the windows what became of a prompt they show as waiting.
async fn settle(session: &Session, waiting: Option<&str>, taken: bool, out: &crate::ClientOut) {
    let Some(id) = waiting else { return };
    lock(&session.state).waiting.remove(id);
    let kind = if taken {
        "prompt_taken"
    } else {
        "prompt_dropped"
    };
    let payload = json!({ "sessionUpdate": kind, "waitingId": id });
    let _ = tell(out, &session.maestro_sid, payload).await;
}

/// Sets one option, model and permission mode included: v2 has no other way to set those.
async fn set_option(
    cx: &acp::v2::ConnectionTo<acp::Agent>,
    acp_sid: &str,
    sid: &str,
    config_id: String,
    value: String,
    boolean: Option<bool>,
    out: &crate::ClientOut,
) {
    let typed = match boolean {
        Some(on) => SessionConfigOptionValue::boolean(on),
        None => SessionConfigOptionValue::id(value.clone()),
    };
    let result = cx
        .send_request(SetSessionConfigOptionRequest::new(
            acp_sid.to_string(),
            config_id.clone(),
            typed,
        ))
        .block_task()
        .await;
    match result {
        Ok(response) => {
            if config_id == crate::sessions::MODEL_OPTION {
                crate::usage_store::note_model(sid, &value);
            }
            let options = convert::config_options(&response.config_options);
            let msg = ServerResponse::ConfigOptionUpdated(ConfigOptionUpdatedResponse {
                session_id: sid.to_string(),
                config_id,
                value,
                config_options: serialize_config_options(&options),
            });
            let _ = send_response(out, &msg).await;
        }
        Err(e) => {
            let title = format!("The agent did not change {config_id}");
            tell_failure(out, sid, &title, &e).await;
        }
    }
}
