//! Authenticating an agent, and the interactive terminal some agents need to do it.
//!
//! Split out of `dispatch_message`, where these five arms were a third of a 1135-line match.
//! Nothing here is shared with the rest of dispatch beyond the connection map and stdout, so the
//! only thing that separation cost was the `send_or_return!` macro, which is spelled out.
//!
//! Every path that can block offloads onto its own task. The authentication window is 300 seconds
//! and the dispatch loop is what carries `PermitResponse` and terminal input, so a handler that
//! awaited an agent's reply inline would stop answering the very messages the user needs to
//! complete the sign-in.

use std::collections::HashSet;
use std::sync::{Arc, LazyLock, Mutex, PoisonError};

use maestro_protocol::{AgentAuthState, AuthTerminalExitResponse, ErrorResponse, ServerResponse};

use crate::agent;
use crate::helpers::{resolve_agent_spawn_params, send_diag, send_response};
use crate::sessions::{AgentLink, SharedAgentConnections};
use maestro_protocol::command_ext::NoConsoleWindow;

/// How long the user has to finish signing in before the attempt is abandoned.
const AUTH_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(300);

/// The live half of an auth terminal: how to kill it, and how to type into it.
pub(crate) struct AuthTerminalState {
    pub kill_tx: tokio::sync::oneshot::Sender<()>,
    pub input_tx: tokio::sync::mpsc::Sender<Vec<u8>>,
}

pub(crate) type AuthTerminals =
    Arc<tokio::sync::Mutex<std::collections::HashMap<String, AuthTerminalState>>>;

use crate::ClientOut as Stdout;

/// How long `auth/status` may take. The spec asks agents to answer quickly, with `unknown` and an
/// update later when a check is slow, so this only guards against one that does not.
const AUTH_STATUS_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(5);

/// Agents whose last report said the user must sign in. Unattended starts with one wait for the
/// sign-in rather than fail, and the queue drains again the moment it is lifted. In memory, so a
/// daemon restart forgets it and the first start asks the agent again.
static SIGNED_OUT: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(Default::default);

fn signed_out_agents() -> std::sync::MutexGuard<'static, HashSet<String>> {
    SIGNED_OUT.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Whether the agent reported a sign-out that nothing has lifted since.
pub(crate) fn waits_for_sign_in(agent_id: &str) -> bool {
    signed_out_agents().contains(agent_id)
}

#[cfg(test)]
pub(crate) fn mark_signed_out(agent_id: &str) {
    signed_out_agents().insert(agent_id.to_string());
}

/// The user signed in to the agent: what waited on it starts.
pub(crate) fn signed_in(agent_id: &str) {
    crate::task_runner::forget_sign_in_notes(agent_id);
    if signed_out_agents().remove(agent_id) {
        crate::scheduler::request_all();
    }
}

/// What an agent last reported about its sign-in, for the life of its connection.
///
/// Filled by `auth/status` after `initialize` and replaced by every `auth/status_update`, so the
/// windows learn a sign-out in another terminal without Maestro doing anything. Stays empty for an
/// agent that does not advertise `auth.status`.
pub(crate) struct AuthStatusCell {
    agent_id: String,
    status: Mutex<Option<maestro_protocol::AgentAuthStatus>>,
}

impl AuthStatusCell {
    pub(crate) fn new(agent_id: &str) -> Arc<Self> {
        Arc::new(Self {
            agent_id: agent_id.to_string(),
            status: Mutex::new(None),
        })
    }

    pub(crate) fn get(&self) -> Option<maestro_protocol::AgentAuthStatus> {
        self.status
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }

    /// Store a report, and tell every window when it differs from the one before.
    pub(crate) async fn set(&self, status: maestro_protocol::AgentAuthStatus, stdout: &Stdout) {
        // Before the comparison: a sign-in through Maestro lifts the wait without a new report, so
        // the same report again has to put it back.
        match status.state {
            AgentAuthState::Unauthenticated => {
                signed_out_agents().insert(self.agent_id.clone());
            }
            AgentAuthState::Authenticated | AgentAuthState::NotRequired => {
                signed_in(&self.agent_id)
            }
            AgentAuthState::Unknown => {}
        }
        {
            let mut held = self.status.lock().unwrap_or_else(PoisonError::into_inner);
            if held.as_ref() == Some(&status) {
                return;
            }
            *held = Some(status.clone());
        }
        crate::helpers::broadcast(
            stdout,
            ServerResponse::AuthStatusChanged(maestro_protocol::AuthStatusChanged {
                agent_id: self.agent_id.clone(),
                status,
            }),
        )
        .await;
    }

