//! Questions an agent leaves for the user with `leave_question`, kept in `projects.db` until the
//! user answers or dismisses them. See phase 2 of `docs/bots-plan.md`.
//!
//! The session that asked is marked waiting in memory until the answer reaches it: a waiting
//! session is kept out of the idle sweep, takes no capacity slot, and its automation run ends its
//! turn as `waiting` rather than finished. The mark dies with the daemon, as the session does; an
//! answer arriving after that starts a new run, or hands a task back to its agent.

use std::collections::HashSet;
use std::sync::{Arc, LazyLock, Mutex};

use chrono::Utc;
use maestro_protocol::{
    AnswerAskRequest, Ask, AskQuestion, AutomationRunStatus, ProjectRef, RunTrigger,
    ServerResponse, TaskTransition, TransitionGuard,
};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;

use crate::helpers::broadcast;
use crate::project_path::canonical_project_path;
use crate::sessions::{SessionCommand, SessionMap};
use crate::task_store::requests;

/// Version 16 of `projects.db`: the bot a session runs as, so a reload is still the bot's, the bot
/// a task belongs to, set when a bot's suggestion is started, and the asks. Frozen: a later change
/// is a new migration.
pub const V17_BOTS: &str = "
ALTER TABLE sessions ADD COLUMN bot_id TEXT;
ALTER TABLE tasks ADD COLUMN bot_id TEXT;
CREATE TABLE IF NOT EXISTS asks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_path TEXT NOT NULL,
    session_id TEXT NOT NULL,
    run_id TEXT,
    task_id INTEGER,
    bot_id TEXT,
    -- {context, questions} as the agent left them, validated.
    payload TEXT NOT NULL,
    created_at TEXT NOT NULL,
    answered_at TEXT,
    -- One answer per question as a JSON array, null while open and when dismissed.
    answer TEXT,
    dismissed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS asks_by_project ON asks(project_path, answered_at);
";

const MAX_QUESTIONS: usize = 5;
const MAX_OPTIONS: usize = 8;
const MAX_PROMPT: usize = 500;

// ponytail: process-wide set beside `subagents::working`, one daemon per machine.
static WAITING: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(Default::default);

/// Whether the session asked something the user has not answered yet.
pub fn waiting(session_id: &str) -> bool {
    WAITING.lock().unwrap().contains(session_id)
}

pub fn set_waiting(session_id: &str, on: bool) {
    let mut waiting = WAITING.lock().unwrap();
    if on {
        waiting.insert(session_id.to_string());
    } else {
        waiting.remove(session_id);
    }
}

/// Read `leave_question`'s arguments, refusing what breaks the limits.
pub fn parse(arguments: &Value) -> Result<(Option<String>, Vec<AskQuestion>), String> {
    let context = arguments
        .get("context")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|context| !context.is_empty())
        .map(str::to_string);
    let questions: Vec<AskQuestion> =
        serde_json::from_value(arguments.get("questions").cloned().unwrap_or(Value::Null))
            .map_err(|e| format!("`questions` is not a list of questions: {e}"))?;
    if questions.is_empty() || questions.len() > MAX_QUESTIONS {
        return Err(format!("Ask between 1 and {MAX_QUESTIONS} questions"));
    }
    for question in &questions {
        if question.prompt.trim().is_empty() || question.prompt.chars().count() > MAX_PROMPT {
            return Err(format!(
                "Each question needs a prompt of at most {MAX_PROMPT} characters"
            ));
        }
        if question.options.len() > MAX_OPTIONS {
            return Err(format!("A question takes at most {MAX_OPTIONS} options"));
        }
        if let Some(recommended) = &question.recommended {
            if !question.options.iter().any(|o| &o.label == recommended) {
                return Err(format!(
                    "`recommended` is \"{recommended}\", which is not one of the options' labels"
                ));
            }
        }
    }
    Ok((context, questions))
}

pub struct NewAsk<'a> {
    pub project_path: &'a str,
    pub session_id: &'a str,
    pub run_id: Option<&'a str>,
    pub task_id: Option<i32>,
    pub bot_id: Option<&'a str>,
    pub context: Option<String>,
    pub questions: Vec<AskQuestion>,
}

