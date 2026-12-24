use serde::{Deserialize, Serialize};
use specta::Type;
use std::sync::Arc;
use tauri::State;

use crate::acp::connection_server::{query_via_server, query_via_server_within, reply};
use crate::core::AppState;
use crate::execution::models::{
    ActiveSessionInfo, ExecutionMode, SessionListEntryDto, SessionListResult,
};
use maestro_protocol::{ServerRequest, ServerResponse, SessionDeleteRequest, SessionListRequest};

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct AcpSessionMeta {
    pub cwd: String,
    pub project_id: Option<i32>,
    pub session_start_sha: Option<String>,
}

#[tauri::command]
pub async fn get_acp_session_meta(
    app_state: State<'_, Arc<AppState>>,
    session_id: String,
) -> Result<AcpSessionMeta, String> {
    let (cwd, project_id, start_sha) = {
        let sessions = app_state.acp.sessions.lock().await;
        let session = sessions
            .get(&session_id)
            .ok_or_else(|| format!("No ACP session for key {}", session_id))?;
        (
            session.cwd.clone(),
            session.project_id,
            session.session_start_sha.clone(),
        )
    };

    // A rebase, amend or reset can leave the start commit unreachable, and `git diff <sha>`
    // then fails for the whole review panel. Report it as absent so the caller falls back to
    // an uncommitted-only diff, which it labels as such.
    let session_start_sha = match (start_sha, project_id) {
        (Some(sha), Some(project_id)) => {
            let (_project, git_conn) =
                crate::core::get_project_with_git_conn(&app_state, project_id).await?;
            let rev = format!("{}^{{commit}}", sha);
            match crate::git::run_git_in_dir(&git_conn, &cwd, &["cat-file", "-e", &rev]).await {
                Ok(_) => Some(sha),
                Err(e) => {
                    log::warn!(
                        "Session {} start commit {} unreachable in {}: {}",
                        session_id,
                        sha,
                        cwd,
                        e
                    );
                    None
                }
            }
        }
        (start_sha, _) => start_sha,
    };

    Ok(AcpSessionMeta {
        cwd,
        project_id,
        session_start_sha,
    })
}

/// Branch currently checked out in the worktree containing `cwd`. The longest matching path wins:
/// Maestro's worktrees sit under the repo root, so a session inside one matches both.
fn branch_for_cwd(worktrees: &[crate::git::ParsedWorktree], cwd: &str) -> Option<String> {
    worktrees
        .iter()
        .filter(|wt| maestro_protocol::paths::path_is_within(cwd, &wt.path))
        .max_by_key(|wt| wt.path.len())
        .and_then(|wt| wt.branch.clone())
}

#[tauri::command]
pub async fn get_active_sessions(
    app_state: State<'_, Arc<AppState>>,
    project_id: i32,
) -> Result<Vec<ActiveSessionInfo>, String> {
    let mut sessions = Vec::new();
    let mut session_cwds: std::collections::HashMap<String, String> =
        std::collections::HashMap::new();

    {
        let acp = app_state.acp.sessions.lock().await;
        for (key, proc) in acp.iter().filter(|(_, p)| p.project_id == Some(project_id)) {
            let native_id = proc.acp_session_id.lock().ok().and_then(|g| g.clone());
            session_cwds.insert(key.clone(), proc.cwd.clone());
            sessions.push(ActiveSessionInfo {
                session_id: key.clone(),
                session_name: proc.session_name.clone(),
                suggested_title: proc.suggested_title.clone(),
                agent_id: Some(proc.agent_id_meta.clone()),
                execution_mode: ExecutionMode::Acp,
                started_at: proc.started_at.clone(),
                task_id: proc.task_id,
                task_name: proc.task_name.clone(),
                task_role: proc.task_role.clone(),
                bot_id: proc.bot_id.clone(),
                branch_name: proc.branch_name.clone(),
                acp_session_id: native_id,
                cwd: proc.cwd.clone(),
                supports_session_list: proc.session_capabilities.supports_session_list,
                supports_session_load: proc.session_capabilities.supports_session_load,
                supports_session_close: proc.session_capabilities.supports_session_close,
                supports_session_delete: proc.session_capabilities.supports_session_delete,
                project_id: Some(project_id),
            });
        }
    }

    // User-controlled PTY shells. These share the session list but are not ACP-managed agents.
    {
        let pty_meta = app_state.pty.session_meta.lock().await;
        for (key, meta) in pty_meta.iter() {
            if meta.project_id != Some(project_id) {
                continue;
            }
            session_cwds.insert(key.clone(), meta.cwd.clone());
            sessions.push(ActiveSessionInfo {
                session_id: key.clone(),
                session_name: meta.session_name.clone(),
                suggested_title: None,
                agent_id: None,
                execution_mode: ExecutionMode::Pty,
                started_at: meta.started_at.clone(),
                task_id: meta.task_id,
                task_name: meta.task_name.clone(),
                // A shell runs no role, even when opened on a task's worktree.
                task_role: None,
                bot_id: None,
                branch_name: meta.branch_name.clone(),
                acp_session_id: None,
                cwd: meta.cwd.clone(),
                supports_session_list: false,
                supports_session_load: false,
                supports_session_close: false,
                supports_session_delete: false,
                project_id: meta.project_id,
            });
        }
    }

    sessions.sort_by(|a, b| a.started_at.cmp(&b.started_at));

    // The branch recorded at spawn goes stale the moment anyone checks out inside the session's
    // directory, so read the current one from git. One `git worktree list` covers every session;
    // the longest matching path wins because Maestro's worktrees live inside the repo itself.
    //
    // Cheap enough for a 10s poll on every connection type: it runs over the connection's exec
    // channel, so it costs a message on an open pipe rather than a `wsl.exe` or `docker exec`
    // start. With no sessions there is nothing to refresh and the query stays purely in-memory.
    if !sessions.is_empty() {
        if let Ok((_project, git_conn)) =
            crate::core::get_project_with_git_conn(&app_state, project_id).await
        {
            match crate::git::list_worktrees(&git_conn).await {
                Ok(worktrees) => {
                    for session in &mut sessions {
                        let Some(cwd) = session_cwds.get(&session.session_id) else {
                            continue;
                        };
                        if let Some(branch) = branch_for_cwd(&worktrees, cwd) {
                            session.branch_name = Some(branch);
                        }
                    }
                }
                Err(e) => log::debug!("branch refresh skipped for project {}: {}", project_id, e),
            }
        }
    }

    Ok(sessions)
}

