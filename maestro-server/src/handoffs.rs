//! Hand-offs: work given to a bot by the user or another bot. See `docs/bots/collaboration.md`.
//!
//! A hand-off is one run of the bot's wake automation with the trigger `handoff`, the brief and
//! where it came from as its payload. The run's last message is the reply, written back where the
//! work came from: for now, the thread of the task it is about.

use chrono::Utc;
use maestro_protocol::{
    AutomationRun, AutomationRunStatus, Handoff, HandoffStatus, NewTaskComment, ProjectRef,
    RunTrigger, ServerRequest, ServerResponse, SetTaskBotRequest, Task, TaskUpdate,
    UpdateTaskRequest,
};
use rusqlite::{params, Connection, OptionalExtension};

use crate::automation_runner::{Spawner, Store};
use crate::helpers::broadcast;

pub const V7_HANDOFFS: &str = "
CREATE TABLE handoffs (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    project_path TEXT NOT NULL,
    bot_id       TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    from_bot_id  TEXT REFERENCES bots(id) ON DELETE SET NULL,
    task_id      INTEGER,
    brief        TEXT NOT NULL,
    -- working, replied or failed.
    status       TEXT NOT NULL DEFAULT 'working',
    run_id       TEXT,
    reply        TEXT,
    depth        INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT NOT NULL,
    finished_at  TEXT
);
CREATE INDEX handoffs_by_run ON handoffs(run_id);
CREATE INDEX handoffs_by_project ON handoffs(project_path, status);
";

/// A brief longer than this is cut: it is a message, not a document.
const BRIEF_CAP: usize = 8_000;

/// What a bot is told when it is assigned a task.
pub const ASSIGNED: &str = "You were assigned this task, so it is yours now. Read it, sharpen its \
description with update_task if it needs it, leave a question if a decision is the user's, and \
queue it with update_task status Queue when it is ready to run.";

const COLUMNS: &str = "id, project_path, bot_id, from_bot_id, task_id, brief, status, run_id,
    reply, depth, created_at, finished_at";

fn status_str(status: HandoffStatus) -> &'static str {
    match status {
        HandoffStatus::Working => "working",
        HandoffStatus::Replied => "replied",
        HandoffStatus::Failed => "failed",
    }
}

fn from_row(row: &rusqlite::Row) -> rusqlite::Result<Handoff> {
    Ok(Handoff {
        id: row.get("id")?,
        project_path: row.get("project_path")?,
        bot_id: row.get("bot_id")?,
        from_bot_id: row.get("from_bot_id")?,
        task_id: row.get("task_id")?,
        brief: row.get("brief")?,
        status: match row.get::<_, String>("status")?.as_str() {
            "replied" => HandoffStatus::Replied,
            "failed" => HandoffStatus::Failed,
            _ => HandoffStatus::Working,
        },
        run_id: row.get("run_id")?,
        reply: row.get("reply")?,
        depth: row.get("depth")?,
        created_at: row.get("created_at")?,
        finished_at: row.get("finished_at")?,
    })
}

fn get(conn: &Connection, id: i32) -> Result<Option<Handoff>, String> {
    conn.query_row(
        &format!("SELECT {COLUMNS} FROM handoffs WHERE id = ?1"),
        [id],
        from_row,
    )
    .optional()
    .map_err(|e| format!("cannot read hand-off {id}: {e}"))
}

/// Record a hand-off, working, before its run starts. `project_path` is canonical.
pub fn create(
    conn: &Connection,
    project_path: &str,
    bot_id: &str,
    from_bot_id: Option<&str>,
    task_id: Option<i32>,
    brief: &str,
    depth: i32,
) -> Result<Handoff, String> {
    let brief: String = brief.trim().chars().take(BRIEF_CAP).collect();
    if brief.is_empty() {
        return Err("A hand-off needs a brief".to_string());
    }
    let id: i32 = conn
        .query_row(
            "INSERT INTO handoffs (project_path, bot_id, from_bot_id, task_id, brief, depth,
                created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) RETURNING id",
            params![
                project_path,
                bot_id,
                from_bot_id,
                task_id,
                brief,
                depth,
                Utc::now().to_rfc3339()
            ],
            |row| row.get(0),
        )
        .map_err(|e| format!("cannot record the hand-off: {e}"))?;
    get(conn, id)?.ok_or_else(|| "the hand-off vanished".to_string())
}

