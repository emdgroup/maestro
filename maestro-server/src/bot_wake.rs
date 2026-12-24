//! A bot's wake: when a task it started reaches Review, Done or a halt, the bot runs once with a
//! note saying so. See phase 5 of `docs/bots-plan.md`.
//!
//! The wake is a hidden automation of the bot (`AutomationKind::Wake`) that is never scheduled; each
//! finish starts one run of it, the note as its payload. Finishes are found by comparing each bot
//! task's outcome with the one last seen, on the automation clock's tick, so every writer of tasks
//! is covered without hooking each one.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};

use maestro_protocol::{Automation, AutomationKind, AutomationWorkspace, Bot, RunTrigger};
use rusqlite::Connection;

pub const ID_PREFIX: &str = "wake-";

const RULES: &str = "\
A task you started changed state. The note below says which task, what became of it, and its pull \
request if it has one. Decide whether anything follows from it, and keep the turn short:

- Remember what the outcome taught you, if it will matter later.
- Leave a question for the user if a decision is theirs.
- Queue a follow-up task with create_task if more work is needed.
- Otherwise say in one sentence that nothing follows, and end your turn.

Do not redo the task's work yourself, and do not change the task.";

const HANDOFF_RULES: &str = "\
You were handed work. The note below says who handed it to you, what they ask, and the task it is \
about if there is one. Do it as yourself:

- Read what you need, and remember what will matter later.
- Leave a question for the user if a decision is theirs.
- For code changes, queue a task with create_task rather than editing the repository yourself.

Your last message is your reply: it goes back where the work came from, the task's thread or the \
bot that handed it to you, so write it short and to the point, and do not post it there yourself.";

const FOLLOW_UP_RULES: &str = "\
The note below follows up on earlier work of yours, such as the answer to a question you left. \
Carry on from it, and keep the turn short. If that work was handed to you, your last message is \
your reply to whoever handed it over.";

/// What became of a bot's task, as far as waking it goes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Outcome {
    Review,
    Done,
    /// Stopped in a stage: failed, or waiting on a question for the user.
    Halted,
}

/// A task, by its project's path and its id.
type TaskKey = (String, i32);

struct BotTask {
    key: TaskKey,
    bot_id: String,
    title: String,
    outcome: Option<Outcome>,
    phase: Option<String>,
    phase_status: Option<String>,
    pull_request: Option<(i64, Option<String>)>,
    ci: Option<String>,
    completion: Option<String>,
}

// ponytail: in memory, seeded silently when the store opens. Tasks only change while this daemon
// runs, so a finish is never missed; a restart between a finish and the next tick loses that one.
static SEEN: LazyLock<Mutex<HashMap<TaskKey, Option<Outcome>>>> = LazyLock::new(Default::default);

/// Give `bot` its wake, if it has none.
pub fn ensure(conn: &Connection, bot: &Bot) -> Result<(), String> {
    let id = format!("{ID_PREFIX}{}", bot.id);
    if crate::automations::get(conn, &id)?.is_some() {
        return Ok(());
    }
    crate::automations::save(
        conn,
        &bot.project_path,
        &Automation {
            id,
            project_path: bot.project_path.clone(),
            name: "Wake".to_string(),
            prompt: String::new(),
            agent_id: bot.agent_id.clone(),
            cron: None,
            timezone: crate::automations::server_timezone(),
            enabled: true,
            model: None,
            permission_mode: None,
            effort: None,
            workspace: AutomationWorkspace::Repository,
            next_due_at: None,
            webhook_enabled: false,
            webhook_overlap: Default::default(),
            webhook_secret: None,
            bot_id: Some(bot.id.clone()),
            kind: AutomationKind::Wake,
            check: None,
        },
    )
    .map(|_| ())
}

/// Every bot made before wakes existed gets one too. Run once when the store opens.
pub fn ensure_all(conn: &Connection) -> Result<(), String> {
    for bot in crate::bots_summary::all_bots(conn)? {
        ensure(conn, &bot)?;
    }
    Ok(())
}

