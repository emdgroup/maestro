use std::collections::{HashMap, VecDeque};
use std::sync::Arc;

use acp::schema::ProtocolVersion;
use acp::v1::schema::{
    AuthCapabilities, AuthMethod, BooleanConfigOptionCapabilities, ClientCapabilities,
    ClientSessionCapabilities, CloseSessionRequest, CompactionCapabilities, ContentBlock,
    CreateTerminalRequest, CreateTerminalResponse, DeleteSessionRequest, ElicitationCapabilities,
    ElicitationFormCapabilities, EnvVariable, Implementation, InitialSessionConfigOption,
    InitializeRequest, KillTerminalRequest, KillTerminalResponse, ListSessionsRequest,
    LoadSessionRequest, McpServer, McpServerStdio, NewSessionRequest, NoticeCapabilities,
    PlanCapabilities, ReleaseTerminalRequest, ReleaseTerminalResponse, RequestPermissionRequest,
    RequestPermissionResponse, SessionConfigOptionsCapabilities, SessionConfigValueId,
    SessionNotification, SessionOptionsRequest, SubagentCapabilities, SystemPrompt,
    TerminalExitStatus, TerminalOutputRequest, TerminalOutputResponse, TokenUsageCapabilities,
    WaitForTerminalExitRequest, WaitForTerminalExitResponse,
};
use agent_client_protocol as acp;
use maestro_protocol::{
    AgentOptions, AuthMethodInfo, ConfigOptionUpdatedResponse, ErrorResponse,
    PromptCapabilitiesInfo, ServerResponse, SessionListEntry,
    SessionModeState as ProtocolSessionModeState, SessionModelState as ProtocolSessionModelState,
    AUTH_REQUIRED_ERROR, SESSION_GONE_ERROR, SESSION_LOAD_FAILED_ERROR,
};
use tokio::sync::{mpsc, oneshot, Mutex};
use tokio_util::compat::{TokioAsyncReadCompatExt, TokioAsyncWriteCompatExt};

use super::command_loop::{
    convert_acp_modes, extract_prompt_capabilities, models_from_config_options,
    modes_from_config_options, run_command_loop, serialize_config_options,
};
use super::handlers::{configure_acp_builder, ConnectionHandlers};
use super::v2;
use crate::agent;
use crate::mcp_config::McpTransportSupport;
use crate::send_response;
use crate::sessions::{
    ActiveSession, AgentCapabilities, AgentConnection, AgentConnectionHandle, AgentLink,
    SessionCommand, SharedSessionState,
};

pub(crate) struct SpawnResult {
    pub(crate) session: ActiveSession,
    pub(crate) models: Option<ProtocolSessionModelState>,
    pub(crate) modes: Option<ProtocolSessionModeState>,
    pub(crate) prompt_capabilities: PromptCapabilitiesInfo,
    pub(crate) supports_session_list: bool,
    pub(crate) supports_session_load: bool,
    pub(crate) supports_session_close: bool,
    pub(crate) supports_session_delete: bool,
    pub(crate) acp_session_id: String,
    pub(crate) config_options: Option<Vec<serde_json::Value>>,
    /// The initial settings the session opened with, see [`crate::sessions::applied_settings`].
    pub(crate) applied: Vec<String>,
}

/// A session that came back: itself, its models, modes, prompt capabilities and config options,
/// and the initial settings it opened with.
pub(crate) type LoadedSession = (
    ActiveSession,
    Option<ProtocolSessionModelState>,
    Option<ProtocolSessionModeState>,
    PromptCapabilitiesInfo,
    Option<Vec<serde_json::Value>>,
    Vec<String>,
);

