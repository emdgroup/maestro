//! Starting an agent with v2, and opening sessions on it.

use std::collections::HashMap;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Duration;

use acp::schema::ProtocolVersion;
use acp::v2::schema::{
    AvailableCommand, ClientAuthCapabilities, ClientCapabilities, ContentBlock,
    ElicitationCapabilities, ElicitationFormCapabilities, Implementation,
    InitialSessionConfigOption, InitializeRequest, NewSessionRequest, NewSessionResponse,
    ReplayFrom, ReplayFromStart, ResumeSessionRequest, SessionConfigOption,
    SessionConfigOptionValue, SessionOptionsRequest, SystemPrompt, TerminalAuthCapabilities,
};
use agent_client_protocol as acp;
use maestro_protocol::{
    AgentOptions, ErrorResponse, PromptCapabilitiesInfo, ServerResponse, SessionUpdate,
    AUTH_REQUIRED_ERROR, SESSION_GONE_ERROR, SESSION_LOAD_FAILED_ERROR,
};
use serde_json::json;
use tokio::sync::{mpsc, oneshot};
use tokio_util::compat::{TokioAsyncReadCompatExt, TokioAsyncWriteCompatExt};

use super::handlers::{configure, mark, Handlers};
use super::{commands, convert, lock, Link, Session, Sessions};
use crate::send_response;
use crate::session::command_loop::{
    models_from_config_options, modes_from_config_options, serialize_config_options,
};
use crate::session::connection::{
    additional_directories_for, announce_applied, mcp_servers_for, LoadedSession, SpawnResult,
};
use crate::session::handlers::ConnectionHandlers;
use crate::sessions::{
    ActiveSession, AgentCapabilities, AgentConnection, AgentConnectionHandle, AgentLink,
    SessionCleanup, SessionRouter, SharedSessionState,
};

/// How an attempt to start an agent with v2 came out.
pub(crate) enum Start {
    Ready(Box<AgentConnection>),
    /// It runs, and answered that v1 is the newest it speaks.
    Older,
    /// It did not get as far as an answer. Says nothing about what it speaks.
    Failed(String),
}

/// Room for `npx` to download the agent. An agent that leaves a request it does not understand
/// unanswered would otherwise never start, though it speaks v1.
const INITIALIZE_TIMEOUT: Duration = Duration::from_secs(120);
/// How long an agent that is not kept gets to leave by itself once its input closes. Killing reaches
/// the direct child only, which for `npx` is not the agent.
const EXIT_TIMEOUT: Duration = Duration::from_secs(10);

/// Start an agent and initialize it with v2. The counterpart of `pre_initialize_agent`, which
/// calls this first and starts the agent again with v1 when it does not come back `Ready`.
pub(crate) async fn start(
    agent_id: &str,
    cmd: &str,
    args: &[String],
    env: &HashMap<String, String>,
    cwd: &str,
    stdout: &crate::ClientOut,
) -> Start {
    let mut child = match crate::agent::spawn_agent_subprocess(cmd, args, cwd, env).await {
        Ok(child) => child,
        Err(e) => return Start::Failed(e),
    };
    let child_stdin = child.stdin.take().expect("child stdin must be piped");
    let child_stdout = child.stdout.take().expect("child stdout must be piped");
    if let Some(stderr) = child.stderr.take() {
        tokio::spawn(async move {
            use tokio::io::{AsyncBufReadExt, BufReader};
            let mut lines = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                crate::send_diag("warn", format!("[agent stderr] {line}"));
            }
        });
    }
    let transport = acp::ByteStreams::new(child_stdin.compat_write(), child_stdout.compat());
    connect(agent_id, transport, stdout, async move {
        if let Ok(Ok(status)) = tokio::time::timeout(EXIT_TIMEOUT, child.wait()).await {
            crate::send_diag("info", format!("[agent] exited: {status}"));
        }
    })
    .await
}

