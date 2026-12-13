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