fn set_run(conn: &Connection, id: i32, run_id: &str) -> Result<(), String> {
    conn.execute(
        "UPDATE handoffs SET run_id = ?2 WHERE id = ?1",
        params![id, run_id],
    )
    .map(|_| ())
    .map_err(|e| format!("cannot link the hand-off to its run: {e}"))
}

/// A run replaced by another, one gated for a usage limit or one answering a question the first
/// left: its hand-off now waits on the new run.
pub fn follow(conn: &Connection, old_run_id: &str, new_run_id: &str) {
    let _ = conn.execute(
        "UPDATE handoffs SET run_id = ?2 WHERE run_id = ?1 AND status = 'working'",
        params![old_run_id, new_run_id],
    );
}

/// Settle a working hand-off, once: `None` when it was already settled.
fn finish(
    conn: &Connection,
    id: i32,
    status: HandoffStatus,
    reply: &str,
) -> Result<Option<Handoff>, String> {
    let changed = conn
        .execute(
            "UPDATE handoffs SET status = ?2, reply = ?3, finished_at = ?4
              WHERE id = ?1 AND status = 'working'",
            params![id, status_str(status), reply, Utc::now().to_rfc3339()],
        )
        .map_err(|e| format!("cannot settle hand-off {id}: {e}"))?;
    if changed == 0 {
        return Ok(None);
    }
    get(conn, id)
}

/// The project's hand-offs still working and those finished in the last week, newest first.
pub fn list(conn: &Connection, project_path: &str) -> Result<Vec<Handoff>, String> {
    let week_ago = (Utc::now() - chrono::Duration::days(7)).to_rfc3339();
    let mut statement = conn
        .prepare(&format!(
            "SELECT {COLUMNS} FROM handoffs
              WHERE project_path = ?1 AND (status = 'working' OR finished_at > ?2)
              ORDER BY id DESC"
        ))
        .map_err(|e| e.to_string())?;
    let rows = statement
        .query_map(params![project_path, week_ago], from_row)
        .and_then(|rows| rows.collect())
        .map_err(|e| format!("cannot list hand-offs: {e}"));
    rows
}

/// The push telling every window the project's hand-offs changed.
pub fn changed(project_path: String) -> ServerResponse {
    ServerResponse::HandOffsChanged(ProjectRef { project_path })
}

/// The run's payload: the brief, who gave it, and the task it is about, fenced as data.
fn payload(conn: Option<&Connection>, handoff: &Handoff, from: &str) -> String {
    let mut text = format!("From: {from}\n");
    let task = handoff.task_id.and_then(|task_id| {
        let conn = conn?;
        let task = crate::task_store::get(conn, &handoff.project_path, task_id).ok()??;
        let thread =
            crate::task_store::threads::list_comments(conn, &handoff.project_path, task_id).ok();
        Some((task, thread.unwrap_or_default()))
    });
    if let Some((task, thread)) = task {
        text.push_str(&format!(
            "Task {} \"{}\", {:?}",
            task.id, task.title, task.status
        ));
        if let Some(phase) = &task.phase {
            text.push_str(&format!(", stage {phase:?}"));
        }
        if let Some(number) = task.pull_request_number {
            text.push_str(&format!(", pull request #{number}"));
        }
        text.push('\n');
        if let Some(description) = task.description.filter(|d| !d.trim().is_empty()) {
            let description: String = description.chars().take(4_000).collect();
            text.push_str(&format!("Description:\n{description}\n"));
        }
        let recent: Vec<String> = thread
            .iter()
            .rev()
            .take(5)
            .rev()
            .filter_map(|comment| {
                let body: String = comment.body.as_deref()?.chars().take(500).collect();
                Some(format!("- [{} by {}] {body}", comment.kind, comment.author))
            })
            .collect();
        if !recent.is_empty() {
            text.push_str(&format!(
                "Its thread, latest last:\n{}\n",
                recent.join("\n")
            ));
        }
    }
    text.push_str(&format!("Brief:\n{}", handoff.brief));
    format!("<handoff>\n{text}\n</handoff>")
}