    /// True only when the agent has said the user must sign in, and says so again when asked now.
    ///
    /// Asked again because the held report may be stale: an agent that missed sending an update
    /// after the user signed in elsewhere must not lock them out of every new session.
    pub(crate) async fn signed_out(
        &self,
        cx: &agent_client_protocol::ConnectionTo<agent_client_protocol::Agent>,
        stdout: &Stdout,
    ) -> bool {
        use AgentAuthState::Unauthenticated;
        if self
            .get()
            .is_none_or(|status| status.state != Unauthenticated)
        {
            return false;
        }
        refresh_status(cx, self, stdout)
            .await
            .is_some_and(|status| status.state == Unauthenticated)
    }
}

/// The agent's report as the windows see it: accounts reduced to what Maestro shows.
pub(crate) fn status_from_acp(
    state: &agent_client_protocol::v1::schema::AuthState,
    accounts: &[agent_client_protocol::v1::schema::AuthAccount],
) -> maestro_protocol::AgentAuthStatus {
    use agent_client_protocol::v1::schema::AuthState;
    maestro_protocol::AgentAuthStatus {
        state: match state {
            AuthState::Authenticated => AgentAuthState::Authenticated,
            AuthState::Unauthenticated => AgentAuthState::Unauthenticated,
            AuthState::NotRequired => AgentAuthState::NotRequired,
            // The spec: a state the client does not recognise is read as `unknown`.
            _ => AgentAuthState::Unknown,
        },
        accounts: accounts
            .iter()
            .map(|account| maestro_protocol::AgentAccount {
                label: account.label.clone(),
                description: account.description.clone(),
                active: account.active.unwrap_or(false),
            })
            .collect(),
    }
}

/// Ask the agent for its sign-in status now, and store the answer. `None` when it did not answer.
pub(crate) async fn refresh_status(
    cx: &agent_client_protocol::ConnectionTo<agent_client_protocol::Agent>,
    cell: &AuthStatusCell,
    stdout: &Stdout,
) -> Option<maestro_protocol::AgentAuthStatus> {
    use agent_client_protocol::v1::schema::AuthStatusRequest;
    let answer = tokio::time::timeout(
        AUTH_STATUS_TIMEOUT,
        cx.send_request(AuthStatusRequest::new()).block_task(),
    )
    .await;
    match answer {
        Ok(Ok(response)) => {
            let status = status_from_acp(&response.state, &response.accounts);
            cell.set(status.clone(), stdout).await;
            Some(status)
        }
        Ok(Err(e)) => {
            send_diag("warn", format!("[agent] auth/status failed: {e}"));
            None
        }
        Err(_) => {
            send_diag("warn", "[agent] auth/status did not answer in time");
            None
        }
    }
}

fn error_response(message: String) -> ServerResponse {
    ServerResponse::Error(ErrorResponse {
        message,
        session_id: None,
    })
}

impl AgentLink {
    /// `authenticate`, which ACP v2 calls `auth/login`.
    async fn login(&self, method_id: &str) -> Result<(), agent_client_protocol::Error> {
        use agent_client_protocol::{v1, v2};
        match self {
            Self::V1(cx) => cx
                .send_request(v1::schema::AuthenticateRequest::new(
                    v1::schema::AuthMethodId::new(method_id),
                ))
                .block_task()
                .await
                .map(drop),
            Self::V2(link) => link
                .cx
                .send_request(v2::schema::LoginAuthRequest::new(method_id))
                .block_task()
                .await
                .map(drop),
        }
    }

    /// `logout`, which ACP v2 calls `auth/logout`.
    async fn logout(&self) -> Result<(), agent_client_protocol::Error> {
        use agent_client_protocol::{v1, v2};
        match self {
            Self::V1(cx) => cx
                .send_request(v1::schema::LogoutRequest::new())
                .block_task()
                .await
                .map(drop),
            Self::V2(link) => link
                .cx
                .send_request(v2::schema::LogoutAuthRequest::new())
                .block_task()
                .await
                .map(drop),
        }
    }
}

