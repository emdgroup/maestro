//! What the Bots dashboard shows for this machine, and Home's line about bots. Phase 3b of
//! `docs/bots-plan.md`.
//!
//! Read from both stores in turn, never holding both locks: bots, their automations, runs and
//! suggestions from `automations.db`; asks, tasks and usage from `projects.db`; and today's
//! remembered lines from each bot's home.

use std::collections::HashMap;
use std::path::Path;
use std::time::SystemTime;

use chrono::{DateTime, Duration, Local, Utc};
use maestro_protocol::{Bot, BotEvent, BotEventKind, BotGlance, BotTask, BotsSummary};
use rusqlite::Connection;

use crate::automations::{row_to_automation, with_next_due};
use crate::project_path::canonical_project_path;

const DAYS: usize = 7;

fn fail(e: rusqlite::Error) -> String {
    format!("cannot read the bots: {e}")
}

/// Every bot on this machine, by name.
pub fn all_bots(conn: &Connection) -> Result<Vec<Bot>, String> {
    let mut statement = conn
        .prepare("SELECT * FROM bots ORDER BY name COLLATE NOCASE")
        .map_err(fail)?;
    let rows = statement
        .query_map([], crate::bots::row_to_bot)
        .map_err(fail)?;
    rows.collect::<Result<_, _>>().map_err(fail)
}

/// The bots' open suggestions.
pub fn open_suggestions(conn: &Connection) -> Result<u32, String> {
    conn.query_row(
        "SELECT COUNT(*) FROM suggestions WHERE state = 'open'",
        [],
        |row| row.get(0),
    )
    .map_err(fail)
}

/// The bots' questions nobody has answered or dismissed.
pub fn open_questions(conn: &Connection) -> Result<u32, String> {
    conn.query_row(
        "SELECT COUNT(*) FROM asks WHERE answered_at IS NULL AND bot_id IS NOT NULL",
        [],
        |row| row.get(0),
    )
    .map_err(fail)
}

fn parse(stamp: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(stamp)
        .ok()
        .map(|time| time.with_timezone(&Utc))
}

