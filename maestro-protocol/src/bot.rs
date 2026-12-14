//! Bots: a named agent for one job in a project, with a soul, a memory and its own automations.
//! See `docs/bots-plan.md`.

use serde::{Deserialize, Serialize};

/// One bot, whole.
///
/// Its agent settings are defaults: they fill in a new automation of the bot and drive a session
/// started as the bot. Each automation keeps its own once saved.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct Bot {
    pub id: String,
    /// Canonicalized path of the project this belongs to, as the daemon resolved it.
    pub project_path: String,
    /// Names its home, `.maestro/bots/<slug>/`. Made by the server when the bot is first saved
    /// and never changed after, so a rename leaves the folder where it is. Ignored on save.
    #[serde(default)]
    pub slug: String,
    pub name: String,
    /// One line saying what the bot is for. Seeds `SOUL.md`, and is what lists show.
    pub purpose: String,
    /// The avatar: which mascot, and which colour behind it.
    pub mascot: String,
    pub color: String,
    pub agent_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub permission_mode: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub effort: Option<String>,
    /// RFC 3339, set by the server. Ignored on save.
    #[serde(default)]
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize, PartialEq)]
pub struct ListBotsRequest {
    pub project_path: String,
}

#[derive(Debug, Serialize, Deserialize, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct ListBotsResponse {
    pub bots: Vec<Bot>,
}

#[derive(Debug, Serialize, Deserialize, PartialEq)]
pub struct SaveBotRequest {
    pub project_path: String,
    pub bot: Bot,
}

#[derive(Debug, Serialize, Deserialize, PartialEq)]
pub struct DeleteBotRequest {
    pub bot_id: String,
    /// Delete the bot's automations too, rather than keep them as plain automations.
    pub delete_automations: bool,
}

/// Where a suggestion stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "snake_case")]
pub enum SuggestionState {
    Open,
    /// The user pressed Start, and `task_id` is the task it became.
    Started,
    /// The user dismissed it, so it is never suggested again.
    Dismissed,
    /// A later look-around of the bot did not repeat it.
    Retired,
}

/// Something a bot's look-around suggests the user do next.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct Suggestion {
    pub id: i32,
    pub bot_id: String,
    pub project_path: String,
    /// The look-around run that made it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub run_id: Option<String>,
    pub title: String,
    pub why: String,
    /// The prompt the user would send, written as them. A started suggestion's task gets it as
    /// its description.
    pub ask: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub link: Option<String>,
    pub created_at: String,
    pub state: SuggestionState,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub settled_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub task_id: Option<i32>,
}

#[derive(Debug, Serialize, Deserialize, PartialEq)]
pub struct ListSuggestionsRequest {
    pub project_path: String,
}

#[derive(Debug, Serialize, Deserialize, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct SuggestionList {
    /// The open ones, newest first.
    pub suggestions: Vec<Suggestion>,
}

/// Start or dismiss one open suggestion.
#[derive(Debug, Serialize, Deserialize, PartialEq)]
pub struct SettleSuggestionRequest {
    pub project_path: String,
    pub suggestion_id: i32,
}

/// Every bot on this machine at a glance, for the Bots dashboard. Phase 3b of `docs/bots-plan.md`.
#[derive(Debug, Serialize, Deserialize, PartialEq)]
pub struct BotsSummaryRequest {
    /// The client's own projects on this connection. A project path in the answer is given as the
    /// client sent it when it canonicalizes to one of these, so the client can match it.
    pub project_paths: Vec<String>,
}

#[derive(Debug, Default, Serialize, Deserialize, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct BotsSummary {
    /// By name.
    pub bots: Vec<BotGlance>,
    /// The bots' questions nobody has answered or dismissed, newest first.
    pub asks: Vec<crate::Ask>,
    /// Open, newest first.
    pub suggestions: Vec<Suggestion>,
    /// Tasks a bot started that are not done, cancelled or archived.
    pub tasks: Vec<BotTask>,
    /// What the bots did today, by this machine's clock, newest first.
    pub today: Vec<BotEvent>,
    /// The run each open ask was asked in, `Nightly #3`, by run id.
    #[serde(default)]
    pub runs: std::collections::BTreeMap<String, String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct BotGlance {
    pub bot: Bot,
    /// When the run going now started.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub running_since: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_run_at: Option<String>,
    /// The next scheduled run of any of its automations, its look-around included.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next_run_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next_look_around_at: Option<String>,
    /// It has automations and every one is switched off.
    #[serde(default)]
    pub paused: bool,
    /// What its sessions cost each of the last 7 days, today last.
    pub cost: Vec<f64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct BotTask {
    pub project_path: String,
    pub id: i32,
    pub title: String,
    pub bot_id: String,
    pub status: crate::TaskStatus,
    /// Where it is in the pipeline, for the live chip: the stage, and whether it runs, waits or
    /// failed.
    #[serde(default)]
    pub phase: Option<crate::TaskPhase>,
    #[serde(default)]
    pub phase_status: Option<crate::PhaseStatus>,
    #[serde(default)]
    pub ball: Option<crate::TaskBall>,
    #[serde(default)]
    pub pull_request_number: Option<i64>,
    #[serde(default)]
    pub pull_request_ci: Option<crate::PullRequestCi>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "snake_case")]
pub enum BotEventKind {
    /// `label` is the run, `Nightly #3`.
    RunStarted,
    /// `count` is what it suggested.
    LookedAround,
    /// `label` is the first question.
    Asked,
    /// `count` is the lines added to its memory today, `at` when the last was written.
    Remembered,
    /// `label` is the lines it took out and put in, `−3 +1`.
    TidiedMemory,
    /// A task it started finished, and it was woken. `label` is the note it was woken with.
    Woke,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct BotEvent {
    /// RFC 3339.
    pub at: String,
    pub bot_id: String,
    pub kind: BotEventKind,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub count: u32,
}

/// Names one bot: its last memory tidy-up, or undoing it.
#[derive(Debug, Serialize, Deserialize, PartialEq)]
pub struct MemoryTidyRequest {
    pub bot_id: String,
}

/// One file a tidy-up changed. `None` is a file that did not exist on that side.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct TidiedFile {
    /// `MEMORY.md` or `memory/<topic>.md`, in the bot's home.
    pub path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub before: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub after: Option<String>,
}

/// What a memory tidy-up did, kept in the bot's `.history/` for Undo.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct MemoryTidy {
    pub run_id: String,
    /// RFC 3339.
    pub at: String,
    /// What the bot says it did, in a sentence.
    pub note: String,
    pub files: Vec<TidiedFile>,
    #[serde(default)]
    pub undone: bool,
}

#[derive(Debug, Serialize, Deserialize, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct LastMemoryTidy {
    /// `None` before its first tidy-up that changed anything.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tidy: Option<MemoryTidy>,
}
