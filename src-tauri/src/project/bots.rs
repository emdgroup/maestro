//! Bots: a named agent for one job in a project. See `docs/bots-plan.md`.
//!
//! **Nothing is stored on this side.** A bot lives in the resident server's `automations.db`, next
//! to the automations it owns, and its home is a folder in the project. Each command is one round
//! trip to that server.

use std::sync::Arc;
use tauri::State;

use crate::acp::connection_server::{query_via_server, reply};
use crate::core::AppState;
use crate::project::crud::target;
use maestro_protocol::{ServerRequest, ServerResponse};

pub use maestro_protocol::{Bot, ListBotsResponse};

#[tauri::command]
pub async fn list_bots(
    app_state: State<'_, Arc<AppState>>,
    project_id: i32,
) -> Result<Vec<Bot>, String> {
    let (connection_key, project_path) = target(&app_state, project_id).await?;
    query_via_server(
        connection_key,
        &app_state,
        ServerRequest::ListBots(maestro_protocol::ListBotsRequest { project_path }),
        reply!(ServerResponse::ListBotsOk(response) => response.bots),
    )
    .await
}

/// Create or replace one bot. The first save makes its home, `.maestro/bots/<slug>/`.
#[tauri::command]
pub async fn save_bot(
    app_state: State<'_, Arc<AppState>>,
    project_id: i32,
    bot: Bot,
) -> Result<Bot, String> {
    let (connection_key, project_path) = target(&app_state, project_id).await?;
    query_via_server(
        connection_key,
        &app_state,
        ServerRequest::SaveBot(maestro_protocol::SaveBotRequest { project_path, bot }),
        reply!(ServerResponse::SaveBotOk(bot) => bot),
    )
    .await
}

/// Delete a bot, its home and its automations.
#[tauri::command]
pub async fn delete_bot(
    app_state: State<'_, Arc<AppState>>,
    project_id: i32,
    bot_id: String,
) -> Result<(), String> {
    let (connection_key, _) = target(&app_state, project_id).await?;
    query_via_server(
        connection_key,
        &app_state,
        ServerRequest::DeleteBot(maestro_protocol::DeleteBotRequest { bot_id }),
        reply!(ServerResponse::DeleteBotOk => ()),
    )
    .await
}

/// The project's questions still open, left with `leave_question` by any session, a bot's or not.
#[tauri::command]
pub async fn list_asks(
    app_state: State<'_, Arc<AppState>>,
    project_id: i32,
) -> Result<Vec<maestro_protocol::Ask>, String> {
    let (connection_key, project_path) = target(&app_state, project_id).await?;
    query_via_server(
        connection_key,
        &app_state,
        ServerRequest::ListAsks(maestro_protocol::ListAsksRequest {
            project_path,
            open_only: true,
        }),
        reply!(ServerResponse::ListAsksOk(list) => list.asks),
    )
    .await
}

/// Answer one, an answer per question, or dismiss it with `None`. The daemon delivers it.
#[tauri::command]
pub async fn answer_ask(
    app_state: State<'_, Arc<AppState>>,
    project_id: i32,
    ask_id: i32,
    answers: Option<Vec<String>>,
) -> Result<maestro_protocol::Ask, String> {
    let (connection_key, project_path) = target(&app_state, project_id).await?;
    query_via_server(
        connection_key,
        &app_state,
        ServerRequest::AnswerAsk(maestro_protocol::AnswerAskRequest {
            project_path,
            ask_id,
            answers,
        }),
        reply!(ServerResponse::AnswerAskOk(ask) => ask),
    )
    .await
}

/// The project's open suggestions, made by its bots' look-arounds, newest first.
#[tauri::command]
pub async fn list_suggestions(
    app_state: State<'_, Arc<AppState>>,
    project_id: i32,
) -> Result<Vec<maestro_protocol::Suggestion>, String> {
    let (connection_key, project_path) = target(&app_state, project_id).await?;
    query_via_server(
        connection_key,
        &app_state,
        ServerRequest::ListSuggestions(maestro_protocol::ListSuggestionsRequest { project_path }),
        reply!(ServerResponse::ListSuggestionsOk(list) => list.suggestions),
    )
    .await
}

/// Give a bot work: one run of it. With a task, the bot's reply is written into the task's thread.
#[tauri::command]
pub async fn hand_off(
    app_state: State<'_, Arc<AppState>>,
    project_id: i32,
    bot_id: String,
    brief: String,
    task_id: Option<i32>,
    session_id: Option<String>,
    context: Option<String>,
) -> Result<maestro_protocol::Handoff, String> {
    let (connection_key, project_path) = target(&app_state, project_id).await?;
    query_via_server(
        connection_key,
        &app_state,
        ServerRequest::HandOff(maestro_protocol::HandOffRequest {
            project_path,
            bot_id,
            brief,
            task_id,
            session_id,
            context,
        }),
        reply!(ServerResponse::HandOffOk(handoff) => handoff),
    )
    .await
}

/// The project's hand-offs still working and those finished in the last week, newest first.
#[tauri::command]
pub async fn list_hand_offs(
    app_state: State<'_, Arc<AppState>>,
    project_id: i32,
) -> Result<Vec<maestro_protocol::Handoff>, String> {
    let (connection_key, project_path) = target(&app_state, project_id).await?;
    query_via_server(
        connection_key,
        &app_state,
        ServerRequest::ListHandOffs(maestro_protocol::ListHandOffsRequest { project_path }),
        reply!(ServerResponse::ListHandOffsOk(list) => list.handoffs),
    )
    .await
}