/// Give a bot work: record it, start the bot's run, and say so to every window.
pub async fn hand_off(
    store: &Store,
    project_path: &str,
    bot_id: &str,
    from_bot_id: Option<&str>,
    task_id: Option<i32>,
    brief: &str,
    depth: i32,
    spawner: Spawner<'_>,
) -> Result<Handoff, String> {
    let project_path = crate::project_path::canonical_project_path(project_path);
    let (handoff, from) = {
        let conn = store.lock().await;
        let bot = crate::bots::get(&conn, bot_id)?
            .filter(|bot| bot.project_path == project_path)
            .ok_or("There is no such bot in this project")?;
        let from = match from_bot_id {
            Some(id) => crate::bots::get(&conn, id)?
                .map(|bot| bot.name)
                .unwrap_or_else(|| "another bot".to_string()),
            None => "the user".to_string(),
        };
        let handoff = create(
            &conn,
            &project_path,
            &bot.id,
            from_bot_id,
            task_id,
            brief,
            depth,
        )?;
        (handoff, from)
    };
    let payload = match spawner.project_store {
        Some(projects) => payload(Some(&*projects.lock().await), &handoff, &from),
        None => payload(None, &handoff, &from),
    };
    let stdout = spawner.stdout;
    let started = crate::automation_runner::start(
        store,
        &format!("{}{bot_id}", crate::bot_wake::ID_PREFIX),
        RunTrigger::Handoff,
        Some(payload),
        spawner,
    )
    .await;
    let handoff = {
        let conn = store.lock().await;
        match &started {
            Ok(run) => {
                set_run(&conn, handoff.id, &run.id)?;
                get(&conn, handoff.id)?.unwrap_or(handoff)
            }
            Err(e) => finish(&conn, handoff.id, HandoffStatus::Failed, e)?.unwrap_or(handoff),
        }
    };
    broadcast(stdout, changed(project_path.clone())).await;
    if let Ok(run) = &started {
        // The run may have ended in the moment between starting and being linked to the
        // hand-off; settle it now if so. Settling is once, so a second look changes nothing.
        let latest = crate::automations::get_run(&*store.lock().await, &run.id);
        if let Ok(Some(latest)) = latest {
            if !matches!(
                latest.status,
                AutomationRunStatus::Running
                    | AutomationRunStatus::Gated
                    | AutomationRunStatus::Waiting
            ) {
                run_ended(store, stdout, &latest).await;
            }
        }
    }
    started.map(|_| handoff)
}

/// A run ended: if it was doing a hand-off, settle it and write the reply where the work came
/// from. A run waiting on the user's answer has not ended its hand-off.
pub async fn run_ended(store: &Store, stdout: &crate::ClientOut, run: &AutomationRun) {
    let (status, reply) = match run.status {
        AutomationRunStatus::Succeeded => (
            HandoffStatus::Replied,
            run.result
                .clone()
                .filter(|result| !result.trim().is_empty())
                .unwrap_or_else(|| "Finished without a reply.".to_string()),
        ),
        AutomationRunStatus::Failed => (
            HandoffStatus::Failed,
            run.error
                .clone()
                .unwrap_or_else(|| "The run failed.".to_string()),
        ),
        _ => return,
    };
    let settled = {
        let conn = store.lock().await;
        let handoff = conn
            .query_row(
                &format!("SELECT {COLUMNS} FROM handoffs WHERE run_id = ?1 AND status = 'working'"),
                [&run.id],
                from_row,
            )
            .optional();
        match handoff {
            Ok(Some(handoff)) => finish(&conn, handoff.id, status, &reply),
            Ok(None) => return,
            Err(e) => Err(e.to_string()),
        }
    };
    let handoff = match settled {
        Ok(Some(handoff)) => handoff,
        Ok(None) => return,
        Err(e) => {
            crate::helpers::send_diag("warn", format!("[handoff] {e}"));
            return;
        }
    };
    broadcast(stdout, changed(handoff.project_path.clone())).await;
    if let Some(task_id) = handoff.task_id {
        let body = match status {
            HandoffStatus::Failed => format!("Could not finish this: {reply}"),
            _ => reply,
        };
        if let Err(e) = reply_in_thread(stdout, &handoff, task_id, body).await {
            crate::helpers::send_diag("warn", format!("[handoff] {e}"));
        }
    }
}

/// Write a bot's reply into a task's thread, authored as the bot.
async fn reply_in_thread(
    stdout: &crate::ClientOut,
    handoff: &Handoff,
    task_id: i32,
    body: String,
) -> Result<(), String> {
    let store = crate::project_store::SHARED
        .get()
        .ok_or(crate::project_store::UNAVAILABLE)?;
    let (_, pushes) = crate::task_store::requests::answer(
        &mut *store.lock().await,
        ServerRequest::AddTaskComment(maestro_protocol::AddTaskCommentRequest {
            project_path: handoff.project_path.clone(),
            task_id,
            comment: NewTaskComment {
                kind: "note".to_string(),
                author: format!("bot:{}", handoff.bot_id),
                body: Some(body),
                external_ref: None,
                phase: None,
            },
        }),
    )?;
    for push in pushes {
        broadcast(stdout, push).await;
    }
    Ok(())
}

