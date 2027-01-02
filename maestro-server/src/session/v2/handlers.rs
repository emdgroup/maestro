//! What the agent sends: session updates, and its requests for permission.

use acp::v2::schema::{
    AuthStatusUpdateNotification, ContentBlock, RequestPermissionRequest,
    RequestPermissionResponse, SessionUpdate, StateUpdate, StopReason, UpdateSessionNotification,
};
use agent_client_protocol as acp;
use maestro_protocol::{ServerResponse, SessionUpdate as MaestroUpdate, TurnEnded, TurnStarted};
use serde_json::{json, Value};

use super::{convert, lock, Session, Sessions, Turn};
use crate::send_response;
use crate::session::command_loop::{serialize_config_options, turn_ended};
use crate::session::handlers::ConnectionHandlers;

#[derive(Clone)]
pub(super) struct Handlers {
    pub shared: ConnectionHandlers,
    pub sessions: Sessions,
}

/// Marks a payload for the windows as v2's.
pub(super) fn mark(payload: &mut Value) {
    payload["protocolVersion"] = json!(2);
}

impl Handlers {
    pub async fn handle_permission(
        &self,
        request: RequestPermissionRequest,
        responder: acp::v2::Responder<RequestPermissionResponse>,
        cx: acp::v2::ConnectionTo<acp::Agent>,
    ) -> acp::Result<()> {
        let acp_sid = request.session_id.to_string();
        let mut payload =
            serde_json::to_value(&request).map_err(|e| acp::Error::new(-32603, e.to_string()))?;
        if let Some(maestro_sid) = self.shared.router.get_maestro_id(&acp_sid).await {
            if let Some(session) = lock(&self.sessions).get(&maestro_sid) {
                lock(&session.state).calls.describe(&acp_sid, &mut payload);
            }
        }
        mark(&mut payload);
        // The answer has the same shape in both versions.
        let responder = responder.into_raw().erase_to_json().cast();
        self.shared
            .handle_permission(acp_sid, payload, responder, cx.into_raw())
            .await
    }

    pub async fn handle_auth_status(
        &self,
        notification: AuthStatusUpdateNotification,
    ) -> acp::Result<()> {
        // The same message in both versions.
        let notification: acp::v1::schema::AuthStatusUpdateNotification =
            serde_json::to_value(notification)
                .and_then(serde_json::from_value)
                .map_err(|e| acp::Error::new(-32603, e.to_string()))?;
        let status = crate::auth::status_from_acp(&notification.state, &notification.accounts);
        self.shared
            .auth_status
            .set(status, &self.shared.stdout)
            .await;
        Ok(())
    }

    pub async fn handle_update(&self, notification: UpdateSessionNotification) -> acp::Result<()> {
        let acp_sid = notification.session_id.to_string();
        let shared = &self.shared;
        let Some(maestro_sid) = shared.router.get_maestro_id(&acp_sid).await else {
            crate::send_diag(
                "warn",
                format!("[session] an update for a session that is not open: {acp_sid}"),
            );
            return Ok(());
        };
        let Some(session) = lock(&self.sessions).get(&maestro_sid).cloned() else {
            return Ok(());
        };
        let update = notification.update;
        let mut payload =
            serde_json::to_value(&update).map_err(|e| acp::Error::new(-32603, e.to_string()))?;
        if let SessionUpdate::ConfigOptionUpdate(update) = &update {
            let options = convert::config_options(&update.config_options);
            payload["configOptions"] = serialize_config_options(&options).into();
        }
        if matches!(update, SessionUpdate::SubagentUpdate(_)) {
            shared.note_subagent(&acp_sid, &maestro_sid, &payload).await;
        }
        let new_call = lock(&session.state).calls.note(&acp_sid, &payload);
        let is_child = shared.router.is_child(&acp_sid).await;
        crate::usage_store::note_tokens(&maestro_sid, is_child, &payload).await;
        if is_child {
            // See the v1 handler: a subagent's stream is filed under it, and is not the turn's.
            payload["childSessionId"] = acp_sid.into();
        } else {
            match &update {
                SessionUpdate::StateUpdate(state) => {
                    self.handle_state(&session, state, &payload).await;
                    return Ok(());
                }
                SessionUpdate::ReplayComplete(_) => {
                    lock(&session.state).replaying = false;
                    return Ok(());
                }
                SessionUpdate::UserMessage(_) | SessionUpdate::UserMessageChunk(_) => {
                    crate::turn::note_acted(&maestro_sid);
                    // Maestro shows a prompt as it sends it, so this is the same one again.
                    // ponytail: one another client sends into the session is not shown live. Match
                    // the message id with the prompt's answer if sessions are ever shared.
                    if !lock(&session.state).replaying {
                        return Ok(());
                    }
                }
                SessionUpdate::AgentMessage(message) => {
                    // The whole message, in place of what its chunks said so far.
                    if !message.content.is_undefined() {
                        let content = message.content.value().map_or(&[][..], Vec::as_slice);
                        crate::turn::note_acted(&maestro_sid);
                        crate::turn::note_spoke(&maestro_sid, &text_of(content));
                    }
                }
                _ if new_call => crate::turn::note_acted(&maestro_sid),
                _ => crate::turn::note_update(&maestro_sid, &payload),
            }
            crate::usage_store::note_update(&maestro_sid, &payload);
            crate::session_title::note_update(&acp_sid, &payload, &shared.router, &shared.stdout)
                .await;
        }
        mark(&mut payload);
        tell(&shared.stdout, &maestro_sid, payload).await
    }