/// `initial` as `session/new` and `session/load` carry it. Only for an agent that advertises
/// `sessionCapabilities.options`, as the spec requires.
fn initial_options_for(
    initial: &[(&'static str, String)],
    supported: bool,
) -> Vec<InitialSessionConfigOption> {
    initial
        .iter()
        .filter(|_| supported)
        .map(|(id, value)| {
            InitialSessionConfigOption::new(*id, SessionConfigValueId::new(value.clone()))
        })
        .collect()
}

/// Which initial settings took, each announced as setting it afterwards would have been: a window
/// adopting a session the daemon started learns its options from nothing else.
pub(super) async fn announce_applied(
    stdout: &crate::ClientOut,
    maestro_session_id: &str,
    initial: &[(&'static str, String)],
    supported: bool,
    config_options: Option<&Vec<serde_json::Value>>,
) -> Vec<String> {
    if !supported {
        return Vec::new();
    }
    let applied = crate::sessions::applied_settings(initial, config_options);
    for (id, value) in &initial[..applied.len()] {
        let updated = ServerResponse::ConfigOptionUpdated(ConfigOptionUpdatedResponse {
            session_id: maestro_session_id.to_string(),
            config_id: id.to_string(),
            value: value.clone(),
            config_options: config_options.cloned().unwrap_or_default(),
        });
        let _ = send_response(stdout, &updated).await;
    }
    applied
}

/// What a new session in `cwd` could be set to, without opening one. `None` when the agent cannot
/// say.
pub(crate) async fn agent_options(
    conn: &AgentConnectionHandle,
    cwd: &str,
) -> Result<Option<AgentOptions>, String> {
    if !conn.capabilities.supports_options {
        return Ok(None);
    }
    let cx = match &conn.connection {
        AgentLink::V1(cx) => cx,
        AgentLink::V2(link) => return v2::agent_options(link, cwd).await.map(Some),
    };
    let answer = cx
        .send_request(SessionOptionsRequest::new(std::path::PathBuf::from(cwd)))
        .block_task()
        .await
        .map_err(|e| format!("session/options failed: {e}"))?;
    let options = answer.config_options.as_deref().unwrap_or_default();
    Ok(Some(AgentOptions {
        models: models_from_config_options(options),
        modes: modes_from_config_options(options)
            .or_else(|| convert_acp_modes(answer.modes.as_ref())),
        config_options: serialize_config_options(options),
    }))
}

/// Load `.mcp.json` for `cwd`, then the servers the user manages for `agent_id` on this machine,
/// and report what was dropped and why.
///
/// Shared by `session/new` and `session/load` so a resumed session sees the same servers as a
/// fresh one — an agent that reconnects its MCP servers on load would otherwise lose them.
pub(super) async fn mcp_servers_for(
    cwd: &str,
    support: McpTransportSupport,
    maestro_session_id: &str,
    agent_id: &str,
    bot_id: Option<&str>,
) -> Vec<McpServer> {
    let mut loaded = crate::mcp_config::load_mcp_servers(cwd, support).await;
    let taken = loaded.servers.iter().map(mcp_server_name).collect();
    let managed = crate::mcp_store::servers_for(agent_id, support, &taken);
    if !managed.servers.is_empty() {
        crate::send_diag(
            "info",
            format!(
                "[mcp] forwarding {} managed server(s) for {agent_id}",
                managed.servers.len()
            ),
        );
    }
    loaded.skipped.extend(managed.skipped);
    for reason in &loaded.skipped {
        crate::send_diag("warn", format!("[mcp] skipped {reason}"));
    }
    if !loaded.servers.is_empty() {
        crate::send_diag(
            "info",
            format!(
                "[mcp] forwarding {} server(s) from {}",
                loaded.servers.len(),
                crate::mcp_config::MCP_CONFIG_FILE
            ),
        );
    }
    let mut servers = loaded.servers;
    servers.extend(managed.servers);
    if let Some(server) = maestro_mcp_server(maestro_session_id, bot_id) {
        servers.push(server);
    }
    servers
}

/// `text` as the session's system prompt, appended to the agent's own instructions. Sent only to an
/// agent that advertises `sessionCapabilities.systemPrompt`, as the spec requires.
fn system_prompt_for(text: Option<&str>, supported: bool) -> Option<SystemPrompt> {
    text.filter(|_| supported)
        .map(|text| SystemPrompt::new(vec![ContentBlock::from(text)]))
}

fn mcp_server_name(server: &McpServer) -> String {
    match server {
        McpServer::Stdio(s) => s.name.clone(),
        McpServer::Http(s) => s.name.clone(),
        McpServer::Sse(s) => s.name.clone(),
        _ => String::new(),
    }
}

/// Maestro's own MCP server, as a stdio entry pointing back at this binary.
///
/// Stdio rather than http: it is the ACP v1 baseline every agent must support, so this needs no
/// capability gate and no listening HTTP server. Port, token and session travel as environment
/// variables on the entry itself, so the shim guesses nothing and inherits nothing.
///
/// Absent when the gateway failed to bind — the session still works, without canvas and task
/// tools, which beats refusing to start it.
fn maestro_mcp_server(maestro_session_id: &str, bot_id: Option<&str>) -> Option<McpServer> {
    let Some((port, token)) = crate::mcp_gateway::gateway_address() else {
        crate::send_diag(
            "warn",
            "[mcp] no gateway, so this session gets no canvas or task tools",
        );
        return None;
    };
    let executable = match std::env::current_exe() {
        Ok(path) => path,
        Err(e) => {
            crate::send_diag("warn", format!("[mcp] cannot locate maestro-server: {e}"));
            return None;
        }
    };
    crate::send_diag(
        "info",
        format!(
            "[mcp] forwarding {} (stdio)",
            crate::mcp_gateway::MCP_SERVER_NAME
        ),
    );
    let mut env = vec![
        EnvVariable::new(crate::mcp_gateway::MCP_GATEWAY_PORT_ENV, port.to_string()),
        EnvVariable::new(crate::mcp_gateway::MCP_GATEWAY_TOKEN_ENV, token.clone()),
        EnvVariable::new(
            crate::mcp_gateway::MCP_GATEWAY_SESSION_ENV,
            maestro_session_id.to_string(),
        ),
    ];
    if let Some(bot_id) = bot_id {
        env.push(EnvVariable::new(
            crate::mcp_gateway::MCP_GATEWAY_BOT_ENV,
            bot_id.to_string(),
        ));
    }
    Some(McpServer::Stdio(
        McpServerStdio::new(crate::mcp_gateway::MCP_SERVER_NAME, executable)
            .args(vec!["mcp".to_string()])
            .env(env),
    ))
}

/// Resolve the project's extra workspace roots and report what was dropped and why.
pub(super) async fn additional_directories_for(
    raw: &[String],
    supported: bool,
) -> Vec<std::path::PathBuf> {
    let home = maestro_protocol::paths::home_dir()
        .ok()
        .map(|home| home.to_string_lossy().into_owned());
    let (dirs, skipped) =
        crate::workspace_roots::resolve_additional_directories(raw, supported, home.as_deref());
    for reason in &skipped {
        crate::send_diag("warn", format!("[roots] skipped {reason}"));
    }
    if !dirs.is_empty() {
        crate::send_diag(
            "info",
            format!("[roots] {} additional workspace root(s)", dirs.len()),
        );
    }
    dirs
}

/// Cap on `next_cursor` follow-ups, so a misbehaving agent cannot loop forever.
const SESSION_LIST_MAX_PAGES: usize = 20;

/// List sessions using an already-initialized connection (fast path for `SessionList`).
///
/// `cwd` is filtered here, not forwarded: the agent resolves it against a live `git worktree
/// list`, which hides every session whose worktree Maestro has since deleted.
pub(crate) async fn session_list_on_connection(
    conn: &AgentConnectionHandle,
    cwd: &str,
    cursor: Option<String>,
) -> Result<(Vec<SessionListEntry>, Option<String>), String> {
    // Listing, closing and deleting are the same requests in both ACP versions.
    let cx = conn.connection.raw();
    let mut entries: Vec<SessionListEntry> = Vec::new();
    let mut cursor = cursor;
    for _ in 0..SESSION_LIST_MAX_PAGES {
        let mut req = ListSessionsRequest::new();
        if let Some(c) = cursor {
            req = req.cursor(c);
        }
        let resp = cx
            .send_request(req)
            .block_task()
            .await
            .map_err(|e| format!("session/list failed: {}", e))?;
        entries.extend(
            resp.sessions
                .into_iter()
                .filter(|s| maestro_protocol::paths::path_is_within(&s.cwd.to_string_lossy(), cwd))
                .map(|s| SessionListEntry {
                    session_id: s.session_id.to_string(),
                    title: s.title,
                    updated_at: s.updated_at,
                }),
        );
        cursor = resp.next_cursor;
        if cursor.is_none() {
            break;
        }
    }

    // An agent that only lists when given a `cwd` keeps working as it did before.
    if entries.is_empty() {
        let resp = cx
            .send_request(ListSessionsRequest::new().cwd(std::path::PathBuf::from(cwd)))
            .block_task()
            .await
            .map_err(|e| format!("session/list failed: {}", e))?;
        entries = resp
            .sessions
            .into_iter()
            .map(|s| SessionListEntry {
                session_id: s.session_id.to_string(),
                title: s.title,
                updated_at: s.updated_at,
            })
            .collect();
    }

    // Entries now come from several project directories and nothing downstream orders them.
    entries.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    Ok((entries, None))
}

/// Close a session using an already-initialized connection (fast path for `SessionClose`).
pub(crate) async fn session_close_on_connection(
    conn: &AgentConnectionHandle,
    session_id: String,
) -> Result<(), String> {
    let cx = conn.connection.raw();
    cx.send_request(CloseSessionRequest::new(session_id))
        .block_task()
        .await
        .map_err(|e| format!("session/close failed: {}", e))?;
    Ok(())
}

/// Delete a session from history using an already-initialized connection (fast path for `SessionDelete`).
pub(crate) async fn session_delete_on_connection(
    conn: &AgentConnectionHandle,
    session_id: String,
) -> Result<(), String> {
    let cx = conn.connection.raw();
    cx.send_request(DeleteSessionRequest::new(session_id))
        .block_task()
        .await
        .map_err(|e| format!("session/delete failed: {}", e))?;
    Ok(())
}

/// Create a new session on an already-initialized agent connection (fast path).
///
/// Sends `session/new` on the existing connection instead of spawning a fresh agent process.
/// Registers the session route in the agent's router so shared handlers dispatch correctly.
/// Returns `Ok(SpawnResult)` on success.
/// Returns `Err(message)` on failure; the error response has already been sent to stdout.
/// The caller must NOT evict the agent connection when the message is `AUTH_REQUIRED_ERROR`.
#[allow(clippy::too_many_arguments)]
pub(crate) async fn create_session_on_connection(
    conn: &AgentConnectionHandle,
    maestro_session_id: String,
    agent_id: &str,
    cwd: &str,
    additional_directories: &[String],
    system_prompt: Option<&str>,
    bot_id: Option<&str>,
    initial: &[(&'static str, String)],
    stdout: crate::ClientOut,
) -> Result<SpawnResult, String> {
    crate::send_diag(
        "info",
        format!("[session] session/new maestro_id={maestro_session_id}"),
    );
    let cx = match &conn.connection {
        AgentLink::V1(cx) => cx.clone(),
        AgentLink::V2(link) => {
            let opening = v2::Opening {
                maestro_session_id,
                agent_id,
                cwd,
                additional_directories,
                system_prompt,
                bot_id,
                initial,
                stdout,
            };
            return v2::create_session(conn, link, opening).await;
        }
    };
    let mcp_servers = mcp_servers_for(
        cwd,
        conn.capabilities.mcp_transports,
        &maestro_session_id,
        agent_id,
        bot_id,
    )
    .await;
    let roots = additional_directories_for(
        additional_directories,
        conn.capabilities.supports_additional_directories,
    )
    .await;
    // An agent that reports the user signed out is not asked for a session it would refuse: the
    // same `auth_required` comes back at once, and the window offers sign-in.
    let raw = conn.connection.raw();
    let answer = if conn.auth_status.signed_out(&raw, &stdout).await {
        Err(AUTH_REQUIRED_ERROR.to_string())
    } else {
        cx.send_request(
            NewSessionRequest::new(std::path::PathBuf::from(cwd))
                .mcp_servers(mcp_servers)
                .additional_directories(roots)
                .system_prompt(system_prompt_for(
                    system_prompt,
                    conn.capabilities.supports_system_prompt,
                ))
                .config_options(initial_options_for(
                    initial,
                    conn.capabilities.supports_options,
                )),
        )
        .block_task()
        .await
        .map_err(|e| {
            if e.code == acp::ErrorCode::AUTH_REQUIRED {
                AUTH_REQUIRED_ERROR.to_string()
            } else {
                format!("ACP new_session failed: {}", e)
            }
        })
    };
    // The agent refused on its own though the last report did not say signed out: ask, so a
    // start that waits for the sign-in knows to.
    if answer.as_ref().is_err_and(|m| m == AUTH_REQUIRED_ERROR)
        && conn.capabilities.supports_auth_status
        && !crate::auth::waits_for_sign_in(agent_id)
    {
        crate::auth::refresh_status(&raw, &conn.auth_status, &stdout).await;
    }
    let session_response = match answer {
        Ok(r) => r,
        Err(message) => {
            let _ = send_response(
                &stdout,
                &ServerResponse::Error(ErrorResponse {
                    message: message.clone(),
                    session_id: None,
                }),
            )
            .await;
            return Err(message);
        }
    };

    let models = session_response
        .config_options
        .as_deref()
        .and_then(models_from_config_options);
    let modes = session_response
        .config_options
        .as_deref()
        .and_then(modes_from_config_options)
        .or_else(|| convert_acp_modes(session_response.modes.as_ref()));
    let config_options = session_response
        .config_options
        .as_deref()
        .map(serialize_config_options);
    let session_id = session_response.session_id.clone();
    let acp_session_id_str = session_id.to_string();

    let (cmd_tx, cmd_rx) = mpsc::channel::<SessionCommand>(16);
    let pending_permissions: crate::sessions::PendingPermissions =
        Arc::new(Mutex::new(HashMap::new()));
    let pending_elicitations: crate::sessions::PendingElicitations =
        Arc::new(Mutex::new(HashMap::new()));
    let session_state = Arc::new(SharedSessionState {
        pending_permissions: Arc::clone(&pending_permissions),
        pending_elicitations: Arc::clone(&pending_elicitations),
        task: Default::default(),
    });

    conn.router
        .register(
            acp_session_id_str.clone(),
            maestro_session_id.clone(),
            session_state,
        )
        .await;
    crate::usage_store::note_session(
        &maestro_session_id,
        false,
        models.as_ref().map(|m| m.current_model_id.clone()),
    );
    let applied = announce_applied(
        &stdout,
        &maestro_session_id,
        initial,
        conn.capabilities.supports_options,
        config_options.as_ref(),
    )
    .await;

    let so = Arc::clone(&stdout);
    let sid = maestro_session_id.clone();
    let prompt_capabilities =
        conn.capabilities
            .prompt_capabilities
            .clone()
            .unwrap_or(PromptCapabilitiesInfo {
                embedded_context: false,
                image: false,
                audio: false,
            });
    let supports_session_list = conn.capabilities.supports_session_list;
    let supports_session_load = conn.capabilities.supports_session_load;
    let supports_session_close = conn.capabilities.supports_session_close;
    let supports_session_delete = conn.capabilities.supports_session_delete;

    let router = Arc::clone(&conn.router);
    let turn_active = crate::sessions::new_turn_flag();
    let task = tokio::spawn(run_command_loop(
        cmd_rx,
        cx,
        session_id,
        so,
        sid,
        Some(Arc::clone(&router)),
        Arc::clone(&turn_active),
    ));

    Ok(SpawnResult {
        session: ActiveSession {
            cmd_tx,
            pending_permissions,
            pending_elicitations,
            task,
            cleanup: Some(crate::sessions::SessionCleanup {
                acp_session_id: acp_session_id_str.clone(),
                router,
            }),
            agent_id: String::new(),
            cwd: String::new(),
            additional_directories: Vec::new(),
            project: None,
            turn_active,
            idle_marked: false,
            preamble: None,
        },
        models,
        modes,
        prompt_capabilities,
        supports_session_list,
        supports_session_load,
        supports_session_close,
        supports_session_delete,
        acp_session_id: acp_session_id_str,
        config_options,
        applied,
    })
}

/// Load an existing session on an already-initialized `AgentConnection` (fast path for SessionLoad).
///
/// Sends `session/load` on the existing connection instead of spawning a fresh agent process.
/// Registers the session route in the agent's router so shared handlers dispatch correctly.
/// Ok(Some) = success; Ok(None) = ACP-level error (connection still alive, error already sent);
/// Err(()) = transport failure (connection dead, error already sent).
#[allow(clippy::too_many_arguments)]
pub(crate) async fn load_session_on_connection(
    conn: &AgentConnectionHandle,
    maestro_session_id: String,
    resume_session_id: String,
    agent_id: &str,
    cwd: &str,
    additional_directories: &[String],
    system_prompt: Option<&str>,
    bot_id: Option<&str>,
    initial: &[(&'static str, String)],
    stdout: crate::ClientOut,
) -> Result<Option<LoadedSession>, ()> {
    let cx = match &conn.connection {
        AgentLink::V1(cx) => cx.clone(),
        AgentLink::V2(link) => {
            let opening = v2::Opening {
                maestro_session_id,
                agent_id,
                cwd,
                additional_directories,
                system_prompt,
                bot_id,
                initial,
                stdout,
            };
            return v2::load_session(conn, link, resume_session_id, opening).await;
        }
    };

    let (cmd_tx, cmd_rx) = mpsc::channel::<SessionCommand>(16);
    let pending_permissions: crate::sessions::PendingPermissions =
        Arc::new(Mutex::new(HashMap::new()));
    let pending_elicitations: crate::sessions::PendingElicitations =
        Arc::new(Mutex::new(HashMap::new()));
    let session_state = Arc::new(SharedSessionState {
        pending_permissions: Arc::clone(&pending_permissions),
        pending_elicitations: Arc::clone(&pending_elicitations),
        task: Default::default(),
    });

    // Register the route before sending the request so that history notifications
    // emitted during session/load are routed correctly instead of being dropped.
    conn.router
        .register(
            resume_session_id.clone(),
            maestro_session_id.clone(),
            session_state,
        )
        .await;

    let load_req =
        LoadSessionRequest::new(resume_session_id.clone(), std::path::PathBuf::from(cwd))
            .mcp_servers(
                mcp_servers_for(
                    cwd,
                    conn.capabilities.mcp_transports,
                    &maestro_session_id,
                    agent_id,
                    bot_id,
                )
                .await,
            )
            .additional_directories(
                additional_directories_for(
                    additional_directories,
                    conn.capabilities.supports_additional_directories,
                )
                .await,
            )
            .system_prompt(system_prompt_for(
                system_prompt,
                conn.capabilities.supports_system_prompt,
            ))
            .config_options(initial_options_for(
                initial,
                conn.capabilities.supports_options,
            ));
    let load_response = match cx.send_request(load_req).block_task().await {
        Ok(r) => r,
        Err(e) => {
            conn.router.unregister(&resume_session_id).await;
            let _ = send_response(
                &stdout,
                &ServerResponse::Error(ErrorResponse {
                    // Only the agent saying it has no such conversation is final. Every other
                    // failure, a crash or a lapsed sign-in among them, may succeed next time.
                    message: format!(
                        "{}: {}",
                        if e.code == acp::ErrorCode::RESOURCE_NOT_FOUND {
                            SESSION_GONE_ERROR
                        } else {
                            SESSION_LOAD_FAILED_ERROR
                        },
                        e
                    ),
                    session_id: Some(maestro_session_id.clone()),
                }),
            )
            .await;
            // Named ACP error codes mean the agent responded — connection is still alive.
            // Transport failures (channel closed, I/O error) appear as INTERNAL_ERROR or another code.
            let connection_alive = matches!(
                e.code,
                acp::ErrorCode::RESOURCE_NOT_FOUND
                    | acp::ErrorCode::METHOD_NOT_FOUND
                    | acp::ErrorCode::INVALID_PARAMS
                    | acp::ErrorCode::AUTH_REQUIRED
                    | acp::ErrorCode::PARSE_ERROR
                    | acp::ErrorCode::INVALID_REQUEST
            );
            return if connection_alive { Ok(None) } else { Err(()) };
        }
    };
    crate::send_diag(
        "info",
        format!(
            "[session] session/load maestro_id={maestro_session_id} resume={resume_session_id}"
        ),
    );

    let models = load_response
        .config_options
        .as_deref()
        .and_then(models_from_config_options);
    let modes = load_response
        .config_options
        .as_deref()
        .and_then(modes_from_config_options)
        .or_else(|| convert_acp_modes(load_response.modes.as_ref()));
    let config_options = load_response
        .config_options
        .as_deref()
        .map(serialize_config_options);
    let session_id = acp::v1::schema::SessionId::new(resume_session_id.clone());

    let prompt_capabilities =
        conn.capabilities
            .prompt_capabilities
            .clone()
            .unwrap_or(PromptCapabilitiesInfo {
                embedded_context: false,
                image: false,
                audio: false,
            });

    crate::usage_store::note_session(
        &maestro_session_id,
        true,
        models.as_ref().map(|m| m.current_model_id.clone()),
    );
    let applied = announce_applied(
        &stdout,
        &maestro_session_id,
        initial,
        conn.capabilities.supports_options,
        config_options.as_ref(),
    )
    .await;

    let so = Arc::clone(&stdout);
    let sid = maestro_session_id;
    let router = Arc::clone(&conn.router);
    let turn_active = crate::sessions::new_turn_flag();
    let task = tokio::spawn(run_command_loop(
        cmd_rx,
        cx,
        session_id,
        so,
        sid,
        Some(Arc::clone(&router)),
        Arc::clone(&turn_active),
    ));

    Ok(Some((
        ActiveSession {
            cmd_tx,
            pending_permissions,
            pending_elicitations,
            task,
            cleanup: Some(crate::sessions::SessionCleanup {
                acp_session_id: resume_session_id,
                router,
            }),
            agent_id: String::new(),
            cwd: String::new(),
            additional_directories: Vec::new(),
            project: None,
            turn_active,
            idle_marked: false,
            preamble: None,
        },
        models,
        modes,
        prompt_capabilities,
        config_options,
        applied,
    )))
}

/// How much of an agent's stderr a startup failure quotes.
const STDERR_TAIL_LINES: usize = 6;
const STDERR_LINE_CHARS: usize = 300;

type StderrTail = Arc<std::sync::Mutex<VecDeque<String>>>;

/// Keep `line` if it helps explain a crash. Blank lines and stack frames are dropped, or a Node
/// stack trace would push the error message itself out of the tail.
fn push_stderr_line(tail: &mut VecDeque<String>, line: &str) {
    let line = line.trim();
    if line.is_empty() || line.starts_with("at ") {
        return;
    }
    if tail.len() == STDERR_TAIL_LINES {
        tail.pop_front();
    }
    tail.push_back(line.chars().take(STDERR_LINE_CHARS).collect());
}

/// What to report for an agent that went away before it was ready. The transport only knows that it
/// closed, so the reason is whatever the agent printed on the way out.
async fn startup_exit_message(stderr: Option<(StderrTail, tokio::task::JoinHandle<()>)>) -> String {
    let mut message = "the agent exited during startup".to_string();
    if let Some((tail, reader)) = stderr {
        // stdout can close before the last of stderr is read. Bounded, because a process the agent
        // left behind can hold the pipe open.
        let _ = tokio::time::timeout(std::time::Duration::from_secs(1), reader).await;
        for (i, line) in tail.lock().unwrap().iter().enumerate() {
            message.push_str(if i == 0 { ":\n" } else { "\n" });
            message.push_str(line);
        }
    }
    message
}

/// Spawn an agent process and run `initialize` only — no session created yet.
/// The returned `AgentConnection` holds a live connection that can serve N sessions via
/// `session/new` calls.
///
/// ACP v2 is tried first. An agent that does not speak it is started a second time and initialized
/// with v1, as the spec asks, and what it speaks is remembered so that the next start goes straight
/// there. One that failed is started with v1 as well, and that attempt reports why if it fails too.
pub(crate) async fn pre_initialize_agent(
    agent_id: &str,
    spawn_cmd: &str,
    spawn_args: &[String],
    spawn_env: &HashMap<String, String>,
    cwd: &str,
    stdout: crate::ClientOut,
) -> Option<AgentConnection> {
    let launch = agent::probe::launch(spawn_cmd, spawn_args, spawn_env);
    if agent::probe::known(&launch) != Some(1) {
        match v2::start(agent_id, spawn_cmd, spawn_args, spawn_env, cwd, &stdout).await {
            v2::Start::Ready(connection) => {
                agent::probe::remember(launch, 2);
                return Some(*connection);
            }
            v2::Start::Older => agent::probe::remember(launch, 1),
            v2::Start::Failed(reason) => crate::send_diag(
                "warn",
                format!("[agent] could not start with ACP v2, trying v1: {reason}"),
            ),
        }
    }
    let mut child = match agent::spawn_agent_subprocess(spawn_cmd, spawn_args, cwd, spawn_env).await
    {
        Ok(c) => c,
        Err(e) => {
            let _ = send_response(
                &stdout,
                &ServerResponse::Error(ErrorResponse {
                    message: e,
                    session_id: None,
                }),
            )
            .await;
            return None;
        }
    };

    let child_stdin = child.stdin.take().expect("child stdin must be piped");
    let child_stdout = child.stdout.take().expect("child stdout must be piped");
    // Drain agent stderr so the subprocess never blocks on a full pipe buffer,
    // and forward each line as a diagnostic for cross-platform debugging.
    let stderr = child.stderr.take().map(|stderr_pipe| {
        let tail = StderrTail::default();
        let tail_task = Arc::clone(&tail);
        let reader = tokio::spawn(async move {
            use tokio::io::{AsyncBufReadExt, BufReader};
            let mut lines = BufReader::new(stderr_pipe).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                push_stderr_line(&mut tail_task.lock().unwrap(), &line);
                crate::send_diag("warn", format!("[agent stderr] {line}"));
            }
        });
        (tail, reader)
    });
    let outgoing = child_stdin.compat_write();
    let incoming = child_stdout.compat();
    let transport = acp::ByteStreams::new(outgoing, incoming);

    let (handlers, router) = ConnectionHandlers::new(Arc::clone(&stdout), agent_id);
    let terms = Arc::clone(&handlers.terminals);
    let auth_status = Arc::clone(&handlers.auth_status);
    let auth_status_task = Arc::clone(&auth_status);
    let router_task = Arc::clone(&router);
    let stdout_task = Arc::clone(&stdout);

    // Channels: ready signal carries capabilities + cloned connection handle
    type ReadyPayload = Result<(AgentCapabilities, acp::v1::ConnectionTo<acp::Agent>), String>;
    let (ready_tx, ready_rx) = oneshot::channel::<ReadyPayload>();
    let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();

    let connection_task = tokio::spawn(async move {
        let result = configure_acp_builder!(handlers, terms)
            .connect_with(transport, async move |cx: acp::v1::ConnectionTo<acp::Agent>| {
                let init_result = cx
                    .send_request(
                        InitializeRequest::new(ProtocolVersion::V1)
                            .client_info(Implementation::new("maestro-server", "0.1.0"))
                            .client_capabilities(
                                ClientCapabilities::new()
                                    .terminal(true)
                                    .auth(AuthCapabilities::new().terminal(true))
                                    .elicitation(
                                        ElicitationCapabilities::new()
                                            .form(ElicitationFormCapabilities::new()),
                                    )
                                    // Without these agents report a compaction or a notice as
                                    // transcript text, or not at all; with them they send
                                    // `compaction_update` and `notice`, which the activity panel
                                    // draws as rows of their own.
                                    .session(
                                        ClientSessionCapabilities::new()
                                            .compaction(CompactionCapabilities::new())
                                            .notices(NoticeCapabilities::new())
                                            // Tokens per model call. See `usage_store`.
                                            .token_usage(TokenUsageCapabilities::new())
                                            // Boolean options as such (Claude's Fast mode), not as
                                            // an off/on select. The compose bar draws a switch.
                                            .config_options(
                                                SessionConfigOptionsCapabilities::new().boolean(
                                                    BooleanConfigOptionCapabilities::new(),
                                                ),
                                            ),
                                    )
                                    // Plans by ID: a subagent's checklist then arrives as a plan
                                    // of its own instead of replacing the session's checklist.
                                    .plan(PlanCapabilities::new())
                                    // Each subagent as a child session: its state, its own tool
                                    // calls and a cancel of its own. See `crate::subagents`.
                                    .subagents(SubagentCapabilities::new()),
                            ),
                    )
                    .block_task()
                    .await;
                let init_response = match init_result {
                    Ok(resp) => resp,
                    // Dropping `ready_tx` reports the exit. A write that hits the dead agent's
                    // stdin drops this whole future instead, so both ends arrive the same way.
                    Err(e)
                        if acp::is_incoming_transport_closed(&e)
                            || acp::is_connection_terminated(&e) =>
                    {
                        return Err(e);
                    }
                    Err(e) => {
                        let _ = ready_tx.send(Err(format!("ACP initialize failed: {}", e)));
                        return Ok(());
                    }
                };
                // An agent that cannot speak the version we asked for answers with the latest it
                // supports. Continuing would send it v1 requests and fail later with unrelated
                // parse errors, so stop here and say why.
                if init_response.protocol_version != ProtocolVersion::V1 {
                    let _ = ready_tx.send(Err(format!(
                        "This agent speaks ACP protocol version {}, but Maestro only supports \
                         versions 1 and 2. Update Maestro, or use another version of the agent.",
                        init_response.protocol_version,
                    )));
                    return Ok(());
                }
                let auth_methods: Vec<AuthMethodInfo> = init_response.auth_methods
                    .iter()
                    .filter_map(|m| match m {
                        AuthMethod::Agent(a) => Some(AuthMethodInfo {
                            id: a.id.0.to_string(),
                            name: a.name.clone(),
                            description: a.description.clone(),
                            method_type: "agent".to_string(),
                            args: Vec::new(),
                            env: Vec::new(),
                            terminal_cmd: None,
                        }),
                        AuthMethod::Terminal(t) => {
                            let terminal_cmd = t.meta.as_ref()
                                .and_then(|meta| meta.get("terminal-auth"))
                                .and_then(|ta| ta.get("command"))
                                .and_then(|v| v.as_str())
                                .map(String::from);
                            Some(AuthMethodInfo {
                                id: t.id.0.to_string(),
                                name: t.name.clone(),
                                description: t.description.clone(),
                                method_type: "terminal".to_string(),
                                args: t.args.clone(),
                                env: t.env.clone().into_iter().collect(),
                                terminal_cmd,
                            })
                        },
                        _ => None,
                    })
                    .collect();
                let supports_auth_logout = init_response.agent_capabilities.auth.logout.is_some();
                let supports_auth_status = init_response.agent_capabilities.auth.status.is_some();
                let caps = AgentCapabilities {
                    prompt_capabilities: Some(extract_prompt_capabilities(&init_response)),
                    supports_session_list: init_response.agent_capabilities.session_capabilities.list.is_some(),
                    supports_session_load: init_response.agent_capabilities.load_session,
                    supports_session_close: init_response.agent_capabilities.session_capabilities.close.is_some(),
                    supports_session_delete: init_response.agent_capabilities.session_capabilities.delete.is_some(),
                    auth_methods,
                    supports_auth_logout,
                    supports_auth_status,
                    mcp_transports: McpTransportSupport {
                        http: init_response.agent_capabilities.mcp_capabilities.http,
                        sse: init_response.agent_capabilities.mcp_capabilities.sse,
                    },
                    supports_additional_directories: init_response
                        .agent_capabilities
                        .session_capabilities
                        .additional_directories
                        .is_some(),
                    supports_system_prompt: init_response
                        .agent_capabilities
                        .session_capabilities
                        .system_prompt
                        .is_some(),
                    supports_options: init_response
                        .agent_capabilities
                        .session_capabilities
                        .options
                        .is_some(),
                };
                let takes_titles = init_response
                    .agent_capabilities
                    .session_capabilities
                    .title
                    .is_some();
                router_task
                    .takes_titles
                    .store(takes_titles, std::sync::atomic::Ordering::Relaxed);
                crate::send_diag("info", format!(
                    "[agent] initialize ok session_list={} session_load={} session_close={} session_delete={} auth_methods={} auth_logout={} auth_status={} mcp_http={} mcp_sse={} system_prompt={} options={} title={}",
                    caps.supports_session_list, caps.supports_session_load, caps.supports_session_close, caps.supports_session_delete,
                    caps.auth_methods.len(), caps.supports_auth_logout, caps.supports_auth_status,
                    caps.mcp_transports.http, caps.mcp_transports.sse, caps.supports_system_prompt,
                    caps.supports_options, takes_titles
                ));
                // Before the handle goes out, so the `PreInitializeOk` it answers already says
                // whether the user has to sign in.
                if caps.supports_auth_status {
                    let raw = cx.clone().into_raw();
                    crate::auth::refresh_status(&raw, &auth_status_task, &stdout_task).await;
                }
                // Send the live connection handle out — caller uses it to create sessions.
                let _ = ready_tx.send(Ok((caps, cx)));
                // Hold the connection open until shutdown is requested or the child exits.
                let _ = shutdown_rx.await;
                Ok(())
            })
            .await;
        let exit_status = child.try_wait().ok().flatten();
        let exit_msg = exit_status
            .map(|s| format!(" exit={s}"))
            .unwrap_or_default();
        if let Err(ref e) = result {
            if acp::is_incoming_transport_closed(e) {
                crate::send_diag(
                    "info",
                    format!("[agent] ACP connection closed (EOF){exit_msg}"),
                );
            } else {
                crate::send_diag(
                    "error",
                    format!("[agent] ACP connection closed with error{exit_msg}: {e}"),
                );
            }
        } else {
            crate::send_diag("info", format!("[agent] ACP connection closed{exit_msg}"));
        }
        drop(child);
    });

    match ready_rx.await {
        Ok(Ok((capabilities, connection))) => Some(AgentConnection::new(
            AgentLink::V1(connection),
            router,
            capabilities,
            auth_status,
            shutdown_tx,
            connection_task,
        )),
        Ok(Err(e)) => {
            let _ = send_response(
                &stdout,
                &ServerResponse::Error(ErrorResponse {
                    message: e,
                    session_id: None,
                }),
            )
            .await;
            None
        }
        Err(_) => {
            let _ = send_response(
                &stdout,
                &ServerResponse::Error(ErrorResponse {
                    message: startup_exit_message(stderr).await,
                    session_id: None,
                }),
            )
            .await;
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{pre_initialize_agent, push_stderr_line, system_prompt_for, NewSessionRequest};
    use crate::client_sink::ClientSink;
    use std::collections::{HashMap, VecDeque};

    #[tokio::test]
    async fn an_agent_that_dies_on_startup_reports_what_it_printed() {
        let (ours, mut theirs) = tokio::io::duplex(64 * 1024);
        let sink = ClientSink::detached();
        sink.lock().await.attach(Box::new(ours)).await;
        let (shell, flag) = if cfg!(windows) {
            ("cmd", "/c")
        } else {
            ("sh", "-c")
        };
        let args = [
            flag.to_string(),
            "echo npm error code EOVERRIDE>&2".to_string(),
        ];
        let dir = tempfile::tempdir().unwrap();
        let cwd = dir.path().to_string_lossy();
        let everyone = ClientSink::everyone(&sink).await;
        let connection =
            pre_initialize_agent("test", shell, &args, &HashMap::new(), &cwd, everyone).await;
        assert!(connection.is_none());

        let mut buf = vec![0u8; 64 * 1024];
        let read = tokio::io::AsyncReadExt::read(&mut theirs, &mut buf);
        let n = tokio::time::timeout(std::time::Duration::from_secs(5), read)
            .await
            .expect("an error is sent")
            .unwrap();
        let sent = String::from_utf8_lossy(&buf[..n]);
        assert!(
            sent.contains("the agent exited during startup:\\nnpm error code EOVERRIDE"),
            "{sent}"
        );
    }

    #[test]
    fn a_stack_trace_does_not_push_the_error_out_of_the_tail() {
        let mut tail = VecDeque::new();
        push_stderr_line(&mut tail, "Error: Cannot find module 'x'");
        for _ in 0..20 {
            push_stderr_line(&mut tail, "    at Module._load (node:internal:1:1)");
        }
        push_stderr_line(&mut tail, "");
        push_stderr_line(&mut tail, "Node.js v22.22.2");
        assert_eq!(tail, ["Error: Cannot find module 'x'", "Node.js v22.22.2"]);
    }

    #[test]
    fn system_prompt_is_appended_text_and_only_where_advertised() {
        assert_eq!(system_prompt_for(Some("Be strict."), false), None);
        assert_eq!(system_prompt_for(None, true), None);
        let request = NewSessionRequest::new(std::path::PathBuf::from("/p"))
            .system_prompt(system_prompt_for(Some("Be strict."), true));
        assert_eq!(
            serde_json::to_value(request).unwrap()["systemPrompt"],
            serde_json::json!({ "mode": "append", "content": [{ "type": "text", "text": "Be strict." }] })
        );
    }
}