/// Assign a task to a bot, which then runs it on its agent and model and is handed it, or take it
/// back with `None`.
pub async fn set_task_bot(
    store: &Store,
    request: SetTaskBotRequest,
    spawner: Spawner<'_>,
) -> Result<Task, String> {
    let project_path = crate::project_path::canonical_project_path(&request.project_path);
    let projects = spawner
        .project_store
        .ok_or(crate::project_store::UNAVAILABLE)?;
    let bot = match &request.bot_id {
        Some(bot_id) => Some(
            crate::bots::get(&*store.lock().await, bot_id)?
                .filter(|bot| bot.project_path == project_path)
                .ok_or("There is no such bot in this project")?,
        ),
        None => None,
    };
    let task = {
        let mut conn = projects.lock().await;
        crate::task_store::get(&conn, &project_path, request.task_id)?
            .ok_or("There is no such task in this project")?;
        crate::task_store::set_bot(
            &conn,
            &project_path,
            request.task_id,
            bot.as_ref().map(|bot| bot.id.as_str()),
        )?;
        let update = match &bot {
            Some(bot) => TaskUpdate {
                agent_id: Some(bot.agent_id.clone()),
                model_override: Some(bot.model.clone()),
                ..TaskUpdate::default()
            },
            // Taken back: the bot's agent and model go with it, so the project's defaults apply
            // again. `TaskUpdate` cannot clear `agent_id`, hence the direct write.
            None => {
                conn.execute(
                    "UPDATE tasks SET agent_id = NULL, model_override = NULL
                     WHERE project_path = ?1 AND id = ?2",
                    params![project_path, request.task_id],
                )
                .map_err(|e| format!("Failed to take task {} back: {e}", request.task_id))?;
                TaskUpdate::default()
            }
        };
        let (reply, pushes) = crate::task_store::requests::answer(
            &mut conn,
            ServerRequest::UpdateTask(UpdateTaskRequest {
                project_path: project_path.clone(),
                task_id: request.task_id,
                update,
            }),
        )?;
        drop(conn);
        for push in pushes {
            broadcast(spawner.stdout, push).await;
        }
        match reply {
            ServerResponse::UpdateTaskOk(task) => task,
            _ => return Err("the task store answered with the wrong reply".to_string()),
        }
    };
    if let Some(bot) = bot {
        hand_off(
            store,
            &project_path,
            &bot.id,
            None,
            Some(task.id),
            ASSIGNED,
            0,
            spawner,
        )
        .await?;
    }
    Ok(task)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE bots (id TEXT PRIMARY KEY);
             INSERT INTO bots VALUES ('scout'), ('notes');",
        )
        .unwrap();
        conn.execute_batch(V7_HANDOFFS).unwrap();
        conn
    }

    #[test]
    fn a_hand_off_follows_its_run_and_settles_once() {
        let conn = conn();
        assert!(create(&conn, "/p", "scout", None, Some(3), "  ", 0).is_err());
        let handoff = create(&conn, "/p", "scout", None, Some(3), "look at #3", 0).unwrap();
        assert_eq!(handoff.status, HandoffStatus::Working);
        set_run(&conn, handoff.id, "r1").unwrap();
        follow(&conn, "r1", "r2");
        assert_eq!(
            get(&conn, handoff.id).unwrap().unwrap().run_id.as_deref(),
            Some("r2")
        );

        let settled = finish(&conn, handoff.id, HandoffStatus::Replied, "done").unwrap();
        assert_eq!(settled.unwrap().reply.as_deref(), Some("done"));
        assert!(finish(&conn, handoff.id, HandoffStatus::Failed, "late")
            .unwrap()
            .is_none());
        follow(&conn, "r2", "r3");
        assert_eq!(
            get(&conn, handoff.id).unwrap().unwrap().run_id.as_deref(),
            Some("r2")
        );
        assert_eq!(list(&conn, "/p").unwrap().len(), 1);
        assert!(list(&conn, "/other").unwrap().is_empty());
    }

    #[test]
    fn the_payload_fences_the_brief_and_names_who_gave_it() {
        let conn = conn();
        let handoff = create(&conn, "/p", "scout", None, None, "check CI", 0).unwrap();
        let text = payload(None, &handoff, "the user");
        assert!(text.starts_with("<handoff>\nFrom: the user\n"));
        assert!(text.ends_with("Brief:\ncheck CI\n</handoff>"));
    }
}