    async fn handle_state(&self, session: &Session, state: &StateUpdate, payload: &Value) {
        let sid = &session.maestro_sid;
        let stdout = &self.shared.stdout;
        // Ahead of the turn's end, which the work listed here outlives.
        if state.background().is_some() {
            let mut listed = json!({
                "sessionUpdate": "background_update", "background": payload["background"],
            });
            mark(&mut listed);
            let _ = tell(stdout, sid, listed).await;
        }
        match state {
            StateUpdate::Running(_) | StateUpdate::RequiresAction(_) => {
                if session.turns(|turns| turns.works()) {
                    crate::turn::note_self_started(sid);
                    let msg = ServerResponse::TurnStarted(TurnStarted {
                        session_id: sid.clone(),
                    });
                    let _ = send_response(stdout, &msg).await;
                }
            }
            StateUpdate::Idle(idle) => {
                let Some(turn) = session.turns(|turns| turns.idles()) else {
                    return;
                };
                let ended = match &idle.stop_reason {
                    Some(StopReason::Error(failed)) => {
                        let error = failed.error.as_deref().cloned();
                        let error = error.map_or_else(acp::Error::internal_error, Into::into);
                        turn_ended(Err(error), sid.clone())
                    }
                    reason => TurnEnded {
                        session_id: sid.clone(),
                        stop_reason: name(reason.as_ref()).to_string(),
                        usage: None,
                        model_usage: payload.pointer("/_meta/quota/model_usage").cloned(),
                    },
                };
                end_turn(turn, ended, stdout).await;
            }
            // `unknown` means the agent lost track, not that it stopped, so the turn stays open. So
            // does any state a later version adds.
            _ => {}
        }
    }
}

/// Sends the windows one session update.
pub(super) async fn tell(out: &crate::ClientOut, sid: &str, payload: Value) -> acp::Result<()> {
    let msg = ServerResponse::SessionUpdate(MaestroUpdate {
        session_id: sid.to_string(),
        payload,
    });
    send_response(out, &msg)
        .await
        .map_err(|e| acp::Error::new(-32603, e.to_string()))
}

/// Tells the user that the agent refused something. A notice, because a window takes
/// `ServerResponse::Error` for the end of the session, and one without a session id for the end of
/// every session on the connection.
pub(super) async fn tell_failure(out: &crate::ClientOut, sid: &str, title: &str, e: &acp::Error) {
    let notice = json!({
        "sessionUpdate": "notice", "severity": "error", "title": title,
        "description": e.to_string(),
    });
    let _ = tell(out, sid, notice).await;
}