/// Run an agent's authentication method, either as a subprocess or over the ACP connection.
///
/// Returns `false` only when stdout is broken, which is the caller's signal to stop.
pub(crate) async fn authenticate(
    req: maestro_protocol::AuthenticateRequest,
    agent_connections: &SharedAgentConnections,
    agents_with_spawn: &[agent::registry::DiscoveredAgentWithSpawn],
    stdout: &Stdout,
) -> bool {
    let (conn_opt, auth_methods, status_cell) = {
        let conns = agent_connections.lock().await;
        match conns.get(&req.agent_id) {
            Some(c) => (
                Some(c.connection.clone()),
                c.capabilities.auth_methods.clone(),
                c.capabilities
                    .supports_auth_status
                    .then(|| Arc::clone(&c.auth_status)),
            ),
            None => (None, Vec::new(), None),
        }
    };
    let Some(conn) = conn_opt else {
        return send_response(
            stdout,
            &error_response(format!("agent '{}' not found", req.agent_id)),
        )
        .await
        .is_ok();
    };

    let method = auth_methods.into_iter().find(|m| m.id == req.method_id);
    if method.as_ref().map(|m| m.method_type.as_str()) == Some("terminal") {
        let Some(method) = method else {
            return true;
        };
        // Resolved before offloading: `agents_with_spawn` is borrowed from the dispatch loop and
        // cannot be moved into the task, and the lookup is an in-memory list search anyway.
        let (spawn_cmd, spawn_args) = if let Some(cmd) = method.terminal_cmd {
            (cmd, Vec::new())
        } else {
            let Some((cmd, args, _)) =
                resolve_agent_spawn_params(&req.agent_id, agents_with_spawn, stdout).await
            else {
                return true;
            };
            (cmd, args)
        };
        let stdout_task = Arc::clone(stdout);
        tokio::spawn(async move {
            let mut child_cmd = tokio::process::Command::new(&spawn_cmd);
            child_cmd
                .args(&spawn_args)
                .args(&method.args)
                .envs(method.env)
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::piped())
                .stderr(std::process::Stdio::piped())
                .no_console_window();
            if req.force_no_browser {
                child_cmd.env("NO_BROWSER", "1");
            }
            let mut child = match child_cmd.spawn() {
                Ok(c) => c,
                Err(e) => {
                    send_response(
                        &stdout_task,
                        &error_response(format!("failed to spawn auth command: {}", e)),
                    )
                    .await
                    .ok();
                    return;
                }
            };
            // The auth command talks to the user through its own output, which has nowhere to go
            // in a windowless subprocess — forwarded as diagnostics so it reaches the host's log.
            if let Some(out) = child.stdout.take() {
                tokio::spawn(async move {
                    use tokio::io::{AsyncBufReadExt, BufReader};
                    let mut lines = BufReader::new(out).lines();
                    while let Ok(Some(line)) = lines.next_line().await {
                        send_diag("info", line);
                    }
                });
            }
            if let Some(err) = child.stderr.take() {
                tokio::spawn(async move {
                    use tokio::io::{AsyncBufReadExt, BufReader};
                    let mut lines = BufReader::new(err).lines();
                    while let Ok(Some(line)) = lines.next_line().await {
                        send_diag("warn", line);
                    }
                });
            }
            let response = match tokio::time::timeout(AUTH_TIMEOUT, child.wait()).await {
                Ok(Ok(status)) if status.success() => {
                    signed_in(&req.agent_id);
                    ServerResponse::AuthenticateOk
                }
                Ok(Ok(status)) => {
                    error_response(format!("auth command exited with {:?}", status.code()))
                }
                Ok(Err(e)) => error_response(format!("auth command error: {}", e)),
                Err(_) => {
                    child.kill().await.ok();
                    error_response("authentication timed out".to_string())
                }
            };
            send_response(&stdout_task, &response).await.ok();
        });
    } else {
        let stdout_task = Arc::clone(stdout);
        tokio::spawn(async move {
            let result = tokio::time::timeout(AUTH_TIMEOUT, conn.login(&req.method_id)).await;
            let response = match result {
                Ok(Ok(_)) => {
                    signed_in(&req.agent_id);
                    // So the windows show the account now rather than at the next report.
                    if let Some(cell) = &status_cell {
                        refresh_status(&conn.raw(), cell, &stdout_task).await;
                    }
                    ServerResponse::AuthenticateOk
                }
                Ok(Err(e)) => error_response(format!("authenticate failed: {}", e)),
                Err(_) => error_response("authentication timed out".to_string()),
            };
            send_response(&stdout_task, &response).await.ok();
        });
    }
    true
}

