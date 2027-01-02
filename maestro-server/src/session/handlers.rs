use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use acp::v1::schema::{
    CreateElicitationRequest, CreateElicitationResponse, CreateTerminalRequest,
    CreateTerminalResponse, PermissionOptionId, RequestPermissionOutcome,
    RequestPermissionResponse, SelectedPermissionOutcome, SessionNotification,
};
use agent_client_protocol as acp;
use maestro_protocol::{
    ElicitationRequest as MaestroElicitationRequest, PermissionRequest as MaestroPermissionRequest,
    ServerResponse, SessionUpdate,
};
use tokio::sync::{oneshot, Mutex};

use crate::send_response;
use crate::sessions::{SessionRouter, SharedSessionState, TerminalHandle};
use crate::terminal::handle_create_terminal;

/// Shared state for ACP connection handlers, routable across N sessions.
#[derive(Clone)]
pub(crate) struct ConnectionHandlers {
    pub router: Arc<SessionRouter>,
    pub terminals: Arc<Mutex<HashMap<String, TerminalHandle>>>,
    pub terminal_counter: Arc<AtomicU64>,
    pub stdout: crate::ClientOut,
    pub elicit_counter: Arc<AtomicU64>,
    pub permission_counter: Arc<AtomicU64>,
    pub auth_status: Arc<crate::auth::AuthStatusCell>,
}

