//! Bots: rows in `automations.db` beside the automations they own, and a home on disk in the
//! project, `.maestro/bots/<slug>/`. See phase 0 of `docs/bots-plan.md`.
//!
//! The row is what lists and settings read. The home holds what the agent reads: `SOUL.md`, which
//! the user edits, and `MEMORY.md`, which the bot keeps with `remember` and `forget`
//! (`crate::bot_memory`).

use std::path::{Path, PathBuf};

use chrono::Utc;
use maestro_protocol::Bot;
use rusqlite::{params, Connection, OptionalExtension};

/// The `automations.db` step that adds bots, what an automation is for, and the suggestions.
pub const V2_BOTS: &str = "
CREATE TABLE bots (
    id              TEXT PRIMARY KEY,
    project_path    TEXT NOT NULL REFERENCES projects(path) ON DELETE CASCADE,
    -- Names the bot's home. Written once: a rename must not move a folder a session is reading.
    slug            TEXT NOT NULL,
    name            TEXT NOT NULL,
    purpose         TEXT NOT NULL,
    mascot          TEXT NOT NULL,
    color           TEXT NOT NULL,
    agent_id        TEXT NOT NULL,
    model           TEXT,
    permission_mode TEXT,
    effort          TEXT,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL,
    UNIQUE (project_path, slug)
);

-- Kept automations of a deleted bot become plain ones.
ALTER TABLE automations ADD COLUMN bot_id TEXT REFERENCES bots(id) ON DELETE SET NULL;

-- NULL for a plain automation, 'look_around' for a bot's look-around. See `crate::look_around`.
ALTER TABLE automations ADD COLUMN kind TEXT;
CREATE TABLE suggestions (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    bot_id       TEXT NOT NULL,
    project_path TEXT NOT NULL,
    run_id       TEXT,
    title        TEXT NOT NULL,
    why          TEXT NOT NULL,
    ask          TEXT NOT NULL,
    link         TEXT,
    created_at   TEXT NOT NULL,
    -- open, started, dismissed or retired.
    state        TEXT NOT NULL DEFAULT 'open',
    settled_at   TEXT,
    task_id      INTEGER
);
CREATE INDEX suggestions_by_project ON suggestions(project_path, state);
";

/// Where a bot keeps its soul and memory.
pub fn home(project_path: &str, slug: &str) -> PathBuf {
    Path::new(project_path)
        .join(".maestro")
        .join("bots")
        .join(slug)
}

pub(crate) fn row_to_bot(row: &rusqlite::Row<'_>) -> rusqlite::Result<Bot> {
    Ok(Bot {
        id: row.get("id")?,
        project_path: row.get("project_path")?,
        slug: row.get("slug")?,
        name: row.get("name")?,
        purpose: row.get("purpose")?,
        mascot: row.get("mascot")?,
        color: row.get("color")?,
        agent_id: row.get("agent_id")?,
        model: row.get("model")?,
        permission_mode: row.get("permission_mode")?,
        effort: row.get("effort")?,
        created_at: row.get("created_at")?,
    })
}

pub fn list(conn: &Connection, project_path: &str) -> Result<Vec<Bot>, String> {
    let mut statement = conn
        .prepare("SELECT * FROM bots WHERE project_path = ? ORDER BY name COLLATE NOCASE")
        .map_err(|e| e.to_string())?;
    let rows = statement
        .query_map([project_path], row_to_bot)
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<Bot>>>()
        .map_err(|e| e.to_string())
}

pub fn get(conn: &Connection, bot_id: &str) -> Result<Option<Bot>, String> {
    conn.query_row("SELECT * FROM bots WHERE id = ?", [bot_id], row_to_bot)
        .optional()
        .map_err(|e| e.to_string())
}

/// The bot a session starts or reloads as. `None`, said in a diagnostic, when it is gone or the
/// store is: the session then runs as itself rather than not at all.
pub async fn for_session(
    store: Option<&crate::automation_runner::Store>,
    bot_id: Option<&str>,
) -> Option<Bot> {
    let bot_id = bot_id?;
    let Some(store) = store else {
        crate::send_diag(
            "warn",
            format!("[bots] no store, so bot {bot_id} is not loaded"),
        );
        return None;
    };
    let found = get(&*store.lock().await, bot_id);
    match found {
        Ok(Some(bot)) => Some(bot),
        Ok(None) => {
            crate::send_diag("warn", format!("[bots] bot {bot_id} no longer exists"));
            None
        }
        Err(e) => {
            crate::send_diag("warn", format!("[bots] cannot read bot {bot_id}: {e}"));
            None
        }
    }
}

/// A slug for a new bot of this project, free among its bots.
fn free_slug(conn: &Connection, project_path: &str, name: &str) -> Result<String, String> {
    let base = if name.chars().any(|c| c.is_ascii_alphanumeric()) {
        crate::worktree::slugify(name)
    } else {
        "bot".to_string()
    };
    for n in 1.. {
        let slug = if n == 1 {
            base.clone()
        } else {
            format!("{base}-{n}")
        };
        let taken: bool = conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM bots WHERE project_path = ? AND slug = ?)",
                params![project_path, slug],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())?;
        if !taken {
            return Ok(slug);
        }
    }
    unreachable!("an unbounded range ends only by returning")
}