/// Start an auth flow that needs a terminal, wiring its pipes to the host as terminal frames.
pub(crate) async fn spawn_auth_terminal(
    req: maestro_protocol::SpawnAuthTerminalRequest,
    agent_connections: &SharedAgentConnections,
    agents_with_spawn: &[agent::registry::DiscoveredAgentWithSpawn],
    auth_terminals: &AuthTerminals,
    stdout: &Stdout,
) -> bool {
    let auth_methods = {
        let conns = agent_connections.lock().await;
        conns
            .get(&req.agent_id)
            .map(|c| c.capabilities.auth_methods.clone())
            .unwrap_or_default()
    };
    let Some(method) = auth_methods.into_iter().find(|m| m.id == req.method_id) else {
        return send_response(
            stdout,
            &error_response(format!(
                "auth method '{}' not found for agent '{}'",
                req.method_id, req.agent_id
            )),
        )
        .await
        .is_ok();
    };
    let (spawn_cmd, spawn_args) = if let Some(cmd) = method.terminal_cmd {
        (cmd, Vec::new())
    } else {
        let Some((cmd, args, _)) =
            resolve_agent_spawn_params(&req.agent_id, agents_with_spawn, stdout).await
        else {
            return true;
        };
        (cmd, args)
    };
    let all_args: Vec<String> = spawn_args.into_iter().chain(method.args).collect();
    let stdout_task = Arc::clone(stdout);
    let auth_terminals_task = Arc::clone(auth_terminals);
    let agent_connections_task = Arc::clone(agent_connections);
    let terminal_id = req.terminal_id.clone();
    let session_id = req.session_id.clone();
    let agent_id = req.agent_id.clone();
    tokio::spawn(async move {
        use std::process::Stdio;
        use tokio::io::AsyncWriteExt;
        let mut child_cmd = tokio::process::Command::new(&spawn_cmd);
        child_cmd
            .args(&all_args)
            .envs(method.env)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .env("NO_BROWSER", "1")
            .env("TERM", "xterm-256color")
            .no_console_window();
        let mut child = match child_cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                send_response(
                    &stdout_task,
                    &error_response(format!("failed to spawn auth terminal: {}", e)),
                )
                .await
                .ok();
                return;
            }
        };
        let child_stdin = child.stdin.take();
        let child_stdout = child.stdout.take().expect("stdout piped");
        let child_stderr = child.stderr.take().expect("stderr piped");

        let (kill_tx, kill_rx) = tokio::sync::oneshot::channel::<()>();
        let (input_tx, mut input_rx) = tokio::sync::mpsc::channel::<Vec<u8>>(32);
        auth_terminals_task
            .lock()
            .await
            .insert(terminal_id.clone(), AuthTerminalState { kill_tx, input_tx });

        forward_pipe_as_terminal_output(
            child_stdout,
            Arc::clone(&stdout_task),
            session_id.clone(),
            terminal_id.clone(),
        );
        forward_pipe_as_terminal_output(
            child_stderr,
            Arc::clone(&stdout_task),
            session_id,
            terminal_id.clone(),
        );

        if let Some(mut stdin_pipe) = child_stdin {
            tokio::spawn(async move {
                while let Some(data) = input_rx.recv().await {
                    if stdin_pipe.write_all(&data).await.is_err() {
                        break;
                    }
                }
            });
        }

        let exit_code = tokio::select! {
            _ = kill_rx => {
                child.kill().await.ok();
                None
            }
            status = child.wait() => {
                status.ok().and_then(|s| s.code())
            }
        };
        auth_terminals_task.lock().await.remove(&terminal_id);
        // Evict the old agent connection on successful auth so the next Spawn
        // starts a fresh process that reads the newly written credentials from disk.
        if exit_code == Some(0) {
            agent_connections_task.lock().await.remove(&agent_id);
            signed_in(&agent_id);
        }
        send_response(
            &stdout_task,
            &ServerResponse::AuthTerminalExit(AuthTerminalExitResponse {
                terminal_id,
                agent_id,
                exit_code,
            }),
        )
        .await
        .ok();
    });
    true
}