/// The bots, their glance but for cost, their open suggestions and today's runs.
pub fn from_automations(
    conn: &Connection,
    summary: &mut BotsSummary,
    midnight: DateTime<Utc>,
) -> Result<(), String> {
    let mut statement = conn
        // What the bot runs on a schedule. The tidy-up is upkeep, shown in Today as what it
        // changed; a wake is never scheduled, and always on.
        .prepare(
            "SELECT * FROM automations
              WHERE bot_id IS NOT NULL AND (kind IS NULL OR kind = 'look_around')",
        )
        .map_err(fail)?;
    let automations = statement
        .query_map([], row_to_automation)
        .map_err(fail)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(fail)?;
    let automations = with_next_due(automations);

    let mut statement = conn
        .prepare(
            "SELECT run_id, COUNT(*) FROM suggestions WHERE run_id IS NOT NULL GROUP BY run_id",
        )
        .map_err(fail)?;
    let suggested: HashMap<String, u32> = statement
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
        .map_err(fail)?
        .collect::<Result<_, _>>()
        .map_err(fail)?;

    // Newest first, so the first run seen of a bot is its last.
    let mut statement = conn
        .prepare(
            "SELECT r.id, a.bot_id, a.kind, r.automation_name, r.ordinal, r.status, r.started_at,
                    r.payload, r.origin
               FROM runs r JOIN automations a ON a.id = r.automation_id
              WHERE a.bot_id IS NOT NULL AND a.kind IS NOT 'memory_tidy'
              ORDER BY r.started_at DESC",
        )
        .map_err(fail)?;
    let runs = statement
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, Option<String>>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, Option<i64>>(4)?,
                row.get::<_, String>(5)?,
                row.get::<_, String>(6)?,
                row.get::<_, Option<String>>(7)?,
                row.get::<_, Option<String>>(8)?,
            ))
        })
        .map_err(fail)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(fail)?;

    for bot in all_bots(conn)? {
        let own: Vec<_> = automations
            .iter()
            .filter(|a| a.bot_id.as_deref() == Some(bot.id.as_str()))
            .collect();
        let next = |look_around: bool| {
            own.iter()
                .filter(|a| !look_around || a.kind == maestro_protocol::AutomationKind::LookAround)
                .filter_map(|a| a.next_due_at.clone())
                .min()
        };
        summary.bots.push(BotGlance {
            running_since: runs
                .iter()
                .find(|run| run.1 == bot.id && run.5 == "running")
                .map(|run| run.6.clone()),
            last_run_at: runs
                .iter()
                .find(|run| run.1 == bot.id && run.5 != "gated")
                .map(|run| run.6.clone()),
            next_run_at: next(false),
            next_look_around_at: next(true),
            paused: !own.is_empty() && own.iter().all(|a| !a.enabled),
            cost: vec![0.0; DAYS],
            bot,
        });
    }

    summary.runs = runs
        .iter()
        .map(|run| (run.0.clone(), format!("{} #{}", run.3, run.4.unwrap_or(1))))
        .collect();
    for (id, bot_id, kind, name, ordinal, status, started_at, payload, origin) in &runs {
        if parse(started_at).is_none_or(|at| at < midnight) {
            break;
        }
        // A wake still waiting on its agent's gate has not happened yet, and a hand-off's run is
        // the hand-off's line below.
        if status == "gated" || origin.as_deref() == Some("handoff") {
            continue;
        }
        summary
            .today
            .push(if kind.as_deref() == Some("look_around") {
                BotEvent {
                    at: started_at.clone(),
                    bot_id: bot_id.clone(),
                    kind: BotEventKind::LookedAround,
                    label: String::new(),
                    count: suggested.get(id).copied().unwrap_or(0),
                }
            } else if kind.as_deref() == Some("wake") {
                BotEvent {
                    at: started_at.clone(),
                    bot_id: bot_id.clone(),
                    kind: BotEventKind::Woke,
                    label: payload
                        .as_deref()
                        .unwrap_or_default()
                        .replace("<note>", "")
                        .trim()
                        .lines()
                        .next()
                        .unwrap_or_default()
                        .replace("</note>", ""),
                    count: 0,
                }
            } else {
                BotEvent {
                    at: started_at.clone(),
                    bot_id: bot_id.clone(),
                    kind: BotEventKind::RunStarted,
                    label: format!("{name} #{}", ordinal.unwrap_or(1)),
                    count: 0,
                }
            });
    }

    handed_off(conn, summary, midnight)?;

    let mut statement = conn
        .prepare("SELECT * FROM suggestions WHERE state = 'open' ORDER BY id DESC")
        .map_err(fail)?;
    summary.suggestions = statement
        .query_map([], crate::look_around::from_row)
        .map_err(fail)?
        .collect::<Result<_, _>>()
        .map_err(fail)?;
    Ok(())
}

/// Today's hand-offs: from a bot, on the sender's line, `→ Notes: draft notes · replied`; from
/// the user, on the receiver's.
fn handed_off(
    conn: &Connection,
    summary: &mut BotsSummary,
    midnight: DateTime<Utc>,
) -> Result<(), String> {
    let mut statement = conn
        .prepare(
            "SELECT h.created_at, h.bot_id, h.from_bot_id, b.name, h.brief, h.status
               FROM handoffs h JOIN bots b ON b.id = h.bot_id
              WHERE h.created_at >= ?1 ORDER BY h.created_at DESC",
        )
        .map_err(fail)?;
    let rows = statement
        .query_map([midnight.to_rfc3339()], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, Option<String>>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, String>(5)?,
            ))
        })
        .map_err(fail)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(fail)?;
    for (at, bot_id, from_bot_id, to_name, brief, status) in rows {
        let brief: String = brief
            .lines()
            .next()
            .unwrap_or_default()
            .chars()
            .take(80)
            .collect();
        let (bot_id, label) = match from_bot_id {
            Some(from) => (from, format!("\u{2192} {to_name}: {brief} \u{b7} {status}")),
            None => (
                bot_id,
                format!("took work from you: {brief} \u{b7} {status}"),
            ),
        };
        summary.today.push(BotEvent {
            at,
            bot_id,
            kind: BotEventKind::HandedOff,
            label,
            count: 0,
        });
    }
    Ok(())
}