/// The wake as it runs: as the bot, on its agent, model and permission mode, in the repository.
/// What it is told depends on why it runs: a task's finish, a hand-off, or a follow-up.
pub fn as_run(
    conn: &Connection,
    mut automation: Automation,
    trigger: RunTrigger,
) -> Result<Automation, String> {
    let bot_id = automation.bot_id.clone().ok_or("A wake needs a bot")?;
    let bot = crate::bots::get(conn, &bot_id)?.ok_or("This wake's bot no longer exists")?;
    automation.prompt = match trigger {
        RunTrigger::Wake => RULES,
        RunTrigger::Handoff => HANDOFF_RULES,
        _ => FOLLOW_UP_RULES,
    }
    .to_string();
    automation.agent_id = bot.agent_id;
    automation.model = bot.model;
    automation.effort = bot.effort;
    automation.permission_mode = bot.permission_mode;
    automation.workspace = AutomationWorkspace::Repository;
    Ok(automation)
}

fn bot_tasks(conn: &Connection) -> Vec<BotTask> {
    let read = || -> rusqlite::Result<Vec<BotTask>> {
        let mut statement = conn.prepare(
            "SELECT project_path, id, bot_id, title, status, phase, phase_status,
                    pull_request_number, pull_request_url, pull_request_ci, completion
               FROM tasks WHERE bot_id IS NOT NULL AND archived_at IS NULL",
        )?;
        let rows = statement.query_map([], |row| {
            let status: String = row.get("status")?;
            let phase_status: Option<String> = row.get("phase_status")?;
            let outcome = match (status.as_str(), phase_status.as_deref()) {
                ("Review", _) => Some(Outcome::Review),
                ("Done", _) => Some(Outcome::Done),
                ("InProgress", Some("Failed" | "Blocked")) => Some(Outcome::Halted),
                _ => None,
            };
            Ok(BotTask {
                key: (row.get("project_path")?, row.get("id")?),
                bot_id: row.get("bot_id")?,
                title: row.get("title")?,
                outcome,
                phase: row.get("phase")?,
                phase_status,
                pull_request: row
                    .get::<_, Option<i64>>("pull_request_number")?
                    .map(|n| Ok::<_, rusqlite::Error>((n, row.get("pull_request_url")?)))
                    .transpose()?,
                ci: row.get("pull_request_ci")?,
                completion: row.get("completion")?,
            })
        })?;
        rows.collect()
    };
    read().unwrap_or_else(|e| {
        crate::helpers::send_diag("warn", format!("[wake] cannot read the bots' tasks: {e}"));
        Vec::new()
    })
}

/// Note every bot task's outcome as it stands, waking nobody. Run once when the store opens.
pub fn seed(conn: &Connection) {
    let mut seen = SEEN.lock().unwrap();
    for task in bot_tasks(conn) {
        seen.insert(task.key, task.outcome);
    }
}

/// The wakes owed since the last look: `(bot id, note)` for every bot task whose outcome changed
/// to one that wakes it.
pub fn due(conn: &Connection) -> Vec<(String, String)> {
    let mut seen = SEEN.lock().unwrap();
    bot_tasks(conn)
        .into_iter()
        .filter_map(|task| {
            let before = seen.insert(task.key.clone(), task.outcome);
            (task.outcome.is_some() && before.flatten() != task.outcome)
                .then(|| (task.bot_id.clone(), note(&task)))
        })
        .collect()
}