/// Make a new bot's home. A file already there is left as it is.
fn make_home(dir: &Path, bot: &Bot) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("cannot create {dir:?}: {e}"))?;
    let soul = format!("# {}\n\n{}\n", bot.name.trim(), bot.purpose.trim());
    for (file, contents) in [("SOUL.md", soul.as_str()), ("MEMORY.md", "")] {
        let path = dir.join(file);
        if !path.exists() {
            std::fs::write(&path, contents).map_err(|e| format!("cannot write {path:?}: {e}"))?;
        }
    }
    Ok(())
}

/// Create or replace one bot. The first save picks its slug and makes its home.
pub fn save(conn: &Connection, project_path: &str, bot: &Bot) -> Result<Bot, String> {
    if bot.name.trim().is_empty() {
        return Err("A bot needs a name".to_string());
    }
    if bot.agent_id.trim().is_empty() {
        return Err("A bot needs an agent".to_string());
    }
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "INSERT OR IGNORE INTO projects (path, created_at) VALUES (?, ?)",
        params![project_path, now],
    )
    .map_err(|e| format!("cannot record the project: {e}"))?;

    let existing = get(conn, &bot.id)?;
    let slug = match &existing {
        Some(existing) => existing.slug.clone(),
        None => {
            let slug = free_slug(conn, project_path, &bot.name)?;
            make_home(&home(project_path, &slug), bot)?;
            slug
        }
    };
    conn.execute(
        // `slug` and `created_at` are absent from the update list: both are fixed at creation.
        "INSERT INTO bots (
            id, project_path, slug, name, purpose, mascot, color, agent_id,
            model, permission_mode, effort, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            purpose = excluded.purpose,
            mascot = excluded.mascot,
            color = excluded.color,
            agent_id = excluded.agent_id,
            model = excluded.model,
            permission_mode = excluded.permission_mode,
            effort = excluded.effort,
            updated_at = excluded.updated_at",
        params![
            bot.id,
            project_path,
            slug,
            bot.name.trim(),
            bot.purpose.trim(),
            bot.mascot,
            bot.color,
            bot.agent_id,
            bot.model,
            bot.permission_mode,
            bot.effort,
            now,
            now,
        ],
    )
    .map_err(|e| format!("cannot save the bot: {e}"))?;
    let saved = get(conn, &bot.id)?.ok_or("the bot vanished as it was written")?;
    if existing.is_none() {
        crate::memory_tidy::ensure(conn, &saved)?;
        crate::bot_wake::ensure(conn, &saved)?;
    }
    Ok(saved)
}