macro_rules! configure_acp_builder {
    ($handlers:expr, $terms:expr) => {{
        let _h = $handlers;
        let _terms = $terms;
        acp::Client
            .v1()
            .name("maestro-server")
            .on_receive_request(
                {
                    let h = _h.clone();
                    move |request: RequestPermissionRequest,
                          responder: acp::v1::Responder<RequestPermissionResponse>,
                          cx: acp::v1::ConnectionTo<acp::Agent>| {
                        let h = h.clone();
                        async move {
                            let payload = serde_json::to_value(&request)
                                .map_err(|e| acp::Error::new(-32603, e.to_string()))?;
                            let acp_sid = request.session_id.to_string();
                            h.handle_permission(
                                acp_sid,
                                payload,
                                responder.into_raw(),
                                cx.into_raw(),
                            )
                            .await
                        }
                    }
                },
                acp::on_receive_request!(),
            )
            .on_receive_notification(
                {
                    let h = _h.clone();
                    move |notification: SessionNotification,
                          _cx: acp::v1::ConnectionTo<acp::Agent>| {
                        let h = h.clone();
                        async move { h.handle_notification(notification).await }
                    }
                },
                acp::on_receive_notification!(),
            )
            .on_receive_notification(
                {
                    let h = _h.clone();
                    move |notification: acp::v1::schema::AuthStatusUpdateNotification,
                          _cx: acp::v1::ConnectionTo<acp::Agent>| {
                        let h = h.clone();
                        async move {
                            let status = crate::auth::status_from_acp(
                                &notification.state,
                                &notification.accounts,
                            );
                            h.auth_status.set(status, &h.stdout).await;
                            Ok(())
                        }
                    }
                },
                acp::on_receive_notification!(),
            )
            .on_receive_request(
                {
                    let h = _h.clone();
                    move |request: CreateTerminalRequest,
                          responder: acp::v1::Responder<CreateTerminalResponse>,
                          _cx: acp::v1::ConnectionTo<acp::Agent>| {
                        let h = h.clone();
                        async move { h.handle_create_terminal(request, responder).await }
                    }
                },
                acp::on_receive_request!(),
            )
            .on_receive_request(
                {
                    let terms = Arc::clone(&_terms);
                    move |request: TerminalOutputRequest,
                          responder: acp::v1::Responder<TerminalOutputResponse>,
                          _cx: acp::v1::ConnectionTo<acp::Agent>| {
                        let terms = terms.clone();
                        async move {
                            let terminal_id_str = request.terminal_id.to_string();
                            let terminals = terms.lock().await;
                            let handle = terminals
                                .get(&terminal_id_str)
                                .ok_or_else(|| acp::Error::new(-32603, "unknown terminal"))?;
                            let output = handle.output_buf.lock().await.contents();
                            let truncated =
                                handle.truncated.load(std::sync::atomic::Ordering::Relaxed);
                            let exit_status =
                                handle.exit_status.lock().await.as_ref().map(|info| {
                                    TerminalExitStatus::new()
                                        .exit_code(info.exit_code)
                                        .signal(info.signal.clone())
                                });
                            responder.respond(
                                TerminalOutputResponse::new(output, truncated)
                                    .exit_status(exit_status),
                            )
                        }
                    }
                },
                acp::on_receive_request!(),
            )
            .on_receive_request(
                {
                    let terms = Arc::clone(&_terms);
                    move |request: ReleaseTerminalRequest,
                          responder: acp::v1::Responder<ReleaseTerminalResponse>,
                          _cx: acp::v1::ConnectionTo<acp::Agent>| {
                        let terms = terms.clone();
                        async move {
                            let terminal_id_str = request.terminal_id.to_string();
                            terms.lock().await.remove(&terminal_id_str);
                            responder.respond(ReleaseTerminalResponse::new())
                        }
                    }
                },
                acp::on_receive_request!(),
            )
            .on_receive_request(
                {
                    let terms = Arc::clone(&_terms);
                    move |request: WaitForTerminalExitRequest,
                          responder: acp::v1::Responder<WaitForTerminalExitResponse>,
                          cx: acp::v1::ConnectionTo<acp::Agent>| {
                        let terms = terms.clone();
                        async move {
                            let terminal_id_str = request.terminal_id.to_string();
                            let maybe_arcs = {
                                let terminals = terms.lock().await;
                                terminals.get(&terminal_id_str).map(|h| {
                                    (Arc::clone(&h.exit_status), Arc::clone(&h.exit_notify))
                                })
                            };
                            // An empty exit status here would read as "it exited, no code" and let
                            // an agent that raced release against wait believe the command
                            // finished cleanly. Match terminal/output and report the unknown id.
                            let (exit_status_arc, exit_notify_arc) = match maybe_arcs {
                                None => return Err(acp::Error::new(-32603, "unknown terminal")),
                                Some(arcs) => arcs,
                            };
                            {
                                let info = exit_status_arc.lock().await;
                                if let Some(exit_info) = info.as_ref() {
                                    let status = TerminalExitStatus::new()
                                        .exit_code(exit_info.exit_code)
                                        .signal(exit_info.signal.clone());
                                    return responder
                                        .respond(WaitForTerminalExitResponse::new(status));
                                }
                            }
                            cx.spawn(async move {
                                loop {
                                    exit_notify_arc.notified().await;
                                    let info = exit_status_arc.lock().await;
                                    if let Some(exit_info) = info.as_ref() {
                                        let status = TerminalExitStatus::new()
                                            .exit_code(exit_info.exit_code)
                                            .signal(exit_info.signal.clone());
                                        let _ = responder
                                            .respond(WaitForTerminalExitResponse::new(status));
                                        return Ok(());
                                    }
                                }
                            })?;
                            Ok(())
                        }
                    }
                },
                acp::on_receive_request!(),
            )
            .on_receive_request(
                {
                    let terms = Arc::clone(&_terms);
                    move |request: KillTerminalRequest,
                          responder: acp::v1::Responder<KillTerminalResponse>,
                          _cx: acp::v1::ConnectionTo<acp::Agent>| {
                        let terms = terms.clone();
                        async move {
                            let terminal_id_str = request.terminal_id.to_string();
                            let mut terminals = terms.lock().await;
                            if let Some(handle) = terminals.get_mut(&terminal_id_str) {
                                if let Some(tx) = handle.kill_tx.lock().await.take() {
                                    let _ = tx.send(());
                                }
                            }
                            responder.respond(KillTerminalResponse::new())
                        }
                    }
                },
                acp::on_receive_request!(),
            )
            .on_receive_request(
                {
                    let h = _h.clone();
                    move |request: acp::UntypedMessage,
                          responder: acp::v1::Responder<serde_json::Value>,
                          cx: acp::v1::ConnectionTo<acp::Agent>| {
                        let h = h.clone();
                        async move {
                            h.handle_elicitation(request, responder.into_raw(), cx.into_raw())
                                .await
                        }
                    }
                },
                acp::on_receive_request!(),
            )
    }};
}