#[tauri::command]
pub async fn list_acp_sessions(
    app_state: State<'_, Arc<AppState>>,
    project_id: i32,
    agent_id: String,
    cwd: String,
    connection: crate::acp::ConnectionKey,
    cursor: Option<String>,
) -> Result<SessionListResult, String> {
    let resp = query_via_server_within(
        connection,
        &app_state,
        ServerRequest::SessionList(SessionListRequest {
            agent_id: agent_id.clone(),
            cwd: cwd.clone(),
            cursor,
        }),
        reply!(ServerResponse::SessionListOk(response) => response),
        30,
    )
    .await?;
    let supports_session_delete = resp.supports_session_delete;
    let mut entries: Vec<SessionListEntryDto> = resp
        .sessions
        .into_iter()
        .map(|e| SessionListEntryDto {
            session_id: e.session_id,
            title: e.title,
            updated_at: e.updated_at,
            folder: None,
        })
        .collect();

    // Folded in here rather than exposed as its own command: this handler already knows the
    // project, so the name and folder ride along on the reply the history modal is waiting for.
    // Closed rows are asked for too, because history lists conversations the project let go of.
    // Best effort: without them the list still shows, under the agent's own titles.
    let project_path = crate::project::crud::load_project(&app_state, project_id)
        .ok()
        .map(|project| project.path);
    if let Some(project_path) = project_path {
        match crate::acp::connection_server::query_project_sessions_via_server(
            connection,
            project_path.clone(),
            true,
            &app_state,
        )
        .await
        {
            Ok(response) => {
                for entry in &mut entries {
                    let Some(row) = response.sessions.iter().find(|row| {
                        row.agent_id == agent_id && row.acp_session_id == entry.session_id
                    }) else {
                        continue;
                    };
                    entry.folder = relative_to_project(&project_path, &row.cwd);
                    if let Some(name) = &row.meta.session_name {
                        entry.title = Some(name.clone());
                    }
                }
            }
            Err(e) => log::warn!("cannot read the session rows of {project_path}: {e}"),
        }
    }
    Ok(SessionListResult {
        sessions: entries,
        supports_session_delete,
    })
}

#[tauri::command]
pub async fn delete_acp_session(
    app_state: State<'_, Arc<AppState>>,
    agent_id: String,
    session_id: String,
    cwd: String,
    connection: crate::acp::ConnectionKey,
) -> Result<(), String> {
    query_via_server_within(
        connection,
        &app_state,
        ServerRequest::SessionDelete(SessionDeleteRequest {
            agent_id,
            session_id,
            cwd,
        }),
        reply!(ServerResponse::SessionDeleteOk => ()),
        30,
    )
    .await
}