fn note(task: &BotTask) -> String {
    let what = match task.outcome {
        Some(Outcome::Review) => "reached Review: it waits on the user's review".to_string(),
        Some(Outcome::Done) => match task.completion.as_deref() {
            Some("LocalOnly") => "is Done, approved but not merged".to_string(),
            Some("NoChanges") => "is Done with no changes".to_string(),
            _ => "is Done".to_string(),
        },
        _ => format!(
            "stopped in its {} stage: {}",
            task.phase.as_deref().unwrap_or("current"),
            match task.phase_status.as_deref() {
                Some("Blocked") => "it waits on a question for the user",
                _ => "the stage failed",
            }
        ),
    };
    let mut note = format!("Task {} \"{}\" {what}.", task.key.1, task.title);
    if let Some((number, url)) = &task.pull_request {
        note.push_str(&format!(" Pull request #{number}"));
        if let Some(url) = url {
            note.push_str(&format!(" ({url})"));
        }
        if let Some(ci) = &task.ci {
            note.push_str(&format!(", checks {}", ci.to_lowercase()));
        }
        note.push('.');
    }
    note
}

/// Start the wakes owed. Called on the automation clock's tick.
pub async fn wake(
    automation_store: &crate::automation_runner::Store,
    spawner: crate::automation_runner::Spawner<'_>,
) {
    let Some(projects) = spawner.project_store else {
        return;
    };
    let due = due(&*projects.lock().await);
    let crate::automation_runner::Spawner {
        agents_with_spawn,
        agent_connections,
        stdout,
        spawn_result_tx,
        project_store,
    } = spawner;
    for (bot_id, note) in due {
        let started = crate::automation_runner::start(
            automation_store,
            &format!("{ID_PREFIX}{bot_id}"),
            RunTrigger::Wake,
            Some(format!("<note>\n{note}\n</note>")),
            crate::automation_runner::Spawner {
                agents_with_spawn: &mut *agents_with_spawn,
                agent_connections,
                stdout,
                spawn_result_tx,
                project_store,
            },
        )
        .await;
        if let Err(e) = started {
            crate::helpers::send_diag("warn", format!("[wake] bot {bot_id}: {e}"));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_finish_wakes_once_and_a_halt_again_after_it_resumes() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE tasks (project_path TEXT, id INTEGER, bot_id TEXT, title TEXT,
               status TEXT, phase TEXT, phase_status TEXT, pull_request_number INTEGER,
               pull_request_url TEXT, pull_request_ci TEXT, completion TEXT, archived_at TEXT);
             INSERT INTO tasks (project_path, id, bot_id, title, status)
               VALUES ('/wake-test', 1, 'b1', 'Fix CI', 'Review'),
                      ('/wake-test', 2, 'b1', 'Add docs', 'Queue'),
                      ('/wake-test', 3, NULL, 'Not a bot''s', 'Queue');",
        )
        .unwrap();
        seed(&conn);
        assert!(due(&conn).is_empty(), "seeding wakes nobody");

        conn.execute_batch(
            "UPDATE tasks SET status = 'InProgress', phase = 'Implementing',
               phase_status = 'Failed' WHERE id = 2;
             UPDATE tasks SET status = 'Done' WHERE id = 3;",
        )
        .unwrap();
        let woken = due(&conn);
        assert_eq!(woken.len(), 1);
        assert_eq!(woken[0].0, "b1");
        assert!(woken[0]
            .1
            .contains("Task 2 \"Add docs\" stopped in its Implementing stage"));
        assert!(due(&conn).is_empty(), "a finish wakes once");

        conn.execute_batch(
            "UPDATE tasks SET phase_status = 'Running' WHERE id = 2;
             UPDATE tasks SET status = 'Done', pull_request_number = 44,
               pull_request_ci = 'Passing' WHERE id = 1;",
        )
        .unwrap();
        let woken = due(&conn);
        assert_eq!(woken.len(), 1);
        assert!(woken[0]
            .1
            .contains("is Done. Pull request #44, checks passing."));

        conn.execute("UPDATE tasks SET phase_status = 'Blocked' WHERE id = 2", [])
            .unwrap();
        assert!(due(&conn)[0].1.contains("waits on a question"));
    }
}
