//! The usage-limit gate. An agent whose turn is refused for a usage limit starts no task until the
//! limit resets: the drain leaves its tasks waiting, and the next real turn is the probe. If that is
//! refused too, the gate closes again.
//!
//! The gate is per agent and per daemon, because a limit belongs to the account the agent runs as.
//! Only `claude-agent-acp` says when a limit resets, as `_claude/rateLimit` on `usage_update`, and
//! only once a turn has had a real model reply, so a fresh session refused on its first prompt
//! carries none. The latest reading from any session of the agent is kept for that, and with no
//! usable reading the gate backs off. The gates are `agent_gates`, made by `V12_LOOPS`.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};

use chrono::{DateTime, Duration, Utc};
use maestro_protocol::NewTaskComment;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;

use crate::helpers::send_diag;

/// Minutes to wait after each refusal in a row that came with no reset time.
const BACKOFF_MINUTES: [i64; 5] = [5, 15, 30, 60, 120];

/// What a `_claude/rateLimit` reading says about the account's spent limit.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlanReading {
    /// When the latest-resetting window that is rejected or full resets, in unix seconds. `None`
    /// when the reading names no such window.
    pub resets_at: Option<i64>,
    /// That window, `five_hour` or `seven_day...`, when the reading names it.
    pub window: Option<String>,
}

/// The agent's latest reading, from whichever of its sessions sent it.
static READINGS: LazyLock<Mutex<HashMap<String, PlanReading>>> = LazyLock::new(Default::default);

/// A refused turn of a task's session, and when its agent's gate opens.
pub(crate) struct Limited {
    pub session_id: String,
    pub until: DateTime<Utc>,
}

/// The plan reading a `usage_update` carries, if it carries one.
pub(crate) fn reading(payload: &Value) -> Option<PlanReading> {
    let info = payload.get("_meta")?.get("_claude/rateLimit")?;
    let seconds = |v: &Value| v.as_f64().map(|s| s as i64);
    let named = (info.get("status")?.as_str()? == "rejected")
        .then(|| {
            let window = info["rateLimitType"].as_str().map(str::to_string);
            seconds(&info["resetsAt"]).map(|at| (at, window))
        })
        .flatten();
    let full = info["unifiedWindows"]
        .as_object()
        .into_iter()
        .flat_map(|windows| windows.iter())
        .filter(|(_, w)| w["utilization"].as_f64().is_some_and(|u| u >= 1.0))
        .filter_map(|(name, w)| seconds(&w["resetsAt"]).map(|at| (at, Some(name.clone()))));
    let (resets_at, window) = named
        .into_iter()
        .chain(full)
        .max_by_key(|(at, _)| *at)
        .unzip();
    Some(PlanReading {
        resets_at,
        window: window.flatten(),
    })
}

/// Whether a `usage_update` says the account's requests are refused: its limit is spent, and no
/// extra usage pays for them.
pub(crate) fn is_refusal(payload: &Value) -> bool {
    let info = &payload["_meta"]["_claude/rateLimit"];
    info["status"] == "rejected" && info["isUsingOverage"] != true
}

/// Whether a failed prompt was refused for a usage limit: Claude's `errorKind`, or for any agent
/// an error message that names one.
pub(crate) fn is_limit(data: Option<&Value>, message: &str) -> bool {
    let kind = data
        .and_then(|d| d.get("errorKind"))
        .and_then(Value::as_str);
    if matches!(kind, Some("rate_limit" | "billing_error")) {
        return true;
    }
    let message = message.to_lowercase();
    [
        "usage limit",
        "rate limit",
        "rate_limit",
        "quota",
        "hit your limit",
    ]
    .iter()
    .any(|words| message.contains(words))
        || message
            .split(|c: char| !c.is_ascii_alphanumeric())
            .any(|word| word == "429")
}