pub(crate) use configure_acp_builder;

/// The agent's answer: the option chosen, or cancelled when there is none.
fn outcome(option_id: Option<String>) -> RequestPermissionOutcome {
    match option_id {
        Some(id) => RequestPermissionOutcome::Selected(SelectedPermissionOutcome::new(
            PermissionOptionId::new(id),
        )),
        None => RequestPermissionOutcome::Cancelled,
    }
}

impl ConnectionHandlers {
    pub fn new(stdout: crate::ClientOut, agent_id: &str) -> (Self, Arc<SessionRouter>) {
        let router = Arc::new(SessionRouter::default());
        let handlers = Self {
            router: Arc::clone(&router),
            terminals: Arc::new(Mutex::new(HashMap::new())),
            terminal_counter: Arc::new(AtomicU64::new(0)),
            stdout,
            elicit_counter: Arc::new(AtomicU64::new(0)),
            permission_counter: Arc::new(AtomicU64::new(0)),
            auth_status: crate::auth::AuthStatusCell::new(agent_id),
        };
        (handlers, router)
    }

    /// For both ACP versions, so that one set of rules decides what is approved without a user.
    /// `payload` is the request, and has its tool call under `toolCall`. The answer is the same
    /// message in both.
    pub async fn handle_permission(
        &self,
        acp_sid: String,
        payload: serde_json::Value,
        responder: acp::Responder<RequestPermissionResponse>,
        cx: acp::ConnectionTo<acp::Agent>,
    ) -> acp::Result<()> {
        let (maestro_sid, state) = self
            .router
            .get_session(&acp_sid)
            .await
            .ok_or_else(|| acp::v1::schema::Error::session_not_found(acp_sid.clone()))?;

        // Not the tool call id: one tool call may request permission more than once (per-file
        // approval, say), and reusing the id would overwrite the first request's sender — which
        // drops it, resolving the still-open first prompt as Cancelled behind the user's back.
        let request_id = format!(
            "perm-{}",
            self.permission_counter.fetch_add(1, Ordering::Relaxed) + 1
        );
        let (tx, rx) = oneshot::channel::<Option<String>>();

        // A look-around is read-only, and nobody is there to ask: settled here, always.
        if crate::look_around::is(&maestro_sid) {
            let answer = crate::look_around::decide(&payload);
            return responder.respond(RequestPermissionResponse::new(outcome(answer)));
        }
        // A tidy-up may only rewrite the memory.
        if crate::memory_tidy::is(&maestro_sid) {
            let answer = crate::memory_tidy::decide(&payload);
            return responder.respond(RequestPermissionResponse::new(outcome(answer)));
        }

        // A task session's request is settled here when it can be, and never reaches a window.
        let bound = super::task_gate::task_of(&state, &maestro_sid).await;
        if let Some((task, role)) = &bound {
            if let Some(answer) = super::task_gate::settle_permission(
                task,
                *role,
                &maestro_sid,
                &payload,
                &self.stdout,
            )
            .await
            {
                return responder.respond(RequestPermissionResponse::new(outcome(answer)));
            }
        }
        let task = bound.map(|(task, _)| task);

        // Kept as well as sent: the client shown this may be gone before it answers, and the
        // request is what the next one has to be shown to be able to.
        let request_out = MaestroPermissionRequest {
            session_id: maestro_sid,
            request_id: request_id.clone(),
            payload,
        };
        let msg = ServerResponse::PermissionRequest(request_out.clone());
        // Insert tx after send_response: single-threaded runtime guarantees no PermitResponse
        // can arrive between these two awaits, so there is no race.
        send_response(&self.stdout, &msg)
            .await
            .map_err(|e| acp::Error::new(-32603, e.to_string()))?;
        let maestro_sid = request_out.session_id.clone();
        state
            .pending_permissions
            .lock()
            .await
            .insert(request_id.clone(), (request_out, tx));

        let stdout = Arc::clone(&self.stdout);
        let withdrawn = responder.cancellation();
        cx.spawn(async move {
            let answer = tokio::select! {
                answer = rx => match answer {
                    Ok(answer) => {
                        super::task_gate::unblock(&task, &stdout).await;
                        answer
                    }
                    Err(_) => None,
                },
                () = withdrawn.cancelled() => {
                    state.pending_permissions.lock().await.remove(&request_id);
                    dismiss(&maestro_sid, &request_id, &stdout).await;
                    super::task_gate::unblock(&task, &stdout).await;
                    None
                }
            };
            let _ = responder.respond(RequestPermissionResponse::new(outcome(answer)));
            Ok(())
        })?;
        Ok(())
    }