/// Initialize the agent at the other end of `transport`. `closed` runs once it is let go.
pub(super) async fn connect(
    agent_id: &str,
    transport: impl acp::ConnectTo<acp::Client> + 'static,
    stdout: &crate::ClientOut,
    closed: impl std::future::Future<Output = ()> + Send + 'static,
) -> Start {
    let (shared, router) = ConnectionHandlers::new(Arc::clone(stdout), agent_id);
    let auth_status = Arc::clone(&shared.auth_status);
    let sessions = Sessions::default();
    let handlers = Handlers {
        shared,
        sessions: Arc::clone(&sessions),
    };

    type Ready = (AgentCapabilities, Link);
    let (ready_tx, ready_rx) = oneshot::channel::<Result<Ready, Option<String>>>();
    let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
    let status_cell = Arc::clone(&auth_status);
    let status_out = Arc::clone(stdout);
    let titles = Arc::clone(&router);
    let connection_task = tokio::spawn(async move {
        let result = configure!(handlers)
            .connect_with(
                transport,
                async move |cx: acp::v2::ConnectionTo<acp::Agent>| {
                    let asked = tokio::time::timeout(
                        INITIALIZE_TIMEOUT,
                        cx.send_initialize(initialize_request()).block_task(),
                    )
                    .await;
                    let answer = match asked {
                        Ok(Ok(acp::v2::InitializeOutcome::Initialized(answer))) => Ok(answer),
                        // `None` is an agent that runs and does not speak v2, whichever way it says so.
                        Ok(Ok(_)) => Err(None),
                        Ok(Err(e))
                            if acp::is_incoming_transport_closed(&e)
                                || acp::is_connection_terminated(&e) =>
                        {
                            Err(Some(format!("the agent exited during startup: {e}")))
                        }
                        Ok(Err(e)) => {
                            crate::send_diag("info", format!("[agent] refused ACP v2: {e}"));
                            Err(None)
                        }
                        Err(_) => {
                            crate::send_diag(
                                "warn",
                                "[agent] did not answer the ACP v2 initialize",
                            );
                            Err(None)
                        }
                    };
                    let ready = answer.and_then(|init| {
                        let capabilities = convert::capabilities(&init)
                            .ok_or_else(|| Some("the agent has no sessions".to_string()))?;
                        let session = init.capabilities.session.as_ref();
                        titles.takes_titles.store(
                            session.is_some_and(|s| s.title.is_some()),
                            Ordering::Relaxed,
                        );
                        let mcp = session.and_then(|s| s.mcp.as_ref());
                        Ok((capabilities, mcp.is_some_and(|mcp| mcp.stdio.is_some())))
                    });
                    let (capabilities, mcp_stdio) = match ready {
                        Ok(ready) => ready,
                        Err(reason) => {
                            let _ = ready_tx.send(Err(reason));
                            return Ok(());
                        }
                    };
                    crate::send_diag(
                        "info",
                        format!(
                            "[agent] initialize ok acp=2 session_delete={} auth_methods={} \
                         auth_status={} mcp_http={} mcp_stdio={mcp_stdio} system_prompt={} \
                         options={}",
                            capabilities.supports_session_delete,
                            capabilities.auth_methods.len(),
                            capabilities.supports_auth_status,
                            capabilities.mcp_transports.http,
                            capabilities.supports_system_prompt,
                            capabilities.supports_options,
                        ),
                    );
                    if capabilities.supports_auth_status {
                        let raw = cx.clone().into_raw();
                        crate::auth::refresh_status(&raw, &status_cell, &status_out).await;
                    }
                    let link = Link {
                        cx,
                        sessions,
                        mcp_stdio,
                    };
                    let _ = ready_tx.send(Ok((capabilities, link)));
                    let _ = shutdown_rx.await;
                    Ok(())
                },
            )
            .await;
        match result {
            Err(e) if !acp::is_incoming_transport_closed(&e) => crate::send_diag(
                "error",
                format!("[agent] ACP connection closed with error: {e}"),
            ),
            _ => crate::send_diag("info", "[agent] ACP connection closed"),
        }
        // Not awaited here: the end of this task is what says that the agent is gone.
        tokio::spawn(closed);
    });

    match ready_rx.await {
        Ok(Ok((capabilities, link))) => Start::Ready(Box::new(AgentConnection::new(
            AgentLink::V2(link),
            router,
            capabilities,
            auth_status,
            shutdown_tx,
            connection_task,
        ))),
        Ok(Err(None)) => Start::Older,
        Ok(Err(Some(reason))) => Start::Failed(reason),
        Err(_) => Start::Failed("the agent exited during startup".to_string()),
    }
}

