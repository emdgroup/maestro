use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Weak};
use tokio::sync::{mpsc, oneshot, Mutex, Notify, RwLock};

use agent_client_protocol as acp;
use maestro_protocol::{
    AuthMethodInfo, ElicitationRequest, PermissionRequest, PromptCapabilitiesInfo,
};

/// Every session's `turn_active` flag, so a `STATUS` asked from outside the server loop can tell
/// whether any turn is in flight without reaching into the session map the loop owns.
///
/// Held weakly: a flag whose session is gone drops out on its own.
static TURN_FLAGS: std::sync::Mutex<Vec<Weak<AtomicBool>>> = std::sync::Mutex::new(Vec::new());

/// A fresh `turn_active` flag, registered for [`any_turn_active`].
pub(crate) fn new_turn_flag() -> Arc<AtomicBool> {
    let flag = Arc::new(AtomicBool::new(false));
    if let Ok(mut flags) = TURN_FLAGS.lock() {
        flags.retain(|weak| weak.strong_count() > 0);
        flags.push(Arc::downgrade(&flag));
    }
    flag
}

/// Whether any live session is mid-turn.
pub(crate) fn any_turn_active() -> bool {
    TURN_FLAGS.lock().is_ok_and(|flags| {
        flags
            .iter()
            .filter_map(Weak::upgrade)
            .any(|flag| flag.load(Ordering::SeqCst))
    })
}

pub enum SessionCommand {
    Prompt(String),
    PromptStructured(Vec<serde_json::Value>),
    SetModel(String),
    SetMode(String),
    SetConfigOption {
        config_id: String,
        value: String,
        /// A boolean option's value, sent typed rather than as a value id.
        boolean: Option<bool>,
    },
    /// `session/set_title`, for an agent that takes one.
    SetTitle(String),
    CancelTurn,
    /// Stops one subagent, command, tool call or waiting prompt, and leaves the rest running.
    CancelOne(maestro_protocol::InterruptTarget),
    CloseSession,
}

/// The ACP config-option categories that mean "how hard should the model think about this".
///
/// Mirrors `findEffortOption` in the frontend, and for the same reason: effort is addressed by the
/// agent's own option id, which is only known once a session has been opened.
const EFFORT_CATEGORIES: [&str; 2] = ["effort", "thought_level"];

/// The id of the agent's effort config option, if it offers one.
pub(crate) fn effort_option_id(config_options: Option<&Vec<serde_json::Value>>) -> Option<String> {
    config_options?
        .iter()
        .find(|option| {
            option
                .get("category")
                .and_then(|category| category.as_str())
                .is_some_and(|category| EFFORT_CATEGORIES.contains(&category))
        })
        .and_then(|option| option.get("id"))
        .and_then(|id| id.as_str())
        .map(str::to_string)
}

/// A session's model, effort and permission mode as commands, for a task stage or an automation
/// run alike, sent ahead of a prompt. Each is a request the agent answers in order, and the prompt
/// behind them cannot overtake them on one command channel, so none is waited on. The model goes
/// first, so the effort and the mode are set on the model the session ends up on. Effort is
/// dropped when the agent has no option for it. `applied` names the options the session already
/// opened with, see [`initial_settings`].
pub(crate) fn settings_commands(
    model: Option<String>,
    effort: Option<String>,
    permission_mode: Option<String>,
    config_options: Option<&Vec<serde_json::Value>>,
    applied: &[String],
) -> Vec<SessionCommand> {
    let unset = |id: &str| !applied.iter().any(|done| done == id);
    let model = model.filter(|_| unset(MODEL_OPTION));
    let permission_mode = permission_mode.filter(|_| unset(MODE_OPTION));
    let effort = effort
        .zip(effort_option_id(config_options))
        .map(|(value, config_id)| SessionCommand::SetConfigOption {
            config_id,
            value,
            boolean: None,
        });
    [
        model.map(SessionCommand::SetModel),
        effort,
        permission_mode.map(SessionCommand::SetMode),
    ]
    .into_iter()
    .flatten()
    .collect()
}

pub(crate) const MODEL_OPTION: &str = "model";
pub(crate) const MODE_OPTION: &str = "mode";

/// The settings a session can be opened with, as `(option id, value)` in the order they apply.
/// Effort is not among them: its option id is only known once the session is open.
pub(crate) fn initial_settings(
    model: Option<String>,
    permission_mode: Option<String>,
) -> Vec<(&'static str, String)> {
    [
        model.map(|value| (MODEL_OPTION, value)),
        permission_mode.map(|value| (MODE_OPTION, value)),
    ]
    .into_iter()
    .flatten()
    .collect()
}

