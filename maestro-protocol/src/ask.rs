//! Questions an agent leaves for the user with `leave_question`, answered later from a card.
//! See phase 2 of `docs/bots-plan.md`.

use serde::{Deserialize, Serialize};

/// One choice of a question.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct AskOption {
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct AskQuestion {
    pub prompt: String,
    #[serde(default)]
    pub options: Vec<AskOption>,
    /// The label of the option the agent recommends.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recommended: Option<String>,
    /// Whether more than one option may be picked.
    #[serde(default)]
    pub multi: bool,
}

/// A question left by an agent, open until the user answers or dismisses it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct Ask {
    pub id: i32,
    pub project_path: String,
    /// The routing id of the session that asked. The answer goes to it while it is still open.
    pub session_id: String,
    /// The automation run it was asked in.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub run_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub task_id: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bot_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context: Option<String>,
    pub questions: Vec<AskQuestion>,
    pub created_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub answered_at: Option<String>,
    /// One answer per question, absent while open and when dismissed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub answers: Option<Vec<String>>,
    #[serde(default)]
    pub dismissed: bool,
}

#[derive(Debug, Serialize, Deserialize, PartialEq)]
pub struct ListAsksRequest {
    pub project_path: String,
    /// Only the asks nobody has answered or dismissed yet.
    #[serde(default)]
    pub open_only: bool,
}

#[derive(Debug, Serialize, Deserialize, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct AskList {
    pub asks: Vec<Ask>,
}

#[derive(Debug, Serialize, Deserialize, PartialEq)]
pub struct AnswerAskRequest {
    pub project_path: String,
    pub ask_id: i32,
    /// One answer per question, `None` to dismiss.
    #[serde(default)]
    pub answers: Option<Vec<String>>,
}