/// Cancel a hand-off still working, and stop its run.
#[tauri::command]
pub async fn cancel_hand_off(
    app_state: State<'_, Arc<AppState>>,
    project_id: i32,
    handoff_id: i32,
) -> Result<maestro_protocol::Handoff, String> {
    let (connection_key, project_path) = target(&app_state, project_id).await?;
    query_via_server(
        connection_key,
        &app_state,
        ServerRequest::CancelHandOff(maestro_protocol::CancelHandOffRequest {
            project_path,
            handoff_id,
        }),
        reply!(ServerResponse::CancelHandOffOk(handoff) => handoff),
    )
    .await
}

/// Assign a task to a bot, which runs it when it is executed, or take it back with `None`.
#[tauri::command]
pub async fn set_task_bot(
    app_state: State<'_, Arc<AppState>>,
    project_id: i32,
    task_id: i32,
    bot_id: Option<String>,
) -> Result<(), String> {
    let (connection_key, project_path) = target(&app_state, project_id).await?;
    query_via_server(
        connection_key,
        &app_state,
        ServerRequest::SetTaskBot(maestro_protocol::SetTaskBotRequest {
            project_path,
            task_id,
            bot_id,
        }),
        reply!(ServerResponse::SetTaskBotOk(_) => ()),
    )
    .await
}

/// Queue a task from one, the bot's, with the suggestion's `ask` as its description. Returns its id.
#[tauri::command]
pub async fn start_suggestion(
    app_state: State<'_, Arc<AppState>>,
    project_id: i32,
    suggestion_id: i32,
) -> Result<i32, String> {
    let (connection_key, project_path) = target(&app_state, project_id).await?;
    query_via_server(
        connection_key,
        &app_state,
        ServerRequest::StartSuggestion(maestro_protocol::SettleSuggestionRequest {
            project_path,
            suggestion_id,
        }),
        reply!(ServerResponse::StartSuggestionOk(task) => task.id),
    )
    .await
}

/// Dismiss one, so the bot's next look-around is told never to suggest it again.
#[tauri::command]
pub async fn dismiss_suggestion(
    app_state: State<'_, Arc<AppState>>,
    project_id: i32,
    suggestion_id: i32,
) -> Result<(), String> {
    let (connection_key, project_path) = target(&app_state, project_id).await?;
    query_via_server(
        connection_key,
        &app_state,
        ServerRequest::DismissSuggestion(maestro_protocol::SettleSuggestionRequest {
            project_path,
            suggestion_id,
        }),
        reply!(ServerResponse::DismissSuggestionOk => ()),
    )
    .await
}

/// The bot's last memory tidy-up that changed anything, undone or not.
#[tauri::command]
pub async fn last_memory_tidy(
    app_state: State<'_, Arc<AppState>>,
    project_id: i32,
    bot_id: String,
) -> Result<Option<maestro_protocol::MemoryTidy>, String> {
    let (connection_key, _) = target(&app_state, project_id).await?;
    query_via_server(
        connection_key,
        &app_state,
        ServerRequest::LastMemoryTidy(maestro_protocol::MemoryTidyRequest { bot_id }),
        reply!(ServerResponse::LastMemoryTidyOk(last) => last.tidy),
    )
    .await
}

/// Put back what the bot's last tidy-up changed, keeping the lines remembered since.
#[tauri::command]
pub async fn undo_memory_tidy(
    app_state: State<'_, Arc<AppState>>,
    project_id: i32,
    bot_id: String,
) -> Result<(), String> {
    let (connection_key, _) = target(&app_state, project_id).await?;
    query_via_server(
        connection_key,
        &app_state,
        ServerRequest::UndoMemoryTidy(maestro_protocol::MemoryTidyRequest { bot_id }),
        reply!(ServerResponse::UndoMemoryTidyOk => ()),
    )
    .await
}

/// A project the Bots dashboard names, and this app's id for it when it has one.
#[derive(Debug, Clone, serde::Serialize, specta::Type)]
pub struct BotsProject {
    pub project_id: Option<i32>,
    pub path: String,
    /// The folder's name.
    pub name: String,
}

#[derive(Debug, serde::Serialize, specta::Type)]
pub struct BotsDashboard {
    pub summary: maestro_protocol::BotsSummary,
    /// Every project the summary's bots are in.
    pub projects: Vec<BotsProject>,
}

/// Every bot on one connection, for the Bots dashboard. One round trip: the daemon answers from
/// every project it holds.
#[tauri::command]
pub async fn get_bots_summary(
    app_state: State<'_, Arc<AppState>>,
    connection: crate::acp::ConnectionKey,
) -> Result<BotsDashboard, String> {
    let recent: Vec<(i32, String)> = {
        let conn = app_state.db()?;
        crate::project::crud::fetch_projects_from_db(&conn, connection)?
            .into_iter()
            .map(|project| (project.id, project.path))
            .collect()
    };
    let summary = query_via_server(
        connection,
        &app_state,
        ServerRequest::BotsSummary(maestro_protocol::BotsSummaryRequest {
            project_paths: recent.iter().map(|(_, path)| path.clone()).collect(),
        }),
        reply!(ServerResponse::BotsSummaryOk(summary) => summary),
    )
    .await?;
    let mut paths: Vec<&String> = summary
        .bots
        .iter()
        .map(|glance| &glance.bot.project_path)
        .collect();
    paths.sort();
    paths.dedup();
    let projects = paths
        .into_iter()
        .map(|path| BotsProject {
            project_id: recent.iter().find(|(_, p)| p == path).map(|(id, _)| *id),
            name: path
                .rsplit(['/', '\\'])
                .find(|part| !part.is_empty())
                .unwrap_or(path)
                .to_string(),
            path: path.clone(),
        })
        .collect();
    Ok(BotsDashboard { summary, projects })
}