/// Which of `initial` the session really opened with. An agent ignores a value it does not take
/// without saying so. Stops at the first one missing, since setting that one afterwards may undo
/// those behind it.
pub(crate) fn applied_settings(
    initial: &[(&'static str, String)],
    config_options: Option<&Vec<serde_json::Value>>,
) -> Vec<String> {
    let holds = |id: &str, value: &str| {
        config_options.is_some_and(|options| {
            options.iter().any(|option| {
                option.get("id").and_then(|v| v.as_str()) == Some(id)
                    && option.get("currentValue").and_then(|v| v.as_str()) == Some(value)
            })
        })
    };
    initial
        .iter()
        .take_while(|(id, value)| holds(id, value))
        .map(|(id, _)| id.to_string())
        .collect()
}

pub struct TerminalHandle {
    pub output_buf: Arc<Mutex<crate::file_ops::OutputBuffer>>,
    pub truncated: Arc<AtomicBool>,
    pub exit_status: Arc<Mutex<Option<TerminalExitInfo>>>,
    pub exit_notify: Arc<Notify>,
    pub kill_tx: Mutex<Option<oneshot::Sender<()>>>,
}

pub struct TerminalExitInfo {
    pub exit_code: Option<u32>,
    pub signal: Option<String>,
}

/// Requests sent to a client and not yet answered, each kept with the message that carried it.
///
/// The message is kept because the client it went to may be gone: the agent stays blocked on the
/// answer, so whoever attaches next has to be shown the prompt again, and re-sending what was sent
/// is the only way to do that without inventing a second way of describing the same request.
pub type PendingPermissions =
    Arc<Mutex<HashMap<String, (PermissionRequest, oneshot::Sender<Option<String>>)>>>;
pub type PendingElicitations =
    Arc<Mutex<HashMap<String, (ElicitationRequest, oneshot::Sender<serde_json::Value>)>>>;

/// Per-session state accessed from shared connection handlers via the router.
pub struct SharedSessionState {
    pub pending_permissions: PendingPermissions,
    pub pending_elicitations: PendingElicitations,
    /// The task this session works, `(canonical project path, task id, role)`, when it is known
    /// before the session's row is. See `session::task_gate`.
    pub task: std::sync::OnceLock<(String, i32, maestro_protocol::AgentRole)>,
}

/// Routes ACP session IDs → maestro session IDs → per-session state.
/// Used by shared connection handlers to dispatch to the right session.
#[derive(Default)]
pub struct SessionRouter {
    /// acp_session_id → maestro_session_id
    routes: RwLock<HashMap<String, String>>,
    /// maestro_session_id → per-session state
    state: RwLock<HashMap<String, Arc<SharedSessionState>>>,
    /// A subagent's ACP session id → the maestro session it reports to. Kept apart from `routes`
    /// so its traffic can be told from the parent's: a subagent's model, mode and usage describe
    /// it alone. Nested subagents map to the same maestro session as their parent.
    children: RwLock<HashMap<String, String>>,
    /// Whether the agent takes `session/set_title`. Here because the notification handlers need it
    /// and are built before `initialize` says so.
    pub takes_titles: AtomicBool,
}

impl SessionRouter {
    pub async fn register(
        &self,
        acp_session_id: String,
        maestro_session_id: String,
        session_state: Arc<SharedSessionState>,
    ) {
        self.routes
            .write()
            .await
            .insert(acp_session_id, maestro_session_id.clone());
        self.state
            .write()
            .await
            .insert(maestro_session_id, session_state);
    }

    pub async fn get_maestro_id(&self, acp_session_id: &str) -> Option<String> {
        if let Some(id) = self.routes.read().await.get(acp_session_id) {
            return Some(id.clone());
        }
        self.children.read().await.get(acp_session_id).cloned()
    }

    /// Routes a subagent's session to the maestro session its parent reports to. The parent is
    /// itself a session or an already known subagent.
    pub async fn register_child(&self, parent_acp_session_id: &str, child_acp_session_id: &str) {
        if let Some(maestro_id) = self.get_maestro_id(parent_acp_session_id).await {
            self.children
                .write()
                .await
                .insert(child_acp_session_id.to_string(), maestro_id);
        }
    }

    /// Whether this ACP session is a subagent rather than a session of its own.
    pub async fn is_child(&self, acp_session_id: &str) -> bool {
        self.children.read().await.contains_key(acp_session_id)
    }

    pub async fn unregister(&self, acp_session_id: &str) {
        if let Some(maestro_id) = self.routes.write().await.remove(acp_session_id) {
            self.state.write().await.remove(&maestro_id);
            self.children
                .write()
                .await
                .retain(|_, parent| *parent != maestro_id);
        }
    }

    /// Returns `(maestro_session_id, state)` for a given ACP session ID.
    pub async fn get_session(
        &self,
        acp_session_id: &str,
    ) -> Option<(String, Arc<SharedSessionState>)> {
        let maestro_id = self.get_maestro_id(acp_session_id).await?;
        let state = self.state.read().await.get(&maestro_id)?.clone();
        Some((maestro_id, state))
    }

    /// True if no sessions are registered in this router.
    pub async fn is_empty(&self) -> bool {
        self.state.read().await.is_empty()
    }
}

#[derive(Clone)]
pub struct AgentCapabilities {
    pub prompt_capabilities: Option<PromptCapabilitiesInfo>,
    pub supports_session_list: bool,
    pub supports_session_load: bool,
    pub supports_session_close: bool,
    pub supports_session_delete: bool,
    pub auth_methods: Vec<AuthMethodInfo>,
    pub supports_auth_logout: bool,
    /// Whether the agent answers `auth/status` and sends `auth/status_update`.
    pub supports_auth_status: bool,
    /// Which MCP transports this agent can connect to, for gating `.mcp.json` entries.
    pub mcp_transports: crate::mcp_config::McpTransportSupport,
    pub supports_additional_directories: bool,
    /// Whether `session/new` and `session/load` may carry a `systemPrompt` (unstable in ACP).
    pub supports_system_prompt: bool,
    /// Whether the agent answers `session/options` and takes `configOptions` on `session/new` and
    /// `session/load`: one capability covers all three.
    pub supports_options: bool,
}

/// A live connection, with what the ACP version its agent speaks needs of it.
#[derive(Clone)]
pub enum AgentLink {
    V1(acp::v1::ConnectionTo<acp::Agent>),
    V2(crate::session::v2::Link),
}

impl AgentLink {
    /// The connection, for requests that are the same in both versions.
    pub fn raw(&self) -> acp::ConnectionTo<acp::Agent> {
        match self {
            Self::V1(cx) => cx.clone().into_raw(),
            Self::V2(link) => link.cx.clone().into_raw(),
        }
    }
}

/// Cloneable subset of `AgentConnection` used by spawned tasks that need to call ACP methods
/// without holding the agent_connections lock for the duration of the async operation.
pub struct AgentConnectionHandle {
    pub connection: AgentLink,
    pub router: Arc<SessionRouter>,
    pub capabilities: AgentCapabilities,
    pub auth_status: Arc<crate::auth::AuthStatusCell>,
}

impl From<&AgentConnection> for AgentConnectionHandle {
    fn from(conn: &AgentConnection) -> Self {
        Self {
            connection: conn.connection.clone(),
            router: Arc::clone(&conn.router),
            capabilities: conn.capabilities.clone(),
            auth_status: Arc::clone(&conn.auth_status),
        }
    }
}

/// A long-lived agent process shared across multiple sessions.
pub struct AgentConnection {
    pub connection: AgentLink,
    pub router: Arc<SessionRouter>,
    pub capabilities: AgentCapabilities,
    pub auth_status: Arc<crate::auth::AuthStatusCell>,
    /// Dropping this signals the background task to exit and kill the child process.
    _shutdown_tx: oneshot::Sender<()>,
    /// JoinHandle for the background ACP transport task. `is_finished()` = agent process died.
    pub connection_task: tokio::task::JoinHandle<()>,
}

impl AgentConnection {
    pub fn new(
        connection: AgentLink,
        router: Arc<SessionRouter>,
        capabilities: AgentCapabilities,
        auth_status: Arc<crate::auth::AuthStatusCell>,
        shutdown_tx: oneshot::Sender<()>,
        connection_task: tokio::task::JoinHandle<()>,
    ) -> Self {
        Self {
            connection,
            router,
            capabilities,
            auth_status,
            _shutdown_tx: shutdown_tx,
            connection_task,
        }
    }
}

/// Cleanup metadata for fast-path (shared connection server) sessions.
/// Used by the Cancel handler to gracefully close the session on the agent side.
pub struct SessionCleanup {
    pub acp_session_id: String,
    pub router: Arc<SessionRouter>,
}

/// The project a session belongs to, and what the project knows it by.
pub struct ProjectBinding {
    pub project_path: String,
    pub meta: maestro_protocol::SessionMeta,
    /// Whether the agent answers `session/load`, as it said when this session was made.
    pub can_reload: bool,
    /// When the host asked for the session, so a close that raced the load is not undone by it.
    pub requested_at: chrono::DateTime<chrono::Utc>,
}

pub struct ActiveSession {
    pub cmd_tx: mpsc::Sender<SessionCommand>,
    pub pending_permissions: PendingPermissions,
    pub pending_elicitations: PendingElicitations,
    pub task: tokio::task::JoinHandle<()>,
    /// Populated for fast-path sessions (shared connection server).
    /// `None` for cold-path sessions (process killed by kill_on_drop on cancel).
    pub cleanup: Option<SessionCleanup>,
    /// Agent that owns this session — used to find sessions when restarting a dead agent.
    pub agent_id: String,
    /// Working directory this session was started in.
    pub cwd: String,
    /// Extra workspace roots this session was started with, replayed when the agent restarts.
    pub additional_directories: Vec<String>,
    /// What the project store records about this session. `None` for one started with no project,
    /// which the store then never hears of.
    pub project: Option<ProjectBinding>,
    /// Whether a `session/prompt` is outstanding right now. Shared with the command loop.
    ///
    /// Reported by `ListProjectSessions` because it decides what an attaching client may do: a
    /// session between turns can be closed and reloaded to recover its transcript, one mid-turn
    /// cannot without throwing the turn away.
    pub turn_active: Arc<AtomicBool>,
    /// Whether the last sweep found this session idle with no client attached. Set by the sweep
    /// and cleared by any activity, so only a session idle across two of them is closed. See
    /// `main::reap_idle_sessions`.
    pub idle_marked: bool,
    /// A bot's preamble still to go ahead of the first prompt, for an agent that takes no system
    /// prompt. Taken by the first `Prompt`. See `crate::bot_memory`.
    pub preamble: Option<String>,
}

pub type SessionMap = HashMap<String, ActiveSession>;
pub type AgentConnectionMap = HashMap<String, AgentConnection>;
pub type SharedAgentConnections = Arc<tokio::sync::Mutex<AgentConnectionMap>>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn effort_is_addressed_by_the_agent_s_own_option_id() {
        let options = vec![
            serde_json::json!({"id": "verbosity", "category": "output"}),
            serde_json::json!({"id": "reasoningEffort", "category": "thought_level"}),
        ];
        assert_eq!(
            effort_option_id(Some(&options)).as_deref(),
            Some("reasoningEffort")
        );
        assert_eq!(effort_option_id(None), None);
        assert_eq!(effort_option_id(Some(&vec![])), None);
    }

    /// Automations used to send the mode before the effort while tasks sent it after; both send
    /// model, effort, mode now.
    #[test]
    fn settings_go_model_then_effort_then_mode() {
        let options = vec![serde_json::json!({"id": "effort", "category": "effort"})];
        let commands = settings_commands(
            Some("opus".to_string()),
            Some("high".to_string()),
            Some("plan".to_string()),
            Some(&options),
            &[],
        );
        assert!(matches!(
            commands.as_slice(),
            [
                SessionCommand::SetModel(model),
                SessionCommand::SetConfigOption {
                    config_id, value, ..
                },
                SessionCommand::SetMode(mode),
            ] if model == "opus" && config_id == "effort" && value == "high" && mode == "plan"
        ));
    }

    #[test]
    fn a_setting_the_session_did_not_open_with_is_sent_with_all_behind_it() {
        let initial = initial_settings(Some("opus".to_string()), Some("plan".to_string()));
        let options = |model: &str| {
            vec![
                serde_json::json!({"id": "mode", "currentValue": "plan"}),
                serde_json::json!({"id": "model", "currentValue": model}),
            ]
        };
        assert_eq!(
            applied_settings(&initial, Some(&options("opus"))),
            ["model", "mode"]
        );
        assert!(applied_settings(&initial, Some(&options("sonnet"))).is_empty());
        assert!(applied_settings(&initial, None).is_empty());

        let left = settings_commands(
            Some("opus".to_string()),
            None,
            Some("plan".to_string()),
            None,
            &["model".to_string()],
        );
        assert!(matches!(left.as_slice(), [SessionCommand::SetMode(mode)] if mode == "plan"));
    }

    #[test]
    fn effort_is_dropped_when_the_agent_offers_no_option_for_it() {
        let commands = settings_commands(None, Some("high".to_string()), None, None, &[]);
        assert!(commands.is_empty());
    }
}