/// A turn of `agent_id` ended, of `task`'s session if it is one. Keeps its plan reading. A refusal
/// closes the gate, marks the task as waiting on it, and returns when it opens; a turn that ended
/// normally opens it, since the account answers again.
pub(crate) fn turn_ended(
    conn: &Connection,
    agent_id: &str,
    task: Option<(&str, i32)>,
    facts: &crate::turn::TurnFacts,
    stop_reason: &str,
    now: DateTime<Utc>,
) -> Option<DateTime<Utc>> {
    let known = {
        let mut readings = READINGS.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(reading) = &facts.plan_reading {
            readings.insert(agent_id.to_string(), reading.clone());
        }
        readings.get(agent_id).and_then(|r| {
            let at = DateTime::from_timestamp(r.resets_at?, 0).filter(|at| *at > now)?;
            Some((at, r.window.clone()))
        })
    };
    let written = if facts.usage_limited {
        close(conn, agent_id, known, now).and_then(|until| {
            if let Some((path, task_id)) = task {
                conn.execute(
                    "UPDATE tasks SET gated_agent_id = ?3 WHERE project_path = ?1 AND id = ?2",
                    params![
                        crate::project_path::canonical_project_path(path),
                        task_id,
                        agent_id
                    ],
                )
                .map_err(|e| format!("cannot mark the task: {e}"))?;
            }
            Ok(Some(until))
        })
    } else if stop_reason == "end_turn" {
        open(conn, agent_id).map(|()| None)
    } else {
        Ok(None)
    };
    written.unwrap_or_else(|e| {
        send_diag("warn", format!("[gate] agent {agent_id}: {e}"));
        None
    })
}

/// Close the gate until `known`, or with no reset time until the next backoff. A gate already
/// closed by another session's refusal stays as it is: that refusal was the same limit. `reason`
/// is the window when the reading named one, `reset` when it did not, and `backoff` with no
/// reset time.
fn close(
    conn: &Connection,
    agent_id: &str,
    known: Option<(DateTime<Utc>, Option<String>)>,
    now: DateTime<Utc>,
) -> Result<DateTime<Utc>, String> {
    let fail = |e: rusqlite::Error| format!("cannot close the gate: {e}");
    let row: Option<(String, i64)> = conn
        .query_row(
            "SELECT resume_at, backoff_step FROM agent_gates WHERE agent_id = ?1",
            params![agent_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(fail)?;
    let closed = row
        .as_ref()
        .and_then(|(at, _)| parse(at))
        .filter(|at| *at > now);
    let step = row.map_or(0, |(_, step)| step);
    // `backoff_step` counts the refusals in a row that came with no reset time.
    let (resume_at, step, reason) = match (known, closed) {
        (Some((at, window)), _) => (at, step, window.unwrap_or_else(|| "reset".to_string())),
        (None, Some(at)) => return Ok(at),
        (None, None) => {
            let minutes = BACKOFF_MINUTES[(step.max(0) as usize).min(BACKOFF_MINUTES.len() - 1)];
            (
                now + Duration::minutes(minutes),
                step + 1,
                "backoff".to_string(),
            )
        }
    };
    conn.execute(
        "INSERT INTO agent_gates (agent_id, resume_at, reason, backoff_step) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT (agent_id) DO UPDATE
         SET resume_at = excluded.resume_at, reason = excluded.reason,
             backoff_step = excluded.backoff_step",
        params![agent_id, resume_at.to_rfc3339(), reason, step],
    )
    .map_err(fail)?;
    send_diag(
        "info",
        format!("[gate] agent {agent_id} hit a usage limit, closed until {resume_at}"),
    );
    Ok(resume_at)
}

/// Open the gate, and start the backoff over.
pub(crate) fn open(conn: &Connection, agent_id: &str) -> Result<(), String> {
    conn.execute(
        "DELETE FROM agent_gates WHERE agent_id = ?1",
        params![agent_id],
    )
    .map(|_| ())
    .map_err(|e| format!("cannot open the gate: {e}"))
}

/// When `agent_id`'s gate opens, while it is closed.
pub(crate) fn closed_until(
    conn: &Connection,
    agent_id: &str,
    now: DateTime<Utc>,
) -> Option<DateTime<Utc>> {
    conn.query_row(
        "SELECT resume_at FROM agent_gates WHERE agent_id = ?1",
        params![agent_id],
        |row| row.get::<_, String>(0),
    )
    .ok()
    .and_then(|at| parse(&at))
    .filter(|at| *at > now)
}

/// The closed gate a task waits on: the one of the agent that last refused it.
pub(crate) fn of_task(
    conn: &Connection,
    project_path: &str,
    task_id: i32,
    now: DateTime<Utc>,
) -> Option<maestro_protocol::AgentGateState> {
    let (agent_id, resume_at, reason) = conn
        .query_row(
            "SELECT g.agent_id, g.resume_at, g.reason FROM tasks t
             JOIN agent_gates g ON g.agent_id = t.gated_agent_id
             WHERE t.project_path = ?1 AND t.id = ?2",
            params![project_path, task_id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, Option<String>>(2)?,
                ))
            },
        )
        .ok()?;
    parse(&resume_at).filter(|at| *at > now)?;
    Some(maestro_protocol::AgentGateState {
        agent_id,
        resume_at,
        backoff: reason.as_deref() == Some("backoff"),
        window: reason.filter(|r| r != "backoff" && r != "reset"),
    })
}