/// Delete a bot, its home, and its automations or only their link to it.
///
/// The home goes first: a folder that cannot be removed (a file held open on Windows) leaves the
/// bot whole, so trying again is all it takes.
pub fn delete(conn: &Connection, bot_id: &str, delete_automations: bool) -> Result<(), String> {
    let Some(bot) = get(conn, bot_id)? else {
        return Ok(());
    };
    let dir = home(&bot.project_path, &bot.slug);
    match std::fs::remove_dir_all(&dir) {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(format!("cannot remove {dir:?}: {e}")),
    }
    // The look-around and the tidy-up go with the bot either way: they are the bot's, not the
    // user's.
    let ids: Vec<String> = conn
        .prepare("SELECT id FROM automations WHERE bot_id = ?1 AND (?2 OR kind IS NOT NULL)")
        .and_then(|mut statement| {
            statement
                .query_map(params![bot_id, delete_automations], |row| row.get(0))?
                .collect()
        })
        .map_err(|e| e.to_string())?;
    for id in ids {
        crate::automations::delete(conn, &id)?;
    }
    // Automations the user keeps become their own, and so do their runs. The rest of the bot's runs
    // keep its id, so they stay out of the Automations page's history.
    conn.execute(
        "UPDATE runs SET bot_id = NULL WHERE automation_id IN
            (SELECT id FROM automations WHERE bot_id = ?)",
        [bot_id],
    )
    .map_err(|e| format!("cannot release the bot's runs: {e}"))?;
    crate::look_around::delete_for_bot(conn, bot_id)?;
    conn.execute("DELETE FROM bots WHERE id = ?", [bot_id])
        .map(|_| ())
        .map_err(|e| format!("cannot delete the bot: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use maestro_protocol::{Automation, AutomationWorkspace, RunTrigger};

    fn bot(id: &str, project_path: &str, name: &str) -> Bot {
        Bot {
            id: id.to_string(),
            project_path: project_path.to_string(),
            slug: String::new(),
            name: name.to_string(),
            purpose: "Triages new issues".to_string(),
            mascot: "face".to_string(),
            color: "c1".to_string(),
            agent_id: "claude".to_string(),
            model: None,
            permission_mode: None,
            effort: None,
            created_at: String::new(),
        }
    }

    fn automation(id: &str, project_path: &str, bot_id: Option<&str>) -> Automation {
        Automation {
            id: id.to_string(),
            project_path: project_path.to_string(),
            name: format!("Automation {id}"),
            prompt: "do the thing".to_string(),
            agent_id: "claude".to_string(),
            cron: None,
            timezone: "UTC".to_string(),
            enabled: true,
            model: None,
            permission_mode: None,
            effort: None,
            workspace: AutomationWorkspace::Repository,
            next_due_at: None,
            webhook_enabled: false,
            webhook_overlap: Default::default(),
            webhook_secret: None,
            bot_id: bot_id.map(str::to_string),
            kind: Default::default(),
            check: None,
        }
    }

    fn setup() -> (tempfile::TempDir, Connection, String) {
        let dir = tempfile::tempdir().expect("temp dir");
        let conn = crate::automations::open(dir.path()).expect("store");
        let project = dir.path().join("project");
        std::fs::create_dir(&project).expect("project dir");
        let project = project.to_string_lossy().into_owned();
        (dir, conn, project)
    }

    #[test]
    fn first_save_makes_the_home_and_a_rename_keeps_it() {
        let (_dir, conn, project) = setup();
        let saved = save(&conn, &project, &bot("a", &project, "Scout")).expect("save");
        assert_eq!(saved.slug, "scout");
        let dir = home(&project, "scout");
        let soul = std::fs::read_to_string(dir.join("SOUL.md")).expect("soul");
        assert_eq!(soul, "# Scout\n\nTriages new issues\n");
        assert_eq!(std::fs::read_to_string(dir.join("MEMORY.md")).unwrap(), "");

        std::fs::write(dir.join("SOUL.md"), "edited").unwrap();
        let renamed = save(&conn, &project, &bot("a", &project, "Watcher")).expect("rename");
        assert_eq!(
            (renamed.name.as_str(), renamed.slug.as_str()),
            ("Watcher", "scout")
        );
        assert_eq!(saved.created_at, renamed.created_at);
        assert_eq!(
            std::fs::read_to_string(dir.join("SOUL.md")).unwrap(),
            "edited"
        );
        assert_eq!(list(&conn, &project).unwrap().len(), 1);
        let tidy = crate::automations::get(&conn, "memory-tidy-a")
            .unwrap()
            .expect("tidy-up");
        assert_eq!(
            (tidy.kind, tidy.enabled, tidy.cron.as_deref()),
            (
                maestro_protocol::AutomationKind::MemoryTidy,
                true,
                Some("0 3 * * *")
            )
        );
    }

    #[test]
    fn a_taken_slug_gets_a_number_and_needs_a_name() {
        let (_dir, conn, project) = setup();
        save(&conn, &project, &bot("a", &project, "Scout")).unwrap();
        let second = save(&conn, &project, &bot("b", &project, "scout!")).unwrap();
        assert_eq!(second.slug, "scout-2");
        assert_eq!(
            save(&conn, &project, &bot("c", &project, "日本"))
                .unwrap()
                .slug,
            "bot"
        );
        assert!(save(&conn, &project, &bot("d", &project, "  ")).is_err());
    }

    #[test]
    fn deleting_keeps_or_deletes_its_automations_and_removes_its_home() {
        let (_dir, conn, project) = setup();
        for id in ["keep", "drop"] {
            save(&conn, &project, &bot(id, &project, id)).unwrap();
            crate::automations::save(&conn, &project, &automation(id, &project, Some(id))).unwrap();
        }
        crate::automations::save(&conn, &project, &automation("plain", &project, None)).unwrap();
        // A look-around goes with its bot even when the user's automations stay.
        let mut look = automation("look", &project, Some("keep"));
        look.kind = maestro_protocol::AutomationKind::LookAround;
        crate::automations::save(&conn, &project, &look).unwrap();
        // A run records its bot, so its history stays the bot's until the automation is the user's.
        let mut runs = Vec::new();
        for id in ["keep", "look", "drop"] {
            let automation = crate::automations::get(&conn, id).unwrap().unwrap();
            let run =
                crate::automations::start_run(&conn, &automation, RunTrigger::Manual).unwrap();
            assert_eq!(run.bot_id, automation.bot_id);
            runs.push(run.id);
        }

        delete(&conn, "keep", false).expect("delete, keeping automations");
        delete(&conn, "drop", true).expect("delete with automations");

        let left: Vec<(String, Option<String>)> = crate::automations::list(&conn, &project)
            .unwrap()
            .into_iter()
            .map(|a| (a.id, a.bot_id))
            .collect();
        assert_eq!(
            left,
            vec![("keep".to_string(), None), ("plain".to_string(), None)]
        );
        assert!(!home(&project, "keep").exists() && !home(&project, "drop").exists());
        assert!(list(&conn, &project).unwrap().is_empty());
        let run_bots: Vec<Option<String>> = runs
            .iter()
            .map(|id| {
                conn.query_row("SELECT bot_id FROM runs WHERE id = ?", [id], |row| {
                    row.get(0)
                })
                .unwrap()
            })
            .collect();
        assert_eq!(
            run_bots,
            vec![None, Some("keep".into()), Some("drop".into())]
        );
        delete(&conn, "gone", true).expect("an unknown bot is already deleted");
    }
}