/// The bots' open asks, the tasks they started, their cost per day and today's questions.
pub fn from_projects(
    conn: &Connection,
    summary: &mut BotsSummary,
    now: DateTime<Local>,
) -> Result<(), String> {
    let midnight = midnight(now);
    let mut statement = conn
        .prepare(
            "SELECT * FROM asks WHERE bot_id IS NOT NULL AND (answered_at IS NULL OR created_at >= ?1)
              ORDER BY id DESC",
        )
        .map_err(fail)?;
    let asks = statement
        .query_map(
            [(midnight - Duration::days(1)).to_rfc3339()],
            crate::asks::from_row,
        )
        .map_err(fail)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(fail)?;
    for ask in asks {
        if parse(&ask.created_at).is_some_and(|at| at >= midnight) {
            summary.today.push(BotEvent {
                at: ask.created_at.clone(),
                bot_id: ask.bot_id.clone().unwrap_or_default(),
                kind: BotEventKind::Asked,
                label: ask
                    .questions
                    .first()
                    .map(|q| q.prompt.clone())
                    .unwrap_or_default(),
                count: 0,
            });
        }
        if ask.answered_at.is_none() {
            summary.asks.push(ask);
        }
    }

    let mut statement = conn
        .prepare(
            "SELECT project_path, id, title, bot_id, status, phase, phase_status, ball,
                    pull_request_number, pull_request_ci FROM tasks
              WHERE bot_id IS NOT NULL AND archived_at IS NULL
                AND status NOT IN ('Done', 'Cancelled')
              ORDER BY project_path, id",
        )
        .map_err(fail)?;
    summary.tasks = statement
        .query_map([], |row| {
            // The columns hold each enum's serde name.
            fn named<T: serde::de::DeserializeOwned>(name: Option<String>) -> Option<T> {
                serde_json::from_value(serde_json::Value::String(name?)).ok()
            }
            Ok(BotTask {
                project_path: row.get(0)?,
                id: row.get(1)?,
                title: row.get(2)?,
                bot_id: row.get(3)?,
                status: named(row.get(4)?).unwrap_or(maestro_protocol::TaskStatus::Queue),
                phase: named(row.get(5)?),
                phase_status: named(row.get(6)?),
                ball: named(row.get(7)?),
                pull_request_number: row.get(8)?,
                pull_request_ci: named(row.get(9)?),
            })
        })
        .map_err(fail)?
        .collect::<Result<_, _>>()
        .map_err(fail)?;

    let days: Vec<String> = (0..DAYS)
        .rev()
        .map(|back| (now.date_naive() - Duration::days(back as i64)).to_string())
        .collect();
    let mut statement = conn
        .prepare(
            "SELECT s.bot_id, date(u.started_at, 'localtime') AS day, SUM(u.cost_amount)
               FROM usage_turns u
               JOIN sessions s ON s.agent_id = u.agent_id AND s.acp_session_id = u.acp_session_id
              WHERE s.bot_id IS NOT NULL AND u.cost_amount IS NOT NULL AND day >= ?1
              GROUP BY s.bot_id, day",
        )
        .map_err(fail)?;
    let rows = statement
        .query_map([&days[0]], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, f64>(2)?,
            ))
        })
        .map_err(fail)?;
    for row in rows {
        let (bot_id, day, cost) = row.map_err(fail)?;
        let glance = summary.bots.iter_mut().find(|g| g.bot.id == bot_id);
        if let (Some(glance), Some(index)) = (glance, days.iter().position(|d| *d == day)) {
            glance.cost[index] += cost;
        }
    }
    Ok(())
}

pub fn midnight(now: DateTime<Local>) -> DateTime<Utc> {
    now.date_naive()
        .and_hms_opt(0, 0, 0)
        .and_then(|naive| naive.and_local_timezone(Local).earliest())
        .map_or_else(|| now.with_timezone(&Utc), |at| at.with_timezone(&Utc))
}