fn parse(at: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(at)
        .ok()
        .map(|at| at.with_timezone(&Utc))
}

/// The thread's note on a task whose turn was refused.
pub(crate) fn note(until: DateTime<Utc>) -> NewTaskComment {
    let at = until.with_timezone(&chrono::Local).format("%a %H:%M");
    crate::task_store::requests::note(format!(
        "The agent hit its usage limit, so this task waits until {at} and then goes on."
    ))
}

/// Version 15 of `projects.db`: whether an agent's sessions are prompted again once its gate
/// opens. Frozen: a later change is a new entry in `project_store::MIGRATIONS`.
pub const V15_AGENT_SETTINGS: &str = "
CREATE TABLE IF NOT EXISTS agent_settings (
    agent_id TEXT PRIMARY KEY,
    auto_resume INTEGER NOT NULL DEFAULT 1
);
";

/// What a session waiting on its gate is told once the gate opens. The refused prompt is already
/// in the agent's history, so sending it again would repeat it.
pub(crate) const RESUME_PROMPT: &str = "continue";

/// Sessions with no task or run whose turn a usage limit refused, by routing id, with their agent.
/// In memory: the sessions die with the daemon anyway.
static WAITING: LazyLock<Mutex<HashMap<String, String>>> = LazyLock::new(Default::default);

fn waiting() -> std::sync::MutexGuard<'static, HashMap<String, String>> {
    WAITING.lock().unwrap_or_else(|e| e.into_inner())
}

/// Whether `agent_id`'s sessions resume on their own once its limit resets. On unless turned off.
pub(crate) fn auto_resume(conn: &Connection, agent_id: &str) -> bool {
    conn.query_row(
        "SELECT auto_resume FROM agent_settings WHERE agent_id = ?1",
        params![agent_id],
        |row| row.get(0),
    )
    .optional()
    .ok()
    .flatten()
    .unwrap_or(true)
}

/// Turning it off drops the sessions already waiting, so none is prompted or kept alive for it.
pub(crate) fn set_auto_resume(conn: &Connection, agent_id: &str, on: bool) -> Result<(), String> {
    conn.execute(
        "INSERT INTO agent_settings (agent_id, auto_resume) VALUES (?1, ?2)
         ON CONFLICT (agent_id) DO UPDATE SET auto_resume = excluded.auto_resume",
        params![agent_id, on],
    )
    .map_err(|e| format!("cannot save auto-resume: {e}"))?;
    if !on {
        waiting().retain(|_, agent| agent != agent_id);
    }
    Ok(())
}

