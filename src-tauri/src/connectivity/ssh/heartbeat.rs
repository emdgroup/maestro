use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Duration;

use super::session::{ReconnectingPayload, RemoteSshSession, SshConnectionState};
use crate::connectivity::ssh::error::SshError;

/// Whether `session` is still the one registered for `connection_id`. A connect from the UI
/// registers a new session under the same id and starts its own heartbeat, so the old heartbeat
/// has to step aside rather than probe, and reconnect, a session nothing uses any more.
async fn still_registered(
    app_state: &crate::core::AppState,
    connection_id: i32,
    session: &RemoteSshSession,
) -> bool {
    app_state
        .ssh
        .sessions
        .lock()
        .await
        .get(&connection_id)
        .is_some_and(|registered| Arc::ptr_eq(&registered.state, &session.state))
}

/// Clean up all SSH PTY sessions associated with a given connection_id.
async fn cleanup_pty_sessions_for_connection(
    app_state: &Arc<crate::core::AppState>,
    _connection_id: i32,
) {
    let mut session_ids_to_cleanup: Vec<String> = Vec::new();

    {
        let sessions = app_state.ssh.pty_sessions.lock().await;
        for (session_id, handle) in sessions.iter() {
            session_ids_to_cleanup.push(session_id.clone());
            handle.output.end();
        }
    }

    if session_ids_to_cleanup.is_empty() {
        return;
    }

    {
        let mut sessions = app_state.ssh.pty_sessions.lock().await;
        for session_id in &session_ids_to_cleanup {
            sessions.remove(session_id);
        }
    }

    {
        let mut meta = app_state.pty.session_meta.lock().await;
        for session_id in &session_ids_to_cleanup {
            meta.remove(session_id);
        }
    }

    crate::core::emit_or_log(&app_state.app_handle, "sessions-changed", ());
}

/// Spawn a background heartbeat task for an SSH connection.
///
/// Probes the connection every 5 seconds. On failure: emits `ssh-connection-lost`,
/// cleans up PTY sessions, attempts reconnection with exponential backoff, and
/// emits `ssh-reconnected` on success or `ssh-connection-failed` after exhaustion.
pub fn spawn_heartbeat_task(
    session: RemoteSshSession,
    app_handle: tauri::AppHandle,
    connection_id: i32,
    app_state: Arc<crate::core::AppState>,
) {
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(5));
        interval.tick().await;

        loop {
            interval.tick().await;

            if !still_registered(&app_state, connection_id, &session).await {
                break;
            }

            let state = session.get_state().await;
            if state == SshConnectionState::Disconnected {
                break;
            }

            match session.probe().await {
                Ok(()) => {
                    session.reconnect_attempts.store(0, Ordering::SeqCst);
                }
                Err(_) => {
                    crate::core::emit_or_log(&app_handle, "ssh-connection-lost", connection_id);
                    cleanup_pty_sessions_for_connection(&app_state, connection_id).await;
                    *session.state.lock().await = SshConnectionState::Reconnecting;

                    let max_attempts: usize = 5;
                    const RETRY_DELAYS_SECS: [u64; 5] = [3, 6, 12, 24, 45];
                    let mut reconnected = false;

                    for attempt in 1..=max_attempts {
                        crate::core::emit_or_log(
                            &app_handle,
                            "ssh-reconnecting",
                            ReconnectingPayload {
                                connection_id,
                                attempt,
                                max_attempts,
                            },
                        );

                        let delay = Duration::from_secs(RETRY_DELAYS_SECS[attempt - 1]);
                        tokio::time::sleep(delay).await;

                        if !still_registered(&app_state, connection_id, &session).await {
                            return;
                        }

                        let password = session
                            .session_password
                            .lock()
                            .await
                            .as_ref()
                            .map(|p| p.to_string());
                        match session.connect(password).await {
                            Err(SshError::HostKeyError(message)) => {
                                log::warn!(
                                    "Not reconnecting SSH connection {connection_id}: {message}"
                                );
                                break;
                            }
                            Err(_) => continue,
                            Ok(()) => {}
                        }

                        crate::core::emit_or_log(&app_handle, "ssh-reconnected", connection_id);
                        reconnected = true;

                        let restore_state = Arc::clone(&app_state);
                        let restore_handle = app_handle.clone();
                        tokio::spawn(async move {
                            if crate::acp::restore_acp_sessions(connection_id, &restore_state)
                                .await
                                .is_err()
                            {
                                let remaining: Vec<crate::acp::RestorableSession> = restore_state
                                    .acp
                                    .restorable_sessions
                                    .lock()
                                    .await
                                    .remove(&connection_id)
                                    .unwrap_or_default();
                                for s in remaining {
                                    crate::core::emit_or_log(
                                        &restore_state.app_handle,
                                        &format!("acp://session-ended/{}", s.session_id),
                                        (),
                                    );
                                }
                                crate::core::emit_or_log(
                                    &restore_state.app_handle,
                                    "sessions-changed",
                                    (),
                                );
                            }
                            crate::core::emit_or_log(
                                &restore_handle,
                                "acp-sessions-restored",
                                connection_id,
                            );
                        });

                        break;
                    }

                    if !reconnected {
                        let remaining: Vec<crate::acp::RestorableSession> = app_state
                            .acp
                            .restorable_sessions
                            .lock()
                            .await
                            .remove(&connection_id)
                            .unwrap_or_default();
                        let had_restorable = !remaining.is_empty();
                        for s in remaining {
                            crate::core::emit_or_log(
                                &app_handle,
                                &format!("acp://session-ended/{}", s.session_id),
                                (),
                            );
                        }
                        if had_restorable {
                            crate::core::emit_or_log(&app_state.app_handle, "sessions-changed", ());
                        }
                        crate::core::emit_or_log(
                            &app_handle,
                            "ssh-connection-failed",
                            connection_id,
                        );
                        *session.state.lock().await = SshConnectionState::Disconnected;
                        break;
                    }
                }
            }
        }
    });
}