/// An agent may end its work without saying why, which is no reason to take it for done.
fn name(reason: Option<&StopReason>) -> &'static str {
    match reason {
        Some(StopReason::EndTurn) => "end_turn",
        Some(StopReason::MaxTokens) => "max_tokens",
        Some(StopReason::MaxTurnRequests) => "max_turn_requests",
        Some(StopReason::Refusal) => "refusal",
        Some(StopReason::Cancelled) => "cancelled",
        _ => "unknown",
    }
}

fn text_of(content: &[ContentBlock]) -> String {
    content
        .iter()
        .filter_map(|block| match block {
            ContentBlock::Text(text) => Some(text.text.as_str()),
            _ => None,
        })
        .collect()
}

/// Tells the daemon and the windows that a turn is over. One the agent started itself reaches the
/// daemon without its usage: each of its calls was recorded as it was made.
pub(super) async fn end_turn(turn: Turn, ended: TurnEnded, stdout: &crate::ClientOut) {
    match turn {
        Turn::Prompted => crate::helpers::note_turn_ended(
            &ended.session_id,
            &ended.stop_reason,
            ended.usage.clone(),
            ended.model_usage.clone(),
        ),
        Turn::SelfStarted => crate::helpers::announce_turn_end(crate::helpers::TurnEnd {
            session_id: ended.session_id.clone(),
            stop_reason: ended.stop_reason.clone(),
            facts: crate::turn::take_turn_facts(&ended.session_id),
            usage: None,
            model_usage: None,
            meter: Default::default(),
        }),
    }
    let _ = send_response(stdout, &ServerResponse::TurnEnded(ended)).await;
}

/// The handlers on a builder, whose type only the SDK can name.
macro_rules! configure {
    ($handlers:expr) => {{
        let h = $handlers;
        let (permission, update, auth, elicitation) =
            (h.clone(), h.clone(), h.clone(), h.shared.clone());
        acp::Client
            .v2()
            .name("maestro-server")
            .on_receive_request(
                move |request: acp::v2::schema::RequestPermissionRequest,
                      responder: acp::v2::Responder<acp::v2::schema::RequestPermissionResponse>,
                      cx: acp::v2::ConnectionTo<acp::Agent>| {
                    let h = permission.clone();
                    async move { h.handle_permission(request, responder, cx).await }
                },
                acp::on_receive_request!(),
            )
            .on_receive_notification(
                move |notification: acp::v2::schema::UpdateSessionNotification,
                      _cx: acp::v2::ConnectionTo<acp::Agent>| {
                    let h = update.clone();
                    async move { h.handle_update(notification).await }
                },
                acp::on_receive_notification!(),
            )
            .on_receive_notification(
                move |notification: acp::v2::schema::AuthStatusUpdateNotification,
                      _cx: acp::v2::ConnectionTo<acp::Agent>| {
                    let h = auth.clone();
                    async move { h.handle_auth_status(notification).await }
                },
                acp::on_receive_notification!(),
            )
            .on_receive_request(
                move |request: acp::UntypedMessage,
                      responder: acp::v2::Responder<serde_json::Value>,
                      cx: acp::v2::ConnectionTo<acp::Agent>| {
                    let h = elicitation.clone();
                    async move {
                        h.handle_elicitation(request, responder.into_raw(), cx.into_raw())
                            .await
                    }
                },
                acp::on_receive_request!(),
            )
    }};
}

pub(super) use configure;

/// Kept next to the handlers because a prompt's refusal ends a turn the way an idle state does.
pub(super) async fn prompt_refused(session: &Session, e: acp::Error, out: &crate::ClientOut) {
    let sid = session.maestro_sid.clone();
    let turn = session.turns(|turns| turns.refused());
    if let Some(turn) = turn {
        let ended = if e.code == acp::ErrorCode::REQUEST_CANCELLED {
            TurnEnded {
                session_id: sid,
                stop_reason: "cancelled".to_string(),
                usage: None,
                model_usage: None,
            }
        } else {
            turn_ended(Err(e), sid)
        };
        return end_turn(turn, ended, out).await;
    }
    if e.code == acp::ErrorCode::REQUEST_CANCELLED {
        return;
    }
    // The agent goes on with what it was doing, and nothing else would say the message is lost.
    tell_failure(out, &sid, "The agent did not take your message", &e).await;
}