/// Relay one of the child's output pipes to the host as `TerminalOutput` frames.
///
/// One function for stdout and stderr because the terminal shows them interleaved anyway: they
/// carry the same terminal id and the user is reading one stream.
fn forward_pipe_as_terminal_output<R>(
    pipe: R,
    stdout: Stdout,
    session_id: String,
    terminal_id: String,
) where
    R: tokio::io::AsyncRead + Unpin + Send + 'static,
{
    tokio::spawn(async move {
        use tokio::io::AsyncReadExt;
        let mut reader = pipe;
        let mut buf = [0u8; 4096];
        loop {
            match reader.read(&mut buf).await {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    send_response(
                        &stdout,
                        &ServerResponse::TerminalOutput(maestro_protocol::TerminalOutput {
                            session_id: session_id.clone(),
                            terminal_id: terminal_id.clone(),
                            bytes: buf[..n].to_vec(),
                        }),
                    )
                    .await
                    .ok();
                }
            }
        }
    });
}

pub(crate) async fn kill_auth_terminal(
    req: maestro_protocol::KillAuthTerminalRequest,
    auth_terminals: &AuthTerminals,
) {
    if let Some(state) = auth_terminals.lock().await.remove(&req.terminal_id) {
        // The receiver is gone only if the terminal task already exited, which is the same
        // outcome this asks for.
        state.kill_tx.send(()).ok();
    }
}

pub(crate) async fn auth_terminal_input(
    req: maestro_protocol::AuthTerminalInputRequest,
    auth_terminals: &AuthTerminals,
) {
    let tx = auth_terminals
        .lock()
        .await
        .get(&req.terminal_id)
        .map(|s| s.input_tx.clone());
    if let Some(tx) = tx {
        tx.send(req.data).await.ok();
    }
}

/// Sign the agent out, over its ACP connection.
pub(crate) async fn logout(
    req: maestro_protocol::LogoutRequest,
    agent_connections: &SharedAgentConnections,
    stdout: &Stdout,
) -> bool {
    let conn_handle = {
        let conns = agent_connections.lock().await;
        conns.get(&req.agent_id).map(|c| c.connection.clone())
    };
    let Some(conn) = conn_handle else {
        return send_response(
            stdout,
            &error_response(format!("agent '{}' not found", req.agent_id)),
        )
        .await
        .is_ok();
    };
    let stdout_task = Arc::clone(stdout);
    tokio::spawn(async move {
        let response = match conn.logout().await {
            Ok(_) => ServerResponse::LogoutOk,
            Err(e) => error_response(format!("logout failed: {}", e)),
        };
        send_response(&stdout_task, &response).await.ok();
    });
    true
}

#[cfg(test)]
mod tests {
    use super::status_from_acp;
    use agent_client_protocol::v1::schema::{AuthAccount, AuthState};
    use maestro_protocol::{AgentAccount, AgentAuthState};

    #[test]
    fn a_state_acp_adds_later_reads_as_unknown_and_accounts_keep_only_what_is_shown() {
        let state: AuthState = serde_json::from_value(serde_json::json!("expired_soon")).unwrap();
        let account: AuthAccount = serde_json::from_value(serde_json::json!({
            "label": "Claude Max",
            "email": "user@example.com",
        }))
        .unwrap();
        let status = status_from_acp(&state, &[account]);
        assert_eq!(status.state, AgentAuthState::Unknown);
        assert_eq!(
            status.accounts,
            vec![AgentAccount {
                label: "Claude Max".to_string(),
                description: None,
                active: false,
            }]
        );
        let signed_out: AuthState =
            serde_json::from_value(serde_json::json!("unauthenticated")).unwrap();
        assert_eq!(
            status_from_acp(&signed_out, &[]).state,
            AgentAuthState::Unauthenticated
        );
    }
}