pub fn insert(conn: &Connection, ask: NewAsk) -> Result<i32, String> {
    let payload = serde_json::json!({ "context": ask.context, "questions": ask.questions });
    conn.execute(
        "INSERT INTO asks (project_path, session_id, run_id, task_id, bot_id, payload, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)",
        params![
            ask.project_path,
            ask.session_id,
            ask.run_id,
            ask.task_id,
            ask.bot_id,
            payload.to_string(),
            Utc::now().to_rfc3339()
        ],
    )
    .map_err(|e| format!("cannot record the question: {e}"))?;
    Ok(conn.last_insert_rowid() as i32)
}

pub(crate) fn from_row(row: &rusqlite::Row) -> rusqlite::Result<Ask> {
    let payload: String = row.get("payload")?;
    let payload: Value = serde_json::from_str(&payload).unwrap_or_default();
    let answer: Option<String> = row.get("answer")?;
    Ok(Ask {
        id: row.get("id")?,
        project_path: row.get("project_path")?,
        session_id: row.get("session_id")?,
        run_id: row.get("run_id")?,
        task_id: row.get("task_id")?,
        bot_id: row.get("bot_id")?,
        context: payload
            .get("context")
            .and_then(Value::as_str)
            .map(str::to_string),
        questions: serde_json::from_value(payload["questions"].clone()).unwrap_or_default(),
        created_at: row.get("created_at")?,
        answered_at: row.get("answered_at")?,
        answers: answer.and_then(|answer| serde_json::from_str(&answer).ok()),
        dismissed: row.get("dismissed")?,
    })
}

/// The project's asks, newest first.
pub fn list(conn: &Connection, project_path: &str, open_only: bool) -> Result<Vec<Ask>, String> {
    let fail = |e: rusqlite::Error| format!("cannot list the questions: {e}");
    let mut statement = conn
        .prepare(
            "SELECT * FROM asks WHERE project_path = ?1 AND (?2 = 0 OR answered_at IS NULL)
             ORDER BY id DESC",
        )
        .map_err(fail)?;
    let rows = statement
        .query_map(params![project_path, open_only], from_row)
        .map_err(fail)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(fail)
}

pub fn get(conn: &Connection, project_path: &str, id: i32) -> Result<Option<Ask>, String> {
    conn.query_row(
        "SELECT * FROM asks WHERE project_path = ? AND id = ?",
        params![project_path, id],
        from_row,
    )
    .optional()
    .map_err(|e| format!("cannot read question {id}: {e}"))
}

/// Answer an open ask, or dismiss it with `None`. Refuses one already settled, and answers that do
/// not match the questions one for one.
pub fn settle(
    conn: &Connection,
    project_path: &str,
    id: i32,
    answers: Option<Vec<String>>,
) -> Result<Ask, String> {
    let ask = get(conn, project_path, id)?.ok_or("This question no longer exists")?;
    if ask.answered_at.is_some() {
        return Err("This question has already been answered".to_string());
    }
    if let Some(answers) = &answers {
        if answers.len() != ask.questions.len() || answers.iter().any(|a| a.trim().is_empty()) {
            return Err("Answer every question".to_string());
        }
    }
    let answer = answers
        .as_ref()
        .map(|answers| serde_json::to_string(answers).unwrap_or_default());
    conn.execute(
        "UPDATE asks SET answered_at = ?, answer = ?, dismissed = ? WHERE id = ?",
        params![Utc::now().to_rfc3339(), answer, answers.is_none(), id],
    )
    .map_err(|e| format!("cannot record the answer: {e}"))?;
    get(conn, project_path, id)?.ok_or_else(|| "This question no longer exists".to_string())
}

/// Whether the task has a question the user has not settled yet.
pub fn open_for_task(conn: &Connection, project_path: &str, task_id: i32) -> bool {
    conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM asks
          WHERE project_path = ?1 AND task_id = ?2 AND answered_at IS NULL)",
        params![project_path, task_id],
        |row| row.get(0),
    )
    .unwrap_or(false)
}