    pub async fn handle_notification(&self, notification: SessionNotification) -> acp::Result<()> {
        let acp_sid = notification.session_id.to_string();
        let maestro_sid = self
            .router
            .get_maestro_id(&acp_sid)
            .await
            .ok_or_else(|| acp::v1::schema::Error::session_not_found(acp_sid.clone()))?;

        let mut payload = serde_json::to_value(&notification.update)
            .map_err(|e| acp::Error::new(-32603, e.to_string()))?;
        if payload.get("sessionUpdate").and_then(|v| v.as_str()) == Some("subagent_update") {
            self.note_subagent(&acp_sid, &maestro_sid, &payload).await;
        }
        let is_child = self.router.is_child(&acp_sid).await;
        crate::usage_store::note_tokens(&maestro_sid, is_child, &payload).await;
        if is_child {
            // A subagent's own stream. Its text is not the turn's and its usage is not the
            // session's; the window files all of it under the subagent this names.
            if let Some(update) = payload.as_object_mut() {
                update.insert("childSessionId".to_string(), acp_sid.into());
            }
        } else {
            crate::turn::note_update(&maestro_sid, &payload);
            if let Some(facts) = crate::turn::take_refused_self_started(&maestro_sid, &payload) {
                crate::helpers::announce_turn_end(crate::helpers::TurnEnd {
                    session_id: maestro_sid.clone(),
                    stop_reason: "error".to_string(),
                    facts,
                    usage: None,
                    model_usage: None,
                    meter: Default::default(),
                });
            }
            crate::usage_store::note_update(&maestro_sid, &payload);
            crate::session_title::note_update(&acp_sid, &payload, &self.router, &self.stdout).await;
        }
        let msg = ServerResponse::SessionUpdate(SessionUpdate {
            session_id: maestro_sid,
            payload,
        });
        send_response(&self.stdout, &msg)
            .await
            .map_err(|e| acp::Error::new(-32603, e.to_string()))?;
        Ok(())
    }

    /// A subagent appeared or changed: route its session here, follow whether it still works,
    /// and settle what it asked once it stops, since nothing will wait on the answer then.
    pub(super) async fn note_subagent(
        &self,
        acp_sid: &str,
        maestro_sid: &str,
        payload: &serde_json::Value,
    ) {
        let Some(child) = payload.get("sessionId").and_then(|v| v.as_str()) else {
            return;
        };
        self.router.register_child(acp_sid, child).await;
        let Some(state) = payload.pointer("/state/state").and_then(|v| v.as_str()) else {
            return;
        };
        if !crate::subagents::is_working(state) {
            if let Some((_, session)) = self.router.get_session(child).await {
                withdraw_requests(&session, child).await;
            }
        }
        if let Some(ended) = crate::subagents::note_state(maestro_sid, child, state) {
            crate::helpers::announce_turn_end(ended);
        }
    }