/// Each bot's tidy-up today, and the lines it remembered today, by the date `remember` writes
/// on them, at the time the last file holding one was written.
pub fn remembered(summary: &mut BotsSummary, today: &str, midnight: DateTime<Utc>) {
    let prefix = format!("- {today} · ");
    for glance in &summary.bots {
        let home = crate::bots::home(&glance.bot.project_path, &glance.bot.slug);
        let topics = std::fs::read_dir(home.join("memory"))
            .into_iter()
            .flatten()
            .flatten()
            .map(|entry| entry.path());
        let mut count = 0;
        let mut last: Option<SystemTime> = None;
        for path in std::iter::once(home.join("MEMORY.md")).chain(topics) {
            let lines = lines_dated(&path, &prefix);
            if lines > 0 {
                count += lines;
                let written = std::fs::metadata(&path).and_then(|m| m.modified()).ok();
                last = last.max(written);
            }
        }
        if let Some(tidy) = crate::memory_tidy::last(&home).filter(|t| !t.undone) {
            if parse(&tidy.at).is_some_and(|at| at >= midnight) {
                summary.today.push(BotEvent {
                    at: tidy.at.clone(),
                    bot_id: glance.bot.id.clone(),
                    kind: BotEventKind::TidiedMemory,
                    label: crate::memory_tidy::delta(&tidy),
                    count: 0,
                });
            }
        }
        if count > 0 {
            summary.today.push(BotEvent {
                at: DateTime::<Utc>::from(last.unwrap_or_else(SystemTime::now)).to_rfc3339(),
                bot_id: glance.bot.id.clone(),
                kind: BotEventKind::Remembered,
                label: String::new(),
                count,
            });
        }
    }
}

fn lines_dated(path: &Path, prefix: &str) -> u32 {
    std::fs::read_to_string(path)
        .unwrap_or_default()
        .lines()
        .filter(|line| line.starts_with(prefix))
        .count() as u32
}