/// Open asks per project that are not a task's: a task's ask already counts as its ball.
pub fn open_counts(conn: &Connection) -> Result<Vec<(String, u32, String)>, String> {
    let fail = |e: rusqlite::Error| format!("cannot count the questions: {e}");
    let mut statement = conn
        .prepare(
            "SELECT project_path, COUNT(*), MAX(payload) FROM asks
              WHERE answered_at IS NULL AND task_id IS NULL GROUP BY project_path",
        )
        .map_err(fail)?;
    let rows = statement
        .query_map([], |row| {
            let payload: String = row.get(2)?;
            let first = serde_json::from_str::<Value>(&payload).unwrap_or_default()["questions"][0]
                ["prompt"]
                .as_str()
                .unwrap_or_default()
                .to_string();
            Ok((row.get(0)?, row.get(1)?, first))
        })
        .map_err(fail)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(fail)
}

/// The questions and their answers, numbered, for a prompt or a note.
fn quote(ask: &Ask) -> String {
    ask.questions
        .iter()
        .enumerate()
        .map(|(i, question)| {
            let answer = ask
                .answers
                .as_ref()
                .and_then(|answers| answers.get(i))
                .map(|answer| format!("\n   Answer: {answer}"))
                .unwrap_or_default();
            format!("{}. {}{answer}", i + 1, question.prompt)
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// What the session that asked is sent once the user has settled its ask.
pub fn reply(ask: &Ask) -> String {
    if ask.dismissed {
        format!("The user dismissed this question:\n\n{}", quote(ask))
    } else {
        format!("The user answered the question you left:\n\n{}", quote(ask))
    }
}

/// What a fresh session is given when the one that asked has closed: a new run's payload, or a
/// task's note. `given` is what the session that asked was started with, when it was given anything.
pub fn handover(ask: &Ask, given: Option<&str>) -> String {
    let mut text = if ask.dismissed {
        format!(
            "An earlier session left a question, which the user dismissed:\n\n{}",
            quote(ask)
        )
    } else {
        format!(
            "An earlier session left a question, and the user answered it:\n\n{}",
            quote(ask)
        )
    };
    if let Some(context) = &ask.context {
        text.push_str(&format!("\n\nIt explained the question so:\n\n{context}"));
    }
    if let Some(given) = given {
        text.push_str(&format!("\n\nThat session was started with:\n\n{given}"));
    }
    text
}

/// Settle an ask and take that to the agent that asked.
///
/// A live session is sent the answer, its run goes back to running and its task is unblocked. With
/// the session gone, a task is handed back to its agent with the answer as a note, and a run is
/// closed and, when answered, followed by a new run with the answer as its payload. A plain session
/// that has gone keeps the answer on record only.
pub async fn answer(
    request: AnswerAskRequest,
    sessions: &SessionMap,
    project_store: &crate::project_store::Store,
    automation_store: Option<&crate::automation_runner::Store>,
    spawner: crate::automation_runner::Spawner<'_>,
) -> Result<Ask, String> {
    let project_path = canonical_project_path(&request.project_path);
    let ask = settle(
        &*project_store.lock().await,
        &project_path,
        request.ask_id,
        request.answers,
    )?;
    let stdout = spawner.stdout;
    broadcast(
        stdout,
        ServerResponse::AsksChanged(ProjectRef {
            project_path: project_path.clone(),
        }),
    )
    .await;
    let task = ask.task_id.map(|id| (project_path.clone(), id));
    let run_id = ask.run_id.as_deref();
    let run_moved_to = |status| async move {
        let (Some(store), Some(run_id)) = (automation_store, run_id) else {
            return Ok(None);
        };
        let run = crate::automations::leave_waiting(&*store.lock().await, run_id, status)?;
        if let Some(run) = &run {
            crate::automation_runner::announce(stdout, run).await;
        }
        Ok::<_, String>(run.map(|run| (Arc::clone(store), run)))
    };

    if let Some(session) = sessions.get(&ask.session_id) {
        set_waiting(&ask.session_id, false);
        run_moved_to(AutomationRunStatus::Running).await?;
        crate::session::task_gate::unblock(&task, stdout).await;
        session
            .cmd_tx
            .send(SessionCommand::Prompt(reply(&ask)))
            .await
            .map_err(|_| "The session that asked has stopped")?;
    } else if let Some((path, id)) = &task {
        let (_, pushes) = requests::answer(
            &mut *project_store.lock().await,
            requests::transition(
                path,
                *id,
                // Not a usage limit, but the same move: the stage waits on its agent again, in
                // its phase, and the drain starts it in a fresh session that reads the note.
                TaskTransition::UsageLimited,
                TransitionGuard::Blocked,
                None,
                Some(requests::note(handover(&ask, None))),
            ),
        )?;
        for push in pushes {
            broadcast(stdout, push).await;
        }
    } else if let Some((store, run)) = run_moved_to(AutomationRunStatus::Succeeded).await? {
        if ask.dismissed {
            // A hand-off this run was doing ends here, with what the run said before it asked.
            crate::handoffs::run_ended(&store, stdout, &run).await;
        } else {
            let given = crate::automations::payload_of(&*store.lock().await, &run.id);
            let answer_run = crate::automation_runner::start(
                &store,
                &run.automation_id,
                RunTrigger::Answer,
                Some(handover(&ask, given.as_deref())),
                spawner,
            )
            .await?;
            crate::handoffs::follow(&*store.lock().await, &run.id, &answer_run.id);
        }
    }
    Ok(ask)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE sessions (id TEXT); CREATE TABLE tasks (id INTEGER);")
            .unwrap();
        conn.execute_batch(V17_BOTS).unwrap();
        conn
    }

    #[test]
    fn the_limits_are_checked_and_an_ask_settles_once() {
        let question = json!({ "prompt": "Ship it?", "options": [{ "label": "Yes" }, { "label": "No" }], "recommended": "Yes" });
        assert!(parse(&json!({ "questions": [] })).is_err());
        assert!(parse(&json!({ "questions": vec![question.clone(); 6] })).is_err());
        assert!(parse(
            &json!({ "questions": [{ "prompt": "x", "options": [], "recommended": "Maybe" }] })
        )
        .is_err());
        assert!(parse(&json!({ "questions": [{ "prompt": "x".repeat(501) }] })).is_err());
        let (context, questions) =
            parse(&json!({ "context": " ", "questions": [question.clone(), question] })).unwrap();
        assert_eq!(context, None);

        let conn = conn();
        let id = insert(
            &conn,
            NewAsk {
                project_path: "/p",
                session_id: "s1",
                run_id: None,
                task_id: None,
                bot_id: Some("b1"),
                context: Some("Release day".to_string()),
                questions,
            },
        )
        .unwrap();
        assert_eq!(
            open_counts(&conn).unwrap(),
            vec![("/p".to_string(), 1, "Ship it?".to_string())]
        );
        assert!(
            settle(&conn, "/p", id, Some(vec!["Yes".to_string()])).is_err(),
            "one per question"
        );
        let ask = settle(&conn, "/p", id, Some(vec!["Yes".into(), "No".into()])).unwrap();
        assert_eq!(ask.answers, Some(vec!["Yes".to_string(), "No".to_string()]));
        assert!(!ask.dismissed);
        assert!(reply(&ask).contains("1. Ship it?\n   Answer: Yes\n2. Ship it?\n   Answer: No"));
        let handover = handover(&ask, Some("<handoff>\nBrief:\nship 1.2\n</handoff>"));
        assert!(handover.starts_with("An earlier session left a question"));
        assert!(handover.contains("Release day"));
        assert!(handover.contains("ship 1.2"), "the run knows its brief");
        assert!(settle(&conn, "/p", id, None).is_err(), "settled once");
        assert!(open_counts(&conn).unwrap().is_empty());
        assert!(list(&conn, "/p", true).unwrap().is_empty());
        assert_eq!(list(&conn, "/p", false).unwrap().len(), 1);
    }

    #[test]
    fn a_task_waits_on_its_open_question_only() {
        let conn = conn();
        let (_, questions) =
            parse(&json!({ "questions": [{ "prompt": "Which branch?" }] })).unwrap();
        let id = insert(
            &conn,
            NewAsk {
                project_path: "/p",
                session_id: "s1",
                run_id: None,
                task_id: Some(7),
                bot_id: Some("b1"),
                context: None,
                questions,
            },
        )
        .unwrap();
        assert!(open_for_task(&conn, "/p", 7));
        assert!(!open_for_task(&conn, "/p", 8));
        assert!(!open_for_task(&conn, "/q", 7));
        settle(&conn, "/p", id, None).unwrap();
        assert!(
            !open_for_task(&conn, "/p", 7),
            "a dismissed question is settled"
        );
    }
}