    pub async fn handle_create_terminal(
        &self,
        request: CreateTerminalRequest,
        responder: acp::v1::Responder<CreateTerminalResponse>,
    ) -> acp::Result<()> {
        let acp_sid = request.session_id.to_string();
        let maestro_sid = self
            .router
            .get_maestro_id(&acp_sid)
            .await
            .ok_or_else(|| acp::v1::schema::Error::session_not_found(acp_sid.clone()))?;

        let resp = handle_create_terminal(
            request,
            Arc::clone(&self.terminals),
            Arc::clone(&self.terminal_counter),
            Arc::clone(&self.stdout),
            maestro_sid,
        )
        .await?;
        responder.respond(resp)
    }

    pub async fn handle_elicitation(
        &self,
        request: acp::UntypedMessage,
        responder: acp::Responder<serde_json::Value>,
        cx: acp::ConnectionTo<acp::Agent>,
    ) -> acp::Result<()> {
        if request.method() != "elicitation/create" {
            return responder.respond_with_error(
                acp::Error::method_not_found().data(request.method().to_string()),
            );
        }
        let elicitation: CreateElicitationRequest =
            serde_json::from_value(request.params().clone()).map_err(|e| {
                acp::Error::new(-32602, format!("invalid elicitation request: {e}"))
            })?;

        let acp_sid = match elicitation.scope() {
            acp::v1::schema::ElicitationScope::Session(scope) => scope.session_id.to_string(),
            _ => {
                return responder.respond_with_error(acp::Error::new(
                    -32603,
                    "non-session elicitation scope not supported",
                ))
            }
        };
        let (maestro_sid, state) = self
            .router
            .get_session(&acp_sid)
            .await
            .ok_or_else(|| acp::v1::schema::Error::session_not_found(acp_sid.clone()))?;

        let request_id = format!(
            "elicit-{}",
            self.elicit_counter.fetch_add(1, Ordering::Relaxed) + 1
        );
        let (tx, rx) = oneshot::channel::<serde_json::Value>();

        let payload = request.params().clone();
        // A question to a task's agent stops the task until a user answers it.
        let task = super::task_gate::task_of(&state, &maestro_sid)
            .await
            .map(|(task, _)| task);
        if let Some(task) = &task {
            super::task_gate::transition(
                task,
                maestro_protocol::TaskTransition::AwaitingUserInput,
                maestro_protocol::TransitionGuard::Changed,
                &self.stdout,
            )
            .await;
        }
        let request_out = MaestroElicitationRequest {
            session_id: maestro_sid,
            request_id: request_id.clone(),
            message: elicitation.message,
            payload,
        };
        let msg = ServerResponse::ElicitationRequest(request_out.clone());
        // Insert tx after send_response: single-threaded runtime guarantees no ElicitationResponse
        // can arrive between these two awaits, so there is no race.
        send_response(&self.stdout, &msg)
            .await
            .map_err(|e| acp::Error::new(-32603, e.to_string()))?;
        let maestro_sid = request_out.session_id.clone();
        state
            .pending_elicitations
            .lock()
            .await
            .insert(request_id.clone(), (request_out, tx));

        let stdout = Arc::clone(&self.stdout);
        let withdrawn = responder.cancellation();
        cx.spawn(async move {
            let response = tokio::select! {
                answer = rx => match answer {
                    Ok(r) => {
                        super::task_gate::unblock(&task, &stdout).await;
                        r
                    }
                    Err(_) => {
                        let _ = responder.respond_with_error(acp::Error::new(
                            -32603,
                            "elicitation channel closed",
                        ));
                        return Ok(());
                    }
                },
                () = withdrawn.cancelled() => {
                    state.pending_elicitations.lock().await.remove(&request_id);
                    dismiss(&maestro_sid, &request_id, &stdout).await;
                    super::task_gate::unblock(&task, &stdout).await;
                    serde_json::json!({ "action": "cancel" })
                }
            };
            match serde_json::from_value::<CreateElicitationResponse>(response.clone()) {
                Ok(_) => {
                    let _ = responder.respond(response);
                }
                Err(e) => {
                    let _ = responder.respond_with_error(acp::Error::new(
                        -32603,
                        format!("invalid elicitation response: {e}"),
                    ));
                }
            }
            Ok(())
        })?;
        Ok(())
    }
}