/// Compactions, notices, plans by id, subagents, token counts and boolean options all have to be
/// asked for in v1. In v2 they come with the version.
fn initialize_request() -> InitializeRequest {
    InitializeRequest::new(
        ProtocolVersion::V2,
        Implementation::new("maestro-server", env!("CARGO_PKG_VERSION")),
    )
    .capabilities(
        ClientCapabilities::new()
            .auth(ClientAuthCapabilities::new().terminal(TerminalAuthCapabilities::new()))
            .elicitation(ElicitationCapabilities::new().form(ElicitationFormCapabilities::new())),
    )
}

/// What a new session in `cwd` could be set to, without opening one.
pub(crate) async fn agent_options(link: &Link, cwd: &str) -> Result<AgentOptions, String> {
    let answer = link
        .cx
        .send_request(SessionOptionsRequest::new(cwd))
        .block_task()
        .await
        .map_err(|e| format!("session/options failed: {e}"))?;
    let options = convert::config_options(&answer.config_options);
    Ok(AgentOptions {
        models: models_from_config_options(&options),
        modes: modes_from_config_options(&options),
        config_options: serialize_config_options(&options),
    })
}

/// What `session/new` and `session/resume` both carry.
struct Setup {
    directories: Vec<std::path::PathBuf>,
    mcp_servers: Vec<acp::v2::schema::McpServer>,
    system_prompt: Option<SystemPrompt>,
    options: Vec<InitialSessionConfigOption>,
}

/// Who opens a session and how, the same for a new one and one that comes back.
pub(in crate::session) struct Opening<'a> {
    pub maestro_session_id: String,
    pub agent_id: &'a str,
    pub cwd: &'a str,
    pub additional_directories: &'a [String],
    pub system_prompt: Option<&'a str>,
    pub bot_id: Option<&'a str>,
    pub initial: &'a [(&'static str, String)],
    pub stdout: crate::ClientOut,
}

