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

/// Delete a bot and its home. Its automations go too, or stay as plain automations.
#[tauri::command]
pub async fn delete_bot(
    app_state: State<'_, Arc<AppState>>,
    project_id: i32,
    bot_id: String,
    delete_automations: bool,
) -> Result<(), String> {
    let (connection_key, _) = target(&app_state, project_id).await?;
    query_via_server(
        connection_key,
        &app_state,
        ServerRequest::DeleteBot(maestro_protocol::DeleteBotRequest {
            bot_id,
            delete_automations,
        }),
        reply!(ServerResponse::DeleteBotOk => ()),
    )
    .await
}