/// Every project path as the client sent it, where one canonicalizes to it, and today newest
/// first.
pub fn finish(summary: &mut BotsSummary, sent: &[String]) {
    let sent: HashMap<String, &String> = sent
        .iter()
        .map(|path| (canonical_project_path(path), path))
        .collect();
    let asked: Vec<&String> = summary
        .asks
        .iter()
        .filter_map(|a| a.run_id.as_ref())
        .collect();
    summary.runs.retain(|id, _| asked.contains(&id));
    let as_sent = |path: &mut String| {
        if let Some(sent) = sent.get(path.as_str()) {
            *path = (*sent).clone();
        }
    };
    summary
        .bots
        .iter_mut()
        .for_each(|g| as_sent(&mut g.bot.project_path));
    summary
        .asks
        .iter_mut()
        .for_each(|a| as_sent(&mut a.project_path));
    summary
        .suggestions
        .iter_mut()
        .for_each(|s| as_sent(&mut s.project_path));
    summary
        .tasks
        .iter_mut()
        .for_each(|t| as_sent(&mut t.project_path));
    summary
        .today
        .sort_by_key(|event| std::cmp::Reverse(parse(&event.at)));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gathers_a_bot_from_both_stores_and_its_home() {
        let project = tempfile::tempdir().unwrap();
        let path = canonical_project_path(&project.path().to_string_lossy());
        let now = Local::now();
        let today = now.format("%Y-%m-%d").to_string();
        let stamp = Utc::now().to_rfc3339();
        let old = (Utc::now() - Duration::days(30)).to_rfc3339();

        let dir = tempfile::tempdir().unwrap();
        let automations = crate::automations::open(dir.path()).unwrap();
        automations
            .execute_batch(&format!(
                "INSERT INTO projects (path, created_at) VALUES ('{path}', 'now');
                 INSERT INTO bots (id, project_path, slug, name, purpose, mascot, agent_id,
                                   created_at, updated_at)
                 VALUES ('b', '{path}', 'scout', 'Scout', 'CI', 'm', 'claude', 'now', 'now');
                 INSERT INTO automations (id, project_path, name, prompt, agent_id, timezone,
                                          enabled, workspace, created_at, updated_at, bot_id, kind)
                 VALUES ('la', '{path}', 'Look', 'go', 'claude', 'UTC', 0, '{{}}', 'now', 'now',
                         'b', 'look_around');
                 INSERT INTO runs (id, automation_id, project_path, automation_name, status,
                                   scheduled, started_at)
                 VALUES ('r1', 'la', '{path}', 'Look', 'succeeded', 1, '{stamp}'),
                        ('r0', 'la', '{path}', 'Look', 'succeeded', 1, '{old}');
                 INSERT INTO suggestions (bot_id, project_path, run_id, title, why, ask, created_at)
                 VALUES ('b', '{path}', 'r1', 'Do it', 'why', 'ask', 'now'),
                        ('b', '{path}', 'r1', 'And this', 'why', 'ask', 'now');"
            ))
            .unwrap();

        let projects = crate::project_store::open_in_memory();
        projects
            .execute_batch(&format!(
                "INSERT INTO sessions (agent_id, acp_session_id, project_path, cwd, created_at,
                                       bot_id)
                 VALUES ('claude', 's1', '{path}', '{path}', 'now', 'b');
                 INSERT INTO usage_turns (agent_id, acp_session_id, project_path, started_at,
                                          ended_at, stop_reason, cost_amount)
                 VALUES ('claude', 's1', '{path}', '{stamp}', '{stamp}', 'end_turn', 0.5),
                        ('claude', 's1', '{path}', '{stamp}', '{stamp}', 'end_turn', 0.25),
                        ('claude', 's1', '{path}', '{old}', '{old}', 'end_turn', 9);
                 INSERT INTO asks (project_path, session_id, bot_id, payload, created_at)
                 VALUES ('{path}', 's1', 'b',
                         '{{\"questions\":[{{\"prompt\":\"Which?\",\"options\":[]}}]}}', '{stamp}');
                 INSERT INTO tasks (project_path, id, title, base_branch, status, ball, created_at,
                                    updated_at, bot_id)
                 VALUES ('{path}', 1, 'Fix CI', 'main', 'Review', 'None', 'now', 'now', 'b'),
                        ('{path}', 2, 'Done one', 'main', 'Done', 'None', 'now', 'now', 'b');"
            ))
            .unwrap();

        let home = crate::bots::home(&path, "scout");
        std::fs::create_dir_all(&home).unwrap();
        std::fs::write(
            home.join("MEMORY.md"),
            format!("- 2020-01-01 · old · x\n- {today} · new · run Look #1\n"),
        )
        .unwrap();

        let mut summary = BotsSummary::default();
        from_automations(&automations, &mut summary, midnight(now)).unwrap();
        from_projects(&projects, &mut summary, now).unwrap();
        remembered(&mut summary, &today, midnight(now));
        finish(&mut summary, &[]);

        let glance = &summary.bots[0];
        assert!(glance.paused);
        assert_eq!(glance.last_run_at.as_deref(), Some(stamp.as_str()));
        assert_eq!(glance.cost[DAYS - 1], 0.75);
        assert_eq!(glance.cost[..DAYS - 1].iter().sum::<f64>(), 0.0);
        assert_eq!(summary.asks.len(), 1);
        assert_eq!(summary.suggestions.len(), 2);
        assert_eq!(
            summary.tasks.iter().map(|t| t.id).collect::<Vec<_>>(),
            vec![1]
        );
        let mut kinds: Vec<_> = summary
            .today
            .iter()
            .map(|e| (e.kind, e.count, e.label.as_str()))
            .collect();
        kinds.sort_by_key(|k| format!("{:?}", k.0));
        assert_eq!(
            kinds,
            vec![
                (BotEventKind::Asked, 0, "Which?"),
                (BotEventKind::LookedAround, 2, ""),
                (BotEventKind::Remembered, 1, ""),
            ]
        );
    }
}