#[tauri::command]
pub async fn rename_acp_session(
    app_state: State<'_, Arc<AppState>>,
    project_id: i32,
    agent_id: String,
    acp_session_id: String,
    display_name: String,
) -> Result<(), String> {
    let (connection_key, project_path) =
        crate::project::crud::target(&app_state, project_id).await?;

    // The daemon only needs a folder for a conversation it has no row for yet. A live session
    // knows its own; one known only to the agent is filed under the project root, which is where
    // Session History opens a session with no folder anyway.
    let mut cwd = project_path.clone();
    {
        let mut sessions = app_state.acp.sessions.lock().await;
        for proc in sessions.values_mut() {
            let matches = proc
                .acp_session_id
                .lock()
                .map(|g| g.as_deref() == Some(&acp_session_id))
                .unwrap_or(false);
            if matches {
                proc.session_name = Some(display_name.clone());
                proc.suggested_title = None;
                cwd = proc.cwd.clone();
                break;
            }
        }
    }

    query_via_server(
        connection_key,
        &app_state,
        ServerRequest::RenameSession(maestro_protocol::RenameSessionRequest {
            project_path,
            agent_id,
            acp_session_id,
            cwd,
            name: display_name,
        }),
        reply!(ServerResponse::RenameSessionOk => ()),
    )
    .await?;

    crate::core::emit_or_log(&app_state.app_handle, "sessions-changed", ());
    Ok(())
}

/// Keep a session's name over the title its agent offered. Taking the title is a rename. The
/// daemon withdraws the offer from every window, this one included.
#[tauri::command]
pub async fn reject_session_title(
    app_state: State<'_, Arc<AppState>>,
    connection: crate::acp::ConnectionKey,
    agent_id: String,
    acp_session_id: String,
    title: String,
) -> Result<(), String> {
    query_via_server(
        connection,
        &app_state,
        ServerRequest::RejectSessionTitle(maestro_protocol::RejectSessionTitleRequest {
            agent_id,
            acp_session_id,
            title,
        }),
        reply!(ServerResponse::RejectSessionTitleOk => ()),
    )
    .await
}

/// What a new session with this agent could be set to, without opening one. `None` when the agent
/// cannot say.
#[tauri::command]
pub async fn get_agent_options(
    app_state: State<'_, Arc<AppState>>,
    agent_id: String,
    cwd: String,
    connection: crate::acp::ConnectionKey,
) -> Result<Option<maestro_protocol::AgentOptions>, String> {
    crate::acp::discovery_handlers::ensure_connection_server(&app_state, connection).await?;
    query_via_server_within(
        connection,
        &app_state,
        ServerRequest::AgentOptions(maestro_protocol::AgentOptionsRequest { agent_id, cwd }),
        reply!(ServerResponse::AgentOptionsOk(options) => options),
        30,
    )
    .await
}

/// Express a session's working directory relative to the project root, which is the form the
/// history modal resolves against the project it has open. `Some("")` is the project root itself;
/// `None` means the directory lies outside the project.
fn relative_to_project(project_path: &str, cwd: &str) -> Option<String> {
    let root = maestro_protocol::paths::tidy_path(project_path);
    let dir = maestro_protocol::paths::tidy_path(cwd);
    if dir == root {
        return Some(String::new());
    }
    dir.strip_prefix(&format!("{root}/")).map(str::to_string)
}

