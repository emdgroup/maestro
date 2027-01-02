//! What Maestro asks of an open session: prompts, settings, cancelling and closing.

use std::sync::Arc;

use acp::v2::schema::{
    CancelSessionNotification, CloseSessionRequest, ContentBlock, PromptRequest,
    SessionConfigOptionValue, SetSessionConfigOptionRequest,
};
use agent_client_protocol as acp;
use maestro_protocol::{ConfigOptionUpdatedResponse, ErrorResponse, ServerResponse, TurnEnded};
use serde_json::Value;
use tokio::sync::mpsc;

use super::handlers::{end_turn, prompt_refused};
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
            SessionCommand::CancelSubagent(child) => {
                let _ = cx.send_notification(CancelSessionNotification::new(child));
            }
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
    session.turns(|turns| turns.prompted());
    announce_prompt(out, sid, shown).await;
    announce_turn(out, sid).await;
    let answered = (Arc::clone(session), Arc::clone(out));
    let sent = cx
        .send_request(PromptRequest::new(acp_sid.to_string(), content))
        // Handled before the updates behind the answer, which may already end the turn.
        .on_receiving_result(async move |result| {
            let (session, out) = answered;
            match result {
                Ok(_) => session.turns(|turns| turns.taken()),
                Err(e) => prompt_refused(&session, e, &out).await,
            }
            Ok(())
        });
    if let Err(e) = sent {
        session.turns(|turns| turns.abandon());
        prompt_refused(session, e, out).await;
        return false;
    }
    true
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
    let msg = match result {
        Ok(response) => {
            if config_id == crate::sessions::MODEL_OPTION {
                crate::usage_store::note_model(sid, &value);
            }
            let options = convert::config_options(&response.config_options);
            ServerResponse::ConfigOptionUpdated(ConfigOptionUpdatedResponse {
                session_id: sid.to_string(),
                config_id,
                value,
                config_options: serialize_config_options(&options),
            })
        }
        Err(e) => ServerResponse::Error(ErrorResponse {
            message: format!("Setting {config_id} failed: {e}"),
            session_id: None,
        }),
    };
    let _ = send_response(out, &msg).await;
}