impl Opening<'_> {
    async fn setup(&self, conn: &AgentConnectionHandle, link: &Link) -> Setup {
        let able = &conn.capabilities;
        let servers = mcp_servers_for(
            self.cwd,
            able.mcp_transports,
            &self.maestro_session_id,
            self.agent_id,
            self.bot_id,
        )
        .await;
        let (mcp_servers, skipped) = convert::mcp_servers(servers, link.mcp_stdio, self.cwd);
        for reason in skipped {
            crate::send_diag("warn", format!("[mcp] skipped {reason}"));
        }
        let extra = self.additional_directories;
        Setup {
            directories: additional_directories_for(extra, able.supports_additional_directories)
                .await,
            mcp_servers,
            system_prompt: self
                .system_prompt
                .filter(|_| able.supports_system_prompt)
                .map(|text| SystemPrompt::new(vec![ContentBlock::from(text)])),
            options: self
                .initial
                .iter()
                .filter(|_| able.supports_options)
                .map(|(id, value)| {
                    let value = SessionConfigOptionValue::id(value.clone());
                    InitialSessionConfigOption::new(*id, value)
                })
                .collect(),
        }
    }

    /// The session is open: say what it came with, and take commands for it.
    #[allow(clippy::too_many_arguments)]
    async fn opened(
        &self,
        conn: &AgentConnectionHandle,
        link: &Link,
        route: Route,
        acp_sid: String,
        loaded: bool,
        options: &[SessionConfigOption],
        commands: Vec<AvailableCommand>,
    ) -> SpawnResult {
        let sid = &self.maestro_session_id;
        let options = convert::config_options(options);
        let models = models_from_config_options(&options);
        let modes = modes_from_config_options(&options);
        let config_options = (!options.is_empty()).then(|| serialize_config_options(&options));
        crate::usage_store::note_session(
            sid,
            loaded,
            models.as_ref().map(|m| m.current_model_id.clone()),
        );
        // v1 agents send these in an update of its own, which is what the windows read.
        if !commands.is_empty() {
            let mut payload = json!({
                "sessionUpdate": "available_commands_update",
                "availableCommands": commands,
            });
            mark(&mut payload);
            let msg = ServerResponse::SessionUpdate(SessionUpdate {
                session_id: sid.clone(),
                payload,
            });
            let _ = send_response(&self.stdout, &msg).await;
        }
        let able = &conn.capabilities;
        let applied = announce_applied(
            &self.stdout,
            sid,
            self.initial,
            able.supports_options,
            config_options.as_ref(),
        )
        .await;
        let (cmd_tx, cmd_rx) = mpsc::channel(16);
        let turn_active = Arc::clone(&route.session.turn_active);
        let task = tokio::spawn(commands::run(
            cmd_rx,
            link.clone(),
            acp_sid.clone(),
            route.session,
            Arc::clone(&conn.router),
            Arc::clone(&self.stdout),
        ));
        SpawnResult {
            session: ActiveSession {
                cmd_tx,
                pending_permissions: Arc::clone(&route.shared.pending_permissions),
                pending_elicitations: Arc::clone(&route.shared.pending_elicitations),
                task,
                cleanup: Some(SessionCleanup {
                    acp_session_id: acp_sid.clone(),
                    router: Arc::clone(&conn.router),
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
            prompt_capabilities: able.prompt_capabilities.clone().unwrap_or(
                PromptCapabilitiesInfo {
                    embedded_context: false,
                    image: false,
                    audio: false,
                },
            ),
            supports_session_list: able.supports_session_list,
            supports_session_load: able.supports_session_load,
            supports_session_close: able.supports_session_close,
            supports_session_delete: able.supports_session_delete,
            acp_session_id: acp_sid,
            config_options,
            applied,
        }
    }
}

/// What the handlers find a session by.
#[derive(Clone)]
struct Route {
    session: Arc<Session>,
    shared: Arc<SharedSessionState>,
}

impl Route {
    fn new(maestro_sid: String, replaying: bool) -> Self {
        Self {
            session: Session::new(maestro_sid, replaying),
            shared: Arc::new(SharedSessionState {
                pending_permissions: Default::default(),
                pending_elicitations: Default::default(),
                task: Default::default(),
            }),
        }
    }

    async fn register(&self, router: &SessionRouter, sessions: &Sessions, acp_sid: String) {
        let maestro_sid = self.session.maestro_sid.clone();
        lock(sessions).insert(maestro_sid.clone(), Arc::clone(&self.session));
        router
            .register(acp_sid, maestro_sid, Arc::clone(&self.shared))
            .await;
    }
}

/// `session/new`. Fails as `create_session_on_connection` does.
pub(in crate::session) async fn create_session(
    conn: &AgentConnectionHandle,
    link: &Link,
    opening: Opening<'_>,
) -> Result<SpawnResult, String> {
    let stdout = &opening.stdout;
    let setup = opening.setup(conn, link).await;
    let route = Route::new(opening.maestro_session_id.clone(), false);
    let raw = conn.connection.raw();
    let answer = if conn.auth_status.signed_out(&raw, stdout).await {
        Err(AUTH_REQUIRED_ERROR.to_string())
    } else {
        let request = NewSessionRequest::new(opening.cwd)
            .additional_directories(setup.directories)
            .mcp_servers(setup.mcp_servers)
            .system_prompt(setup.system_prompt)
            .config_options(setup.options);
        open_new(&conn.router, link, request, &route).await
    };
    if answer.as_ref().is_err_and(|m| m == AUTH_REQUIRED_ERROR)
        && conn.capabilities.supports_auth_status
        && !crate::auth::waits_for_sign_in(opening.agent_id)
    {
        crate::auth::refresh_status(&raw, &conn.auth_status, stdout).await;
    }
    let response = match answer {
        Ok(response) => response,
        Err(message) => {
            let error = ServerResponse::Error(ErrorResponse {
                message: message.clone(),
                session_id: None,
            });
            let _ = send_response(stdout, &error).await;
            return Err(message);
        }
    };
    Ok(opening
        .opened(
            conn,
            link,
            route,
            response.session_id.to_string(),
            false,
            &response.config_options,
            response.available_commands,
        )
        .await)
}

/// Sends `session/new` and registers the session as its answer is read, so that none of the updates
/// right behind it finds no session to go to.
async fn open_new(
    router: &Arc<SessionRouter>,
    link: &Link,
    request: NewSessionRequest,
    route: &Route,
) -> Result<NewSessionResponse, String> {
    let (tx, rx) = oneshot::channel();
    let (route, sessions) = (route.clone(), Arc::clone(&link.sessions));
    let router = Arc::clone(router);
    link.cx
        .send_request(request)
        .on_receiving_result(async move |result| {
            if let Ok(response) = &result {
                let acp_sid = response.session_id.to_string();
                route.register(&router, &sessions, acp_sid).await;
            }
            let _ = tx.send(result);
            Ok(())
        })
        .map_err(|e| format!("ACP new_session failed: {e}"))?;
    match rx.await {
        Ok(Ok(response)) => Ok(response),
        Ok(Err(e)) if e.code == acp::ErrorCode::AUTH_REQUIRED => {
            Err(AUTH_REQUIRED_ERROR.to_string())
        }
        Ok(Err(e)) => Err(format!("ACP new_session failed: {e}")),
        Err(_) => Err("ACP new_session failed: the agent is gone".to_string()),
    }
}

/// `session/resume` with the whole history, which is v2's `session/load`. Answers and fails as
/// `load_session_on_connection` does.
pub(in crate::session) async fn load_session(
    conn: &AgentConnectionHandle,
    link: &Link,
    acp_sid: String,
    opening: Opening<'_>,
) -> Result<Option<LoadedSession>, ()> {
    let route = Route::new(opening.maestro_session_id.clone(), true);
    // Before the request, since the history comes ahead of its answer.
    route
        .register(&conn.router, &link.sessions, acp_sid.clone())
        .await;
    let setup = opening.setup(conn, link).await;
    let request = ResumeSessionRequest::new(acp_sid.clone(), opening.cwd)
        .replay_from(ReplayFrom::Start(ReplayFromStart::new()))
        .additional_directories(setup.directories)
        .mcp_servers(setup.mcp_servers)
        .system_prompt(setup.system_prompt)
        .config_options(setup.options);
    let response = match link.cx.send_request(request).block_task().await {
        Ok(response) => response,
        Err(e) => {
            conn.router.unregister(&acp_sid).await;
            lock(&link.sessions).remove(&opening.maestro_session_id);
            let gone = e.code == acp::ErrorCode::RESOURCE_NOT_FOUND;
            let error = ServerResponse::Error(ErrorResponse {
                message: format!(
                    "{}: {e}",
                    if gone {
                        SESSION_GONE_ERROR
                    } else {
                        SESSION_LOAD_FAILED_ERROR
                    }
                ),
                session_id: Some(opening.maestro_session_id.clone()),
            });
            let _ = send_response(&opening.stdout, &error).await;
            let answered = !link.cx.is_incoming_closed();
            return if answered { Ok(None) } else { Err(()) };
        }
    };
    lock(&route.session.state).replaying = false;
    let opened = opening
        .opened(
            conn,
            link,
            route,
            acp_sid,
            true,
            &response.config_options,
            response.available_commands,
        )
        .await;
    Ok(Some((
        opened.session,
        opened.models,
        opened.modes,
        opened.prompt_capabilities,
        opened.config_options,
        opened.applied,
    )))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A capability under a name the agent does not know is one it never sees.
    #[test]
    fn initialize_says_what_maestro_can_do() {
        let sent = serde_json::to_value(initialize_request()).unwrap();
        assert_eq!(sent["protocolVersion"], 2);
        assert_eq!(
            sent["capabilities"],
            json!({ "auth": { "terminal": {} }, "elicitation": { "form": {} } })
        );
    }
}