/// The agent took a request back with `$/cancel_request`, as it does when the turn it belongs to is
/// stopped: tells the windows showing it to put it away.
async fn dismiss(session_id: &str, request_id: &str, stdout: &crate::ClientOut) {
    let msg = ServerResponse::SessionUpdate(SessionUpdate {
        session_id: session_id.to_string(),
        payload: serde_json::json!({
            "sessionUpdate": "request_withdrawn",
            "requestId": request_id,
        }),
    });
    let _ = send_response(stdout, &msg).await;
}

/// Answers `cancelled` to whatever a stopped subagent was still waiting on. The window drops the
/// same requests when it sees the subagent stop.
async fn withdraw_requests(session: &SharedSessionState, child: &str) {
    let asked_by_child = |payload: &serde_json::Value| {
        payload.get("sessionId").and_then(|v| v.as_str()) == Some(child)
            || payload.pointer("/scope/sessionId").and_then(|v| v.as_str()) == Some(child)
    };
    let mut permissions = session.pending_permissions.lock().await;
    let ids: Vec<String> = permissions
        .iter()
        .filter(|(_, (request, _))| asked_by_child(&request.payload))
        .map(|(id, _)| id.clone())
        .collect();
    for id in ids {
        if let Some((_, tx)) = permissions.remove(&id) {
            let _ = tx.send(None);
        }
    }
    drop(permissions);
    let mut elicitations = session.pending_elicitations.lock().await;
    let ids: Vec<String> = elicitations
        .iter()
        .filter(|(_, (request, _))| asked_by_child(&request.payload))
        .map(|(id, _)| id.clone())
        .collect();
    for id in ids {
        if let Some((_, tx)) = elicitations.remove(&id) {
            let _ = tx.send(serde_json::json!({ "action": "cancel" }));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `handle_notification` parses each update and writes it back out. A compaction's `summary`
    /// and `error` are patches, so dropping a `null` would leave a cleared summary on screen; a
    /// notice's severity may be a value this build has no variant for.
    #[test]
    fn compaction_notice_and_plan_updates_survive_the_round_trip() {
        for update in [
            serde_json::json!({
                "sessionUpdate": "compaction_update",
                "compactionId": "c1",
                "status": "failed",
                "summary": null,
                "error": "timed out",
            }),
            serde_json::json!({ "sessionUpdate": "compaction_update", "compactionId": "c1", "status": "in_progress" }),
            serde_json::json!({
                "sessionUpdate": "notice",
                "severity": "warning",
                "title": "Fast mode turned off",
                "description": "Not available for the selected model.",
            }),
            serde_json::json!({ "sessionUpdate": "notice", "severity": "_vendor", "title": "Custom" }),
            serde_json::json!({
                "sessionUpdate": "plan_update",
                "plan": {
                    "type": "items",
                    "planId": "plan:toolu_1",
                    "entries": [{ "content": "Read", "priority": "medium", "status": "pending" }],
                },
            }),
            serde_json::json!({
                "sessionUpdate": "plan_update",
                "plan": { "type": "markdown", "planId": "plan-mode", "content": "# Plan" },
            }),
            serde_json::json!({ "sessionUpdate": "plan_removed", "planId": "plan" }),
            serde_json::json!({
                "sessionUpdate": "compaction_summary_chunk",
                "compactionId": "c1",
                "content": { "type": "text", "text": "**Goal:** retries" },
            }),
        ] {
            let notification: SessionNotification = serde_json::from_value(
                serde_json::json!({ "sessionId": "s1", "update": update.clone() }),
            )
            .unwrap();
            assert_eq!(serde_json::to_value(&notification.update).unwrap(), update);
        }
    }
}