/// A session's turn was refused: prompt it again once the gate opens, if its agent says so.
pub(crate) fn wait(conn: &Connection, session_id: &str, agent_id: &str) {
    if auto_resume(conn, agent_id) {
        waiting().insert(session_id.to_string(), agent_id.to_string());
    }
}

/// A prompt started, by the user or by [`take_due`]'s caller: nothing is owed any more.
pub(crate) fn forget(session_id: &str) {
    waiting().remove(session_id);
}

/// Whether the session waits on its gate, which keeps the idle sweep off it.
pub(crate) fn is_waiting(session_id: &str) -> bool {
    waiting().contains_key(session_id)
}

/// The waiting sessions whose agent's gate is open, taken off the list. A refusal of the prompt
/// they are sent puts them back.
pub(crate) fn take_due(conn: &Connection, now: DateTime<Utc>) -> Vec<String> {
    let mut waiting = waiting();
    let due: Vec<String> = waiting
        .iter()
        .filter(|(_, agent)| closed_until(conn, agent, now).is_none())
        .map(|(session, _)| session.clone())
        .collect();
    for session in &due {
        waiting.remove(session);
    }
    due
}

/// `AgentAutoResume`: read the switch, or set it when the request carries a value.
pub(crate) fn answer_auto_resume(
    conn: &Connection,
    request: maestro_protocol::AgentAutoResumeRequest,
) -> Result<maestro_protocol::ServerResponse, String> {
    if let Some(on) = request.enabled {
        set_auto_resume(conn, &request.agent_id, on)?;
    }
    Ok(maestro_protocol::ServerResponse::AgentAutoResumeOk(
        auto_resume(conn, &request.agent_id),
    ))
}