/// Re-emit model/mode state from session fields during replay drain.
async fn emit_init_events_from_session(session_id: &str, app_state: &Arc<AppState>) {
    let (model_id, mode_id, config_options, prompt_capabilities) = {
        let sessions = app_state.acp.sessions.lock().await;
        let Some(session) = sessions.get(session_id) else {
            return;
        };
        (
            session.current_model_id.lock().ok().and_then(|m| m.clone()),
            session.current_mode_id.lock().ok().and_then(|m| m.clone()),
            session.config_options.clone(),
            session.prompt_capabilities.clone(),
        )
    };

    let find_opt = |id: &str| -> Option<&serde_json::Value> {
        config_options
            .iter()
            .find(|o| o.get("id").and_then(|v| v.as_str()) == Some(id))
    };

    if let Some(model_opt) = find_opt("model") {
        let options = model_opt
            .get("options")
            .and_then(|v| v.as_array())
            .map(|a| a.as_slice())
            .unwrap_or(&[]);
        let current = model_id.unwrap_or_else(|| {
            options
                .first()
                .and_then(|v| v.get("value"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string()
        });
        let payload = serde_json::json!({
            "current_model_id": current,
            "available_models": options.iter().map(|v| serde_json::json!({
                "model_id": v.get("value").and_then(|s| s.as_str()).unwrap_or(""),
                "name": v.get("name").and_then(|s| s.as_str()).unwrap_or(""),
            })).collect::<Vec<_>>(),
        });
        crate::core::emit_or_log(
            &app_state.app_handle,
            &format!("acp://session-models/{}", session_id),
            &payload,
        );
    }
    if let Some(mode_opt) = find_opt("mode") {
        let options = mode_opt
            .get("options")
            .and_then(|v| v.as_array())
            .map(|a| a.as_slice())
            .unwrap_or(&[]);
        let current = mode_id.unwrap_or_else(|| {
            options
                .first()
                .and_then(|v| v.get("value"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string()
        });
        let payload = serde_json::json!({
            "current_mode_id": current,
            "available_modes": options.iter().map(|v| serde_json::json!({
                "mode_id": v.get("value").and_then(|s| s.as_str()).unwrap_or(""),
                "name": v.get("name").and_then(|s| s.as_str()).unwrap_or(""),
            })).collect::<Vec<_>>(),
        });
        crate::core::emit_or_log(
            &app_state.app_handle,
            &format!("acp://session-modes/{}", session_id),
            &payload,
        );
    }
    if let Some(capabilities) = prompt_capabilities {
        crate::core::emit_or_log(
            &app_state.app_handle,
            &format!("acp://session-capabilities/{}", session_id),
            &capabilities,
        );
    }
}

#[tauri::command]
pub async fn drain_acp_replay(
    app_state: State<'_, Arc<AppState>>,
    session_id: &str,
) -> Result<(), String> {
    let replay_arc = {
        let sessions = app_state.acp.sessions.lock().await;
        sessions
            .get(session_id)
            .map(|s| Arc::clone(&s.replay_buffer))
    };
    let Some(replay_arc) = replay_arc else {
        return Ok(());
    };
    let buffered = {
        let mut buf = replay_arc
            .lock()
            .map_err(|e| format!("Lock poisoned: {}", e))?;
        buf.take()
    };
    let (is_initialized, turn_active) = {
        let sessions = app_state.acp.sessions.lock().await;
        sessions
            .get(session_id)
            .map(|s| {
                (
                    s.initialized.lock().ok().is_some_and(|g| *g),
                    s.turn_active.load(std::sync::atomic::Ordering::Acquire),
                )
            })
            .unwrap_or((false, false))
    };
    if let Some(events) = buffered {
        for payload in events {
            crate::core::emit_or_log(
                &app_state.app_handle,
                &format!("acp://session-update/{}", session_id),
                &payload,
            );
        }
        if is_initialized {
            emit_init_events_from_session(session_id, &app_state).await;
            crate::core::emit_or_log(
                &app_state.app_handle,
                &format!("acp://replay-drained/{}", session_id),
                turn_active,
            );
        }
    } else if is_initialized {
        // Buffer already consumed (no replay buffer for new sessions, or drained before
        // panel mounted). Emit replay-drained so late-mounting panels complete
        // initialization instead of waiting for the 15 s stale timeout.
        emit_init_events_from_session(session_id, &app_state).await;
        crate::core::emit_or_log(
            &app_state.app_handle,
            &format!("acp://replay-drained/{}", session_id),
            turn_active,
        );
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{branch_for_cwd, relative_to_project};
    use crate::git::ParsedWorktree;

    fn worktree(path: &str, branch: &str) -> ParsedWorktree {
        ParsedWorktree {
            path: path.to_string(),
            branch: Some(branch.to_string()),
            head: String::new(),
            is_prunable: false,
        }
    }

    #[test]
    fn session_takes_the_branch_of_its_own_worktree_not_the_repo_root() {
        let worktrees = vec![
            worktree("/repo", "main"),
            worktree("/repo/.maestro/worktrees/session-3", "maestro/lucky-fern"),
        ];
        assert_eq!(
            branch_for_cwd(&worktrees, "/repo/.maestro/worktrees/session-3/src").as_deref(),
            Some("maestro/lucky-fern"),
        );
        assert_eq!(branch_for_cwd(&worktrees, "/repo").as_deref(), Some("main"));
        assert_eq!(branch_for_cwd(&worktrees, "/elsewhere"), None);
    }

    /// A directory outside the project has no relative form, and a sibling sharing the project's
    /// name as a prefix is outside it.
    #[test]
    fn session_folders_are_relative_to_the_project() {
        assert_eq!(
            relative_to_project("/home/me/proj", "/home/me/proj"),
            Some(String::new())
        );
        assert_eq!(
            relative_to_project("/home/me/proj/", "/home/me/proj/.maestro/worktrees/task-7"),
            Some(".maestro/worktrees/task-7".to_string())
        );
        assert_eq!(
            relative_to_project(
                "C:\\dev\\proj",
                "C:\\dev\\proj\\.maestro\\worktrees\\task-7"
            ),
            Some(".maestro/worktrees/task-7".to_string())
        );
        assert_eq!(
            relative_to_project("/home/me/proj", "/home/me/elsewhere"),
            None
        );
        assert_eq!(
            relative_to_project("/home/me/proj", "/home/me/proj-two"),
            None
        );
    }
}