/// `OpenAgentGate`: Try now. The drain starts the agent's waiting tasks.
pub(crate) async fn answer_open(
    store: &crate::project_store::Store,
    agent_id: &str,
) -> maestro_protocol::ServerResponse {
    match open(&*store.lock().await, agent_id) {
        Ok(()) => {
            crate::scheduler::request_all();
            maestro_protocol::ServerResponse::OpenAgentGateOk
        }
        Err(e) => crate::helpers::error_response(e),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::turn::TurnFacts;

    fn at(s: &str) -> DateTime<Utc> {
        parse(s).unwrap()
    }

    fn refused(reading: Option<PlanReading>) -> TurnFacts {
        TurnFacts {
            usage_limited: true,
            plan_reading: reading,
            ..Default::default()
        }
    }

    #[test]
    fn a_reading_names_the_spent_window_that_resets_last() {
        let update = serde_json::json!({
            "sessionUpdate": "usage_update",
            "_meta": {"_claude/rateLimit": {
                "status": "rejected", "rateLimitType": "five_hour", "resetsAt": 1000,
                "unifiedWindows": {
                    "five_hour": {"utilization": 1.0, "resetsAt": 1000},
                    "seven_day": {"utilization": 1.0, "resetsAt": 9000.0}
                }
            }}
        });
        let read = reading(&update).unwrap();
        assert_eq!(read.resets_at, Some(9000));
        assert_eq!(read.window.as_deref(), Some("seven_day"));
        assert!(is_refusal(&update));
        let mut paid = update.clone();
        paid["_meta"]["_claude/rateLimit"]["isUsingOverage"] = true.into();
        assert!(!is_refusal(&paid), "extra usage pays for it");
        let warning = serde_json::json!({"_meta": {"_claude/rateLimit": {
            "status": "allowed_warning", "resetsAt": 1000,
            "unifiedWindows": {"five_hour": {"utilization": 0.9, "resetsAt": 1000}}
        }}});
        assert_eq!(reading(&warning).unwrap().resets_at, None);
        assert!(!is_refusal(&warning));
        assert_eq!(reading(&serde_json::json!({"used": 1})), None);
    }

    #[test]
    fn a_refused_session_is_due_once_its_gate_opens_unless_the_switch_is_off() {
        let conn = crate::project_store::open_in_memory();
        let now = at("2026-10-13T12:00:00Z");
        let agent = "gate-test-resume";
        assert!(auto_resume(&conn, agent), "on by default");

        turn_ended(&conn, agent, None, &refused(None), "error", now);
        wait(&conn, "resume-1", agent);
        assert!(is_waiting("resume-1"));
        assert!(take_due(&conn, now).iter().all(|s| s != "resume-1"));
        let later = now + Duration::minutes(6);
        assert!(take_due(&conn, later).contains(&"resume-1".to_string()));
        assert!(!is_waiting("resume-1"), "taken once");

        // A prompt the user sends first owes nothing more.
        wait(&conn, "resume-2", agent);
        forget("resume-2");
        assert!(!is_waiting("resume-2"));

        // Turning it off drops a waiting session, and keeps new ones from waiting.
        wait(&conn, "resume-3", agent);
        set_auto_resume(&conn, agent, false).unwrap();
        assert!(!is_waiting("resume-3"));
        wait(&conn, "resume-4", agent);
        assert!(!is_waiting("resume-4"));
        assert!(!auto_resume(&conn, agent));
    }

    #[test]
    fn a_limit_is_known_by_claudes_error_kind_or_its_words() {
        let kind = serde_json::json!({"errorKind": "rate_limit"});
        assert!(is_limit(Some(&kind), "Internal error"));
        assert!(is_limit(
            None,
            "Internal error: You've hit your limit · resets 8pm"
        ));
        assert!(is_limit(None, "HTTP 429 Too Many Requests"));
        assert!(is_limit(None, "Quota exceeded for this account"));
        assert!(!is_limit(None, "failed at line 4290"));
        let other = serde_json::json!({"errorKind": "server_error"});
        assert!(!is_limit(Some(&other), "Internal error"));
    }

    #[test]
    fn the_gate_waits_for_the_reading_or_backs_off_and_a_normal_turn_opens_it() {
        let conn = crate::project_store::open_in_memory();
        let now = at("2026-10-13T12:00:00Z");
        let agent = "gate-test-backoff";

        // No reading: 5 minutes, then 15 once the first has passed and the next turn is refused.
        assert_eq!(
            turn_ended(&conn, agent, None, &refused(None), "error", now),
            Some(now + Duration::minutes(5))
        );
        assert!(closed_until(&conn, agent, now).is_some());
        // A second session refused while the gate is closed is the same limit.
        assert_eq!(
            turn_ended(
                &conn,
                agent,
                None,
                &refused(None),
                "error",
                now + Duration::minutes(1)
            ),
            Some(now + Duration::minutes(5))
        );
        let later = now + Duration::minutes(6);
        assert_eq!(closed_until(&conn, agent, later), None);
        assert_eq!(
            turn_ended(&conn, agent, None, &refused(None), "error", later),
            Some(later + Duration::minutes(15))
        );

        // A turn that ends normally opens it and starts the backoff over.
        turn_ended(&conn, agent, None, &TurnFacts::default(), "end_turn", later);
        assert_eq!(closed_until(&conn, agent, later), None);
        assert_eq!(
            turn_ended(&conn, agent, None, &refused(None), "error", later),
            Some(later + Duration::minutes(5))
        );
        open(&conn, agent).unwrap();

        // A reading from an earlier turn of any session says when.
        let reset = at("2026-10-13T20:00:00Z");
        let earlier = TurnFacts {
            plan_reading: Some(PlanReading {
                resets_at: Some(reset.timestamp()),
                window: Some("five_hour".to_string()),
            }),
            ..Default::default()
        };
        turn_ended(&conn, agent, None, &earlier, "end_turn", now);
        assert_eq!(closed_until(&conn, agent, now), None);
        assert_eq!(
            turn_ended(&conn, agent, None, &refused(None), "error", now),
            Some(reset)
        );
        let gates: (String, String) = conn
            .query_row(
                "SELECT reason, resume_at FROM agent_gates WHERE agent_id = ?1",
                [agent],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(gates.0, "five_hour");
    }
}
