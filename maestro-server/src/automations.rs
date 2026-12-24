//! Where automations live, and what they have done.
//!
//! One SQLite file per daemon, beside its lock, holding every project on this machine rather than
//! one per checkout. That is the point: the clock has to fire for a project whose window nobody has
//! opened, so the store cannot be something only an open project brings with it.
//!
//! A project is keyed by its canonicalized path because that is the only name both sides agree on.
//! The app's own project ids are rows in the app's database, and for an SSH, WSL or container
//! project that database is not even on this machine.

use std::path::Path;
use std::str::FromStr;

use chrono::{DateTime, Utc};
use maestro_protocol::{
    Automation, AutomationKind, AutomationRun, AutomationRunStatus, AutomationWorkspace,
    RunRetention, RunTrigger, ServerRequest, ServerResponse, WebhookOverlap,
};
use rusqlite::{params, Connection, OptionalExtension};

use crate::project_path::canonical_project_path;

/// What every automation request answers with when the store could not be opened. Said plainly
/// rather than as an empty list, which would look like a project with no automations.
pub const UNAVAILABLE: &str =
    "The automation store could not be opened, so automations are unavailable on this machine";

/// Cap on what a run list hands back, whatever the client asks for.
const RUN_LIMIT: u32 = 200;

/// The schema every release shipped before the file kept a version. Idempotent, since a file from
/// then is at version 0 with some or all of it already there: see `add_late_columns`.
const V1_AUTOMATIONS: &str = "
CREATE TABLE IF NOT EXISTS projects (
    path       TEXT PRIMARY KEY,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS automations (
    id              TEXT PRIMARY KEY,
    project_path    TEXT NOT NULL REFERENCES projects(path) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    prompt          TEXT NOT NULL,
    agent_id        TEXT NOT NULL,
    cron            TEXT,
    timezone        TEXT NOT NULL,
    enabled         INTEGER NOT NULL,
    model           TEXT,
    permission_mode TEXT,
    effort          TEXT,
    workspace       TEXT NOT NULL,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL,
    last_fired_at   TEXT,
    -- What this automation's worktrees are named after. Written once and never rewritten, so
    -- renaming an automation leaves the directories its earlier runs made where they are.
    slug            TEXT,
    -- How many runs it has ever started, so a run keeps its number when earlier ones are deleted.
    runs_started    INTEGER,
    -- The webhook trigger. The secret is made by the server and never written by a client.
    webhook_enabled INTEGER NOT NULL DEFAULT 0,
    webhook_overlap TEXT,
    webhook_secret  TEXT
);

-- A project with no row here keeps RunRetention::default(). A row with both limits null keeps
-- everything, which is a choice the user made rather than the absence of one.
CREATE TABLE IF NOT EXISTS retention (
    project_path  TEXT PRIMARY KEY,
    keep_last     INTEGER,
    max_age_days  INTEGER
);

CREATE TABLE IF NOT EXISTS runs (
    id                TEXT PRIMARY KEY,
    automation_id     TEXT NOT NULL,
    project_path      TEXT NOT NULL,
    automation_name   TEXT NOT NULL,
    status            TEXT NOT NULL,
    scheduled         INTEGER NOT NULL,
    started_at        TEXT NOT NULL,
    finished_at       TEXT,
    session_id        TEXT,
    error             TEXT,
    -- What it takes to open this run again once its session has been closed. The session id above
    -- names a live session and stops meaning anything when the sweep takes it; these three are
    -- what `session/load` needs, and the run row is the only place they survive.
    agent_session_id  TEXT,
    agent_id          TEXT,
    cwd               TEXT,
    -- Whether that agent answers session/load. Known when the session was made and not after it
    -- is gone, which is exactly when a run needs to say whether it can be opened again.
    can_reload        INTEGER,
    -- The worktree this run made, while it is still on disk, and the branch to delete with it.
    -- Cleared on removal, so a value here means a directory somebody still has to deal with.
    worktree_path     TEXT,
    worktree_branch   TEXT,
    worktree_base     TEXT,
    -- Why it was kept. Null for a run that kept nothing, and for one still going.
    worktree_kept     TEXT,
    -- Which run of its automation this is, from 1. Null for runs recorded before numbering.
    ordinal           INTEGER,
    -- What the agent said last, the text after its final tool call. What a finished run is read by.
    result            TEXT,
    -- schedule, manual or webhook. Null on rows from before it, which `scheduled` then answers.
    origin            TEXT
);

CREATE INDEX IF NOT EXISTS runs_by_project ON runs(project_path, started_at DESC);
CREATE INDEX IF NOT EXISTS runs_by_session ON runs(session_id);

-- What each webhook request became, whether or not it started anything. `dedupe_key` is only set
-- for an authorized one, so a stranger cannot use it to suppress a real delivery.
CREATE TABLE IF NOT EXISTS deliveries (
    id             TEXT PRIMARY KEY,
    automation_id  TEXT NOT NULL,
    received_at    TEXT NOT NULL,
    status         INTEGER NOT NULL,
    outcome        TEXT NOT NULL,
    detail         TEXT,
    run_id         TEXT,
    dedupe_key     TEXT
);
CREATE INDEX IF NOT EXISTS deliveries_by_automation ON deliveries(automation_id, received_at DESC);

-- Deliveries waiting for the run ahead of them, in arrival order.
CREATE TABLE IF NOT EXISTS webhook_queue (
    seq            INTEGER PRIMARY KEY AUTOINCREMENT,
    automation_id  TEXT NOT NULL,
    delivery_id    TEXT NOT NULL,
    payload        TEXT NOT NULL
);

-- This machine's listener. One row, absent until changed from the defaults.
CREATE TABLE IF NOT EXISTS webhook_settings (
    id            INTEGER PRIMARY KEY CHECK (id = 1),
    port          INTEGER NOT NULL,
    bind_address  TEXT NOT NULL,
    public_url    TEXT
);
";

/// Append only: a step, once released, is never edited, and a new one goes on the end.
const MIGRATIONS: &[&str] = &[
    V1_AUTOMATIONS,
    crate::bots::V2_BOTS,
    V3_GATED_RUNS,
    V4_RUN_CHECKS,
    V5_RUN_BOTS,
    V6_PATROL_NAMES,
    crate::handoffs::V7_HANDOFFS,
    crate::handoffs::V8_HANDOFF_GUARDS,
    crate::bots::V9_BOT_TITLE,
    crate::handoffs::V10_HANDOFF_CONVERSATION,
];

/// A run can wait on its agent's usage-limit gate: `payload` is what it starts with when the gate
/// opens, and `gated_until` when that was expected.
const V3_GATED_RUNS: &str = "
ALTER TABLE runs ADD COLUMN payload TEXT;
ALTER TABLE runs ADD COLUMN gated_until TEXT;
";

/// A command run before each scheduled run decides whether it starts, and `check_last` is what it
/// printed the last time it started one, so the same output twice is nothing new.
const V4_RUN_CHECKS: &str = "
ALTER TABLE automations ADD COLUMN check_command TEXT;
ALTER TABLE automations ADD COLUMN check_last TEXT;
";

/// A run records its bot, so the bot's page and the Automations page can tell its runs apart
/// even after the automation is gone. Runs from before take their automation's bot.
const V5_RUN_BOTS: &str = "
ALTER TABLE runs ADD COLUMN bot_id TEXT;
UPDATE runs SET bot_id = (SELECT bot_id FROM automations WHERE automations.id = runs.automation_id);
";

/// The app calls a look-around a patrol, and names a new one "<bot> patrols". One saved before
/// that is renamed the same way, so the sessions it opens from now on say so too.
const V6_PATROL_NAMES: &str = "
UPDATE automations SET name = (SELECT name FROM bots WHERE bots.id = automations.bot_id) || ' patrols'
 WHERE kind = 'look_around' AND bot_id IN (SELECT id FROM bots);
";

/// Columns added to tables that already existed on machines that had run a daemon, before the file
/// kept a version. Each is nullable or defaulted, so a row from before them reads as it did.
const LATE_COLUMNS: &[(&str, &str, &str)] = &[
    ("runs", "agent_session_id", "TEXT"),
    ("runs", "agent_id", "TEXT"),
    ("runs", "cwd", "TEXT"),
    ("runs", "can_reload", "INTEGER"),
    ("runs", "worktree_path", "TEXT"),
    ("runs", "worktree_branch", "TEXT"),
    ("runs", "worktree_base", "TEXT"),
    ("runs", "worktree_kept", "TEXT"),
    ("runs", "ordinal", "INTEGER"),
    ("runs", "result", "TEXT"),
    ("runs", "origin", "TEXT"),
    ("automations", "slug", "TEXT"),
    ("automations", "runs_started", "INTEGER"),
    (
        "automations",
        "webhook_enabled",
        "INTEGER NOT NULL DEFAULT 0",
    ),
    ("automations", "webhook_overlap", "TEXT"),
    ("automations", "webhook_secret", "TEXT"),
];

/// The reply to an automation request that only reads or writes the store.
pub fn answer(conn: &Connection, request: ServerRequest) -> Result<ServerResponse, String> {
    use ServerRequest as Q;
    use ServerResponse as A;
    Ok(match request {
        Q::ListAutomations(r) => {
            let project_path = canonical_project_path(&r.project_path);
            A::ListAutomationsOk(maestro_protocol::ListAutomationsResponse {
                automations: list(conn, &project_path)?,
                server_timezone: server_timezone(),
                retention: retention(conn, &project_path)?,
            })
        }
        Q::SaveAutomation(r) => {
            // Canonicalized here rather than trusted from the client: this is the process on the
            // machine the path exists on, and every later lookup has to agree with this one.
            let project_path = canonical_project_path(&r.project_path);
            let mut automation = r.automation;
            automation.project_path = project_path.clone();
            A::SaveAutomationOk(save(conn, &project_path, &automation)?)
        }
        Q::DeleteAutomation(r) => {
            delete(conn, &r.automation_id)?;
            A::DeleteAutomationOk
        }
        Q::ListAutomationRuns(r) => {
            let project_path = canonical_project_path(&r.project_path);
            let runs = list_runs(conn, &project_path, r.limit)?;
            A::ListAutomationRunsOk(maestro_protocol::ListAutomationRunsResponse { runs })
        }
        Q::GetWebhookSettings => A::WebhookSettingsOk(crate::webhook::status(conn)),
        Q::RollWebhookSecret(r) => {
            A::RollWebhookSecretOk(roll_webhook_secret(conn, &r.automation_id)?)
        }
        Q::ListWebhookDeliveries(r) => {
            let deliveries = crate::webhook::list_deliveries(conn, &r.automation_id)?;
            A::ListWebhookDeliveriesOk(maestro_protocol::ListWebhookDeliveriesResponse {
                deliveries,
            })
        }
        Q::ListBots(r) => {
            let project_path = canonical_project_path(&r.project_path);
            A::ListBotsOk(maestro_protocol::ListBotsResponse {
                bots: crate::bots::list(conn, &project_path)?,
            })
        }
        Q::SaveBot(r) => {
            let project_path = canonical_project_path(&r.project_path);
            A::SaveBotOk(crate::bots::save(conn, &project_path, &r.bot)?)
        }
        Q::DeleteBot(r) => {
            crate::bots::delete(conn, &r.bot_id)?;
            A::DeleteBotOk
        }
        _ => return Err("not an automation request".to_string()),
    })
}

/// Open, or create, the daemon's automation database.
///
/// WAL and a busy timeout because two processes reach this file whenever the app is attached: the
/// daemon's clock writes runs while the window reads them.
pub fn open(dir: &Path) -> Result<Connection, String> {
    let path = dir.join("automations.db");
    let mut conn = Connection::open(&path).map_err(|e| format!("cannot open {path:?}: {e}"))?;
    conn.pragma_update(None, "journal_mode", "WAL")
        .map_err(|e| format!("cannot set WAL on {path:?}: {e}"))?;
    conn.busy_timeout(std::time::Duration::from_secs(5))
        .map_err(|e| format!("cannot set busy_timeout on {path:?}: {e}"))?;
    conn.pragma_update(None, "foreign_keys", "ON")
        .map_err(|e| format!("cannot enable foreign keys on {path:?}: {e}"))?;
    if crate::project_store::schema_version(&conn, "automations.db")? == 0 {
        add_late_columns(&conn)?;
    }
    crate::project_store::migrate(&mut conn, "automations.db", MIGRATIONS)?;
    Ok(conn)
}

/// Bring a table an unversioned file already has up to `V1_AUTOMATIONS`, which `CREATE TABLE IF
/// NOT EXISTS` would leave as it is. A table the file lacks is skipped: the migration creates it.
///
/// The declared type matters: SQLite converts a value to the column's affinity on write, so an
/// integer stored in a TEXT column comes back as text and no longer reads as a number.
fn add_late_columns(conn: &Connection) -> Result<(), String> {
    for (table, column, kind) in LATE_COLUMNS {
        let columns: Vec<String> = conn
            .prepare("SELECT name FROM pragma_table_info(?1)")
            .and_then(|mut statement| {
                statement
                    .query_map(params![table], |row| row.get(0))?
                    .collect()
            })
            .map_err(|e| format!("cannot read the shape of {table}: {e}"))?;
        if columns.is_empty() || columns.iter().any(|name| name == column) {
            continue;
        }
        conn.execute(
            &format!("ALTER TABLE {table} ADD COLUMN {column} {kind}"),
            [],
        )
        .map_err(|e| format!("cannot add {table}.{column}: {e}"))?;
    }
    Ok(())
}

/// The IANA zone this machine is set to, or `UTC` when it will not say.
///
/// `UTC` rather than an error: a machine with no readable zone still has to be able to run an
/// automation, and a schedule an hour out is better than a project whose automations will not load.
pub fn server_timezone() -> String {
    match iana_time_zone::get_timezone() {
        Ok(zone) if zone.parse::<chrono_tz::Tz>().is_ok() => zone,
        Ok(zone) => {
            crate::send_diag(
                "warn",
                format!(
                    "[automation] this machine reports an unknown timezone '{zone}', using UTC"
                ),
            );
            "UTC".to_string()
        }
        Err(e) => {
            crate::send_diag(
                "warn",
                format!("[automation] cannot read this machine's timezone, using UTC: {e}"),
            );
            "UTC".to_string()
        }
    }
}

/// Rewrite a standard five-field cron into what the `cron` crate parses.
///
/// Two differences, both silent if ignored: the crate wants a seconds field in front, and it counts
/// days of the week from 1 for Sunday where cron counts from 0. An expression that already carries
/// six fields is taken as the crate's own dialect and passed through.
fn to_crate_expression(expression: &str) -> Option<String> {
    let fields: Vec<&str> = expression.split_whitespace().collect();
    if fields.len() != 5 {
        return (fields.len() == 6 || fields.len() == 7).then(|| expression.to_string());
    }
    let weekdays: String = fields[4]
        .chars()
        .map(|c| match c.to_digit(10) {
            // 7 is Sunday in either counting, so it needs no shift and must not wrap to 8.
            Some(digit) if digit < 7 => char::from_digit(digit + 1, 10).unwrap_or(c),
            _ => c,
        })
        .collect();
    Some(format!(
        "0 {} {} {} {} {}",
        fields[0], fields[1], fields[2], fields[3], weekdays
    ))
}

/// The first time this expression comes round strictly after `after`.
///
/// `None` for an expression or a timezone that does not parse, and for one with no next occurrence
/// at all — a cron naming February 30th is valid syntax and never happens.
pub fn next_due(expression: &str, timezone: &str, after: DateTime<Utc>) -> Option<DateTime<Utc>> {
    let zone: chrono_tz::Tz = timezone.parse().ok()?;
    let schedule = cron::Schedule::from_str(&to_crate_expression(expression)?).ok()?;
    schedule
        .after(&after.with_timezone(&zone))
        .next()
        .map(|next| next.with_timezone(&Utc))
}

/// Everything wrong with an automation, checked here because this is the only door into the store.
pub fn validate(automation: &Automation) -> Result<(), String> {
    if automation.id.trim().is_empty() {
        return Err("Every automation needs an id".to_string());
    }
    if automation.name.trim().is_empty() {
        return Err("Every automation needs a name".to_string());
    }
    // A look-around's prompt is its focus, which it may go without; a tidy-up's is composed when
    // it runs.
    if automation.prompt.trim().is_empty() && automation.kind == AutomationKind::Plain {
        return Err(format!("Automation '{}' has no prompt", automation.name));
    }
    if automation.agent_id.trim().is_empty() {
        return Err(format!("Automation '{}' has no agent", automation.name));
    }
    if automation.timezone.parse::<chrono_tz::Tz>().is_err() {
        return Err(format!(
            "Automation '{}' names a timezone that does not exist: '{}'",
            automation.name, automation.timezone
        ));
    }
    // One trigger per automation: a schedule and a webhook on the same prompt would be two jobs
    // sharing a name, a run history and a workspace.
    if automation.cron.is_some() && automation.webhook_enabled {
        return Err(format!(
            "Automation '{}' can run on a schedule or from a webhook, not both",
            automation.name
        ));
    }
    if let Some(expression) = &automation.cron {
        validate_schedule(expression, &automation.timezone).map_err(|e| {
            format!(
                "Automation '{}' has a schedule that cannot be read: {e}",
                automation.name
            )
        })?;
    }
    if automation
        .check
        .as_deref()
        .is_some_and(|check| !check.trim().is_empty())
        && automation.cron.is_none()
    {
        return Err(format!(
            "Automation '{}' has a check but no schedule, and only a scheduled run is checked",
            automation.name
        ));
    }
    if automation.kind != AutomationKind::Plain && automation.bot_id.is_none() {
        return Err(format!(
            "Automation '{}' is a bot's and needs a bot",
            automation.name
        ));
    }
    Ok(())
}

/// An expression and the zone it is read in, on their own.
///
/// Used by the editor's preview, where there is no automation yet and nothing to name in the
/// error, and by `validate` above, which wraps it in one.
pub fn validate_schedule(expression: &str, timezone: &str) -> Result<(), String> {
    if timezone.parse::<chrono_tz::Tz>().is_err() {
        return Err(format!("'{timezone}' is not a timezone"));
    }
    let parsed = to_crate_expression(expression)
        .and_then(|expression| cron::Schedule::from_str(&expression).ok());
    if parsed.is_none() {
        return Err(format!("'{expression}' is not a schedule"));
    }
    Ok(())
}

pub(crate) fn row_to_automation(row: &rusqlite::Row<'_>) -> rusqlite::Result<Automation> {
    let workspace: String = row.get("workspace")?;
    Ok(Automation {
        id: row.get("id")?,
        project_path: row.get("project_path")?,
        name: row.get("name")?,
        prompt: row.get("prompt")?,
        agent_id: row.get("agent_id")?,
        cron: row.get("cron")?,
        timezone: row.get("timezone")?,
        enabled: row.get::<_, i64>("enabled")? != 0,
        model: row.get("model")?,
        permission_mode: row.get("permission_mode")?,
        effort: row.get("effort")?,
        // A workspace that will not deserialize would otherwise take the whole list down with it.
        workspace: serde_json::from_str(&workspace).unwrap_or(AutomationWorkspace::Repository),
        next_due_at: None,
        webhook_enabled: row.get::<_, i64>("webhook_enabled")? != 0,
        webhook_overlap: row
            .get::<_, Option<String>>("webhook_overlap")?
            .and_then(|overlap| serde_json::from_value(serde_json::Value::String(overlap)).ok())
            .unwrap_or_default(),
        webhook_secret: row.get("webhook_secret")?,
        bot_id: row.get("bot_id")?,
        kind: match row.get::<_, Option<String>>("kind")?.as_deref() {
            Some("look_around") => AutomationKind::LookAround,
            Some("memory_tidy") => AutomationKind::MemoryTidy,
            Some("wake") => AutomationKind::Wake,
            _ => AutomationKind::Plain,
        },
        check: row.get("check_command")?,
    })
}

/// Fill in when each of these next comes round, so no client has to parse cron.
pub(crate) fn with_next_due(mut automations: Vec<Automation>) -> Vec<Automation> {
    let now = Utc::now();
    for automation in &mut automations {
        automation.next_due_at = automation
            .enabled
            .then_some(automation.cron.as_deref())
            .flatten()
            .and_then(|expression| next_due(expression, &automation.timezone, now))
            .map(|next| next.to_rfc3339());
    }
    automations
}

pub fn list(conn: &Connection, project_path: &str) -> Result<Vec<Automation>, String> {
    let mut statement = conn
        .prepare("SELECT * FROM automations WHERE project_path = ? ORDER BY name")
        .map_err(|e| e.to_string())?;
    let rows = statement
        .query_map([project_path], row_to_automation)
        .map_err(|e| e.to_string())?;
    let automations: rusqlite::Result<Vec<Automation>> = rows.collect();
    Ok(with_next_due(automations.map_err(|e| e.to_string())?))
}

/// Every automation the clock has to consider, across every project on this machine.
pub fn list_scheduled(conn: &Connection) -> Result<Vec<Automation>, String> {
    let mut statement = conn
        .prepare("SELECT * FROM automations WHERE enabled = 1 AND cron IS NOT NULL")
        .map_err(|e| e.to_string())?;
    let rows = statement
        .query_map([], row_to_automation)
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<Automation>>>()
        .map_err(|e| e.to_string())
}

pub fn get(conn: &Connection, automation_id: &str) -> Result<Option<Automation>, String> {
    conn.query_row(
        "SELECT * FROM automations WHERE id = ?",
        [automation_id],
        row_to_automation,
    )
    .optional()
    .map_err(|e| e.to_string())
}

/// Create or replace one automation.
///
/// Per automation rather than a whole document: SQLite is a set of rows, and a whole-document
/// write would have had two clients overwriting each other's edits with whatever each last read.
pub fn save(
    conn: &Connection,
    project_path: &str,
    automation: &Automation,
) -> Result<Automation, String> {
    validate(automation)?;
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "INSERT OR IGNORE INTO projects (path, created_at) VALUES (?, ?)",
        params![project_path, now],
    )
    .map_err(|e| format!("cannot record the project: {e}"))?;

    let workspace = serde_json::to_string(&automation.workspace).map_err(|e| e.to_string())?;
    conn.execute(
        // `slug` is absent from the update list on purpose: it names directories that earlier runs
        // already created, so a rename must not move it. `kind` is too: it is what the automation
        // was made for.
        "INSERT INTO automations (
            id, project_path, name, prompt, agent_id, cron, timezone, enabled,
            model, permission_mode, effort, workspace, created_at, updated_at, slug,
            webhook_enabled, webhook_overlap, bot_id, kind, check_command
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            prompt = excluded.prompt,
            agent_id = excluded.agent_id,
            cron = excluded.cron,
            timezone = excluded.timezone,
            enabled = excluded.enabled,
            model = excluded.model,
            permission_mode = excluded.permission_mode,
            effort = excluded.effort,
            workspace = excluded.workspace,
            webhook_enabled = excluded.webhook_enabled,
            webhook_overlap = excluded.webhook_overlap,
            bot_id = excluded.bot_id,
            -- A new check's first output is news, whatever the old one last printed.
            check_last = CASE WHEN check_command IS excluded.check_command
                              THEN check_last END,
            check_command = excluded.check_command,
            updated_at = excluded.updated_at",
        params![
            automation.id,
            project_path,
            automation.name,
            automation.prompt,
            automation.agent_id,
            automation.cron,
            automation.timezone,
            automation.enabled as i64,
            automation.model,
            automation.permission_mode,
            automation.effort,
            workspace,
            now,
            now,
            crate::worktree::slugify(&automation.name),
            automation.webhook_enabled as i64,
            overlap_name(automation.webhook_overlap),
            automation.bot_id,
            match automation.kind {
                AutomationKind::Plain => None,
                AutomationKind::LookAround => Some("look_around"),
                AutomationKind::MemoryTidy => Some("memory_tidy"),
                AutomationKind::Wake => Some("wake"),
            },
            automation
                .check
                .as_deref()
                .map(str::trim)
                .filter(|check| !check.is_empty()),
        ],
    )
    .map_err(|e| format!("cannot save the automation: {e}"))?;
    // Made the first time the webhook is turned on, and kept after it is turned off, so a sender
    // configured once keeps working when it is turned back on.
    if automation.webhook_enabled {
        conn.execute(
            "UPDATE automations SET webhook_secret = ? WHERE id = ? AND webhook_secret IS NULL",
            params![new_secret(), automation.id],
        )
        .map_err(|e| format!("cannot make the webhook secret: {e}"))?;
    }

    get(conn, &automation.id)?
        .map(|saved| with_next_due(vec![saved]).remove(0))
        .ok_or_else(|| "the automation vanished as it was written".to_string())
}

/// A fresh webhook secret: two v4 uuids, which is 244 random bits from the OS generator.
fn new_secret() -> String {
    format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    )
}

fn overlap_name(overlap: WebhookOverlap) -> &'static str {
    match overlap {
        WebhookOverlap::Refuse => "refuse",
        WebhookOverlap::Queue => "queue",
        WebhookOverlap::Parallel => "parallel",
    }
}

/// Replace an automation's webhook secret. The old one stops working with this write.
pub fn roll_webhook_secret(conn: &Connection, automation_id: &str) -> Result<Automation, String> {
    conn.execute(
        "UPDATE automations SET webhook_secret = ? WHERE id = ?",
        params![new_secret(), automation_id],
    )
    .map_err(|e| format!("cannot replace the webhook secret: {e}"))?;
    get(conn, automation_id)?
        .map(|rolled| with_next_due(vec![rolled]).remove(0))
        .ok_or_else(|| format!("no automation with id {automation_id}"))
}

pub fn delete(conn: &Connection, automation_id: &str) -> Result<(), String> {
    // What was waiting for it, and the record of what arrived for it, go with it.
    for table in ["webhook_queue", "deliveries"] {
        conn.execute(
            &format!("DELETE FROM {table} WHERE automation_id = ?"),
            [automation_id],
        )
        .map_err(|e| format!("cannot clear {table}: {e}"))?;
    }
    conn.execute("DELETE FROM automations WHERE id = ?", [automation_id])
        .map(|_| ())
        .map_err(|e| format!("cannot delete the automation: {e}"))
}

/// Claim an occurrence, so the same one cannot be fired twice.
pub fn mark_fired(conn: &Connection, automation_id: &str, at: DateTime<Utc>) -> Result<(), String> {
    conn.execute(
        "UPDATE automations SET last_fired_at = ? WHERE id = ?",
        params![at.to_rfc3339(), automation_id],
    )
    .map(|_| ())
    .map_err(|e| format!("cannot record the firing: {e}"))
}

pub fn last_fired_at(conn: &Connection, automation_id: &str) -> Option<DateTime<Utc>> {
    let stored: Option<String> = conn
        .query_row(
            "SELECT last_fired_at FROM automations WHERE id = ?",
            [automation_id],
            |row| row.get(0),
        )
        .optional()
        .ok()
        .flatten();
    stored
        .and_then(|at| DateTime::parse_from_rfc3339(&at).ok())
        .map(|at| at.with_timezone(&Utc))
}

fn row_to_run(row: &rusqlite::Row<'_>) -> rusqlite::Result<AutomationRun> {
    let status: String = row.get("status")?;
    Ok(AutomationRun {
        id: row.get("id")?,
        automation_id: row.get("automation_id")?,
        project_path: row.get("project_path")?,
        automation_name: row.get("automation_name")?,
        status: match status.as_str() {
            "running" => AutomationRunStatus::Running,
            "waiting" => AutomationRunStatus::Waiting,
            "gated" => AutomationRunStatus::Gated,
            "succeeded" => AutomationRunStatus::Succeeded,
            _ => AutomationRunStatus::Failed,
        },
        trigger: match row.get::<_, Option<String>>("origin")?.as_deref() {
            Some("webhook") => RunTrigger::Webhook,
            Some("manual") => RunTrigger::Manual,
            Some("schedule") => RunTrigger::Schedule,
            Some("answer") => RunTrigger::Answer,
            Some("wake") => RunTrigger::Wake,
            Some("handoff") => RunTrigger::Handoff,
            Some("reply") => RunTrigger::Reply,
            _ if row.get::<_, i64>("scheduled")? != 0 => RunTrigger::Schedule,
            _ => RunTrigger::Manual,
        },
        started_at: row.get("started_at")?,
        finished_at: row.get("finished_at")?,
        session_id: row.get("session_id")?,
        error: row.get("error")?,
        agent_session_id: row.get("agent_session_id")?,
        agent_id: row.get("agent_id")?,
        cwd: row.get("cwd")?,
        // Read by hand because a database that ran an earlier build added this column as TEXT, and
        // holds `"1"` rather than `1`. A strict integer read failed the whole run list over it.
        can_reload: match row.get_ref("can_reload")? {
            rusqlite::types::ValueRef::Integer(flag) => Some(flag != 0),
            rusqlite::types::ValueRef::Text(flag) => Some(flag != b"0"),
            _ => None,
        },
        worktree_path: row.get("worktree_path")?,
        worktree_branch: row.get("worktree_branch")?,
        worktree_base: row.get("worktree_base")?,
        worktree_kept: row.get("worktree_kept")?,
        ordinal: row.get("ordinal")?,
        result: row.get("result")?,
        gated_until: row.get("gated_until")?,
        bot_id: row.get("bot_id")?,
    })
}

fn status_name(status: AutomationRunStatus) -> &'static str {
    match status {
        AutomationRunStatus::Running => "running",
        AutomationRunStatus::Waiting => "waiting",
        AutomationRunStatus::Gated => "gated",
        AutomationRunStatus::Succeeded => "succeeded",
        AutomationRunStatus::Failed => "failed",
    }
}

/// Open a run, before anything is spawned.
///
/// Written first so that a spawn which fails, or a daemon which dies mid-run, still leaves a record
/// of an automation having tried.
pub fn start_run(
    conn: &Connection,
    automation: &Automation,
    trigger: RunTrigger,
) -> Result<AutomationRun, String> {
    open_run(conn, automation, trigger, None)
}

/// Open a run that waits for its agent's usage-limit gate, holding what it starts with.
pub fn gate_run(
    conn: &Connection,
    automation: &Automation,
    trigger: RunTrigger,
    payload: Option<&str>,
    agent_id: &str,
    until: DateTime<Utc>,
) -> Result<AutomationRun, String> {
    open_run(conn, automation, trigger, Some((payload, agent_id, until)))
}

fn open_run(
    conn: &Connection,
    automation: &Automation,
    trigger: RunTrigger,
    gated: Option<(Option<&str>, &str, DateTime<Utc>)>,
) -> Result<AutomationRun, String> {
    // A counter on the automation rather than a count of its runs, because runs can be deleted and
    // a number, once shown, must not come round again. The count covers the runs recorded before
    // the counter existed. A recreated automation has a new id, so it starts again at 1.
    let ordinal: u32 = conn
        .query_row(
            "SELECT MAX(COALESCE(runs_started, 0),
                        (SELECT COUNT(*) FROM runs WHERE automation_id = ?1)) + 1
               FROM automations WHERE id = ?1",
            [&automation.id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .unwrap_or(1);
    conn.execute(
        "UPDATE automations SET runs_started = ? WHERE id = ?",
        params![ordinal, automation.id],
    )
    .map_err(|e| format!("cannot count the run: {e}"))?;
    let run = AutomationRun {
        id: uuid::Uuid::new_v4().to_string(),
        automation_id: automation.id.clone(),
        project_path: automation.project_path.clone(),
        automation_name: automation.name.clone(),
        status: if gated.is_some() {
            AutomationRunStatus::Gated
        } else {
            AutomationRunStatus::Running
        },
        trigger,
        started_at: Utc::now().to_rfc3339(),
        finished_at: None,
        session_id: None,
        error: None,
        // Filled in by `attach_session` once there is a session. A run that never gets one failed
        // before it started, and there is nothing to reopen.
        agent_session_id: None,
        agent_id: None,
        cwd: None,
        can_reload: None,
        worktree_path: None,
        worktree_branch: None,
        worktree_base: None,
        worktree_kept: None,
        ordinal: Some(ordinal),
        result: None,
        gated_until: gated.map(|(_, _, until)| until.to_rfc3339()),
        bot_id: automation.bot_id.clone(),
    };
    conn.execute(
        "INSERT INTO runs (
            id, automation_id, project_path, automation_name, status, scheduled, started_at, ordinal,
            origin, agent_id, payload, gated_until, bot_id
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        params![
            run.id,
            run.automation_id,
            run.project_path,
            run.automation_name,
            status_name(run.status),
            (trigger == RunTrigger::Schedule) as i64,
            run.started_at,
            run.ordinal,
            match trigger {
                RunTrigger::Schedule => "schedule",
                RunTrigger::Manual => "manual",
                RunTrigger::Webhook => "webhook",
                RunTrigger::Answer => "answer",
                RunTrigger::Wake => "wake",
                RunTrigger::Handoff => "handoff",
                RunTrigger::Reply => "reply",
            },
            gated.map(|(_, agent_id, _)| agent_id),
            gated.and_then(|(payload, _, _)| payload),
            run.gated_until,
            run.bot_id,
        ],
    )
    .map_err(|e| format!("cannot record the run: {e}"))?;
    Ok(run)
}

/// Record the session a run is happening in, and what it takes to reopen it later.
///
/// `session_id` names a live session and stops resolving once the sweep closes it. The other
/// three are what `session/load` needs, and this row is where they survive that.
pub fn attach_session(
    conn: &Connection,
    run_id: &str,
    session_id: &str,
    agent_session_id: &str,
    agent_id: &str,
    cwd: &str,
    can_reload: bool,
) -> Result<(), String> {
    conn.execute(
        "UPDATE runs
            SET session_id = ?, agent_session_id = ?, agent_id = ?, cwd = ?, can_reload = ?
          WHERE id = ?",
        params![
            session_id,
            agent_session_id,
            agent_id,
            cwd,
            can_reload as i64,
            run_id
        ],
    )
    .map(|_| ())
    .map_err(|e| format!("cannot record the run's session: {e}"))
}

/// The slug this automation's worktrees are named with. The run's `ordinal` is the rest.
///
/// The slug is read rather than recomputed from the name: it was fixed when the automation was
/// first saved, and recomputing it after a rename would point the next run at a different
/// directory from every run before it. An automation stored before the column existed gets one
/// now, from whatever it is called today.
pub fn worktree_slug(conn: &Connection, automation: &Automation) -> Result<String, String> {
    let stored: Option<String> = conn
        .query_row(
            "SELECT slug FROM automations WHERE id = ?",
            [&automation.id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .flatten();
    let slug = match stored {
        Some(slug) if !slug.is_empty() => slug,
        _ => {
            let slug = crate::worktree::slugify(&automation.name);
            conn.execute(
                "UPDATE automations SET slug = ? WHERE id = ?",
                params![slug, automation.id],
            )
            .map_err(|e| format!("cannot record the automation's slug: {e}"))?;
            slug
        }
    };

    Ok(slug)
}

/// Record the worktree a run provisioned, so it can be found again after the session is gone.
pub fn attach_worktree(
    conn: &Connection,
    run_id: &str,
    path: &str,
    branch: &str,
    base: &str,
) -> Result<(), String> {
    conn.execute(
        "UPDATE runs SET worktree_path = ?, worktree_branch = ?, worktree_base = ? WHERE id = ?",
        params![path, branch, base, run_id],
    )
    .map(|_| ())
    .map_err(|e| format!("cannot record the run's worktree: {e}"))
}

/// Close out a run's worktree: `None` once it has been removed, `Some(reason)` when it was kept.
///
/// Clearing `worktree_path` on removal is what stops the startup sweep from looking at this run
/// again, and what stops the app adopting a `worktrees` row for a directory that is gone.
pub fn settle_worktree(
    conn: &Connection,
    run_id: &str,
    kept: Option<&str>,
) -> Result<Option<AutomationRun>, String> {
    match kept {
        Some(reason) => conn.execute(
            "UPDATE runs SET worktree_kept = ? WHERE id = ?",
            params![reason, run_id],
        ),
        None => conn.execute(
            "UPDATE runs SET worktree_path = NULL, worktree_kept = NULL WHERE id = ?",
            params![run_id],
        ),
    }
    .map_err(|e| format!("cannot settle the run's worktree: {e}"))?;
    conn.query_row("SELECT * FROM runs WHERE id = ?", [run_id], row_to_run)
        .optional()
        .map_err(|e| e.to_string())
}

/// Runs holding a worktree that has not been settled yet.
///
/// Called at startup, for the runs whose sessions died with the process before anything could look
/// at their workspace. A run still marked running is left alone: `fail_interrupted_runs` closes
/// those first, so by the time this is called there are none.
pub fn runs_with_unsettled_worktrees(conn: &Connection) -> Result<Vec<AutomationRun>, String> {
    let mut statement = conn
        .prepare(
            "SELECT * FROM runs
              WHERE worktree_path IS NOT NULL AND worktree_kept IS NULL AND status != 'running'",
        )
        .map_err(|e| e.to_string())?;
    let rows = statement
        .query_map([], row_to_run)
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<AutomationRun>>>()
        .map_err(|e| e.to_string())
}

/// The run one session belongs to, whatever became of it.
///
/// [`run_for_session`] only answers for a run still going, which is what closing a turn wants. The
/// worktree cleanup runs after that, once the session is closed and its run already finished.
pub fn any_run_for_session(conn: &Connection, session_id: &str) -> Option<AutomationRun> {
    conn.query_row(
        "SELECT * FROM runs WHERE session_id = ?",
        [session_id],
        row_to_run,
    )
    .optional()
    .ok()
    .flatten()
}

pub fn finish_run(
    conn: &Connection,
    run_id: &str,
    status: AutomationRunStatus,
    error: Option<String>,
    result: Option<String>,
) -> Result<Option<AutomationRun>, String> {
    conn.execute(
        "UPDATE runs SET status = ?, finished_at = ?, error = ?, result = ? WHERE id = ?",
        params![
            status_name(status),
            Utc::now().to_rfc3339(),
            error,
            result,
            run_id
        ],
    )
    .map_err(|e| format!("cannot close the run: {e}"))?;
    conn.query_row("SELECT * FROM runs WHERE id = ?", [run_id], row_to_run)
        .optional()
        .map_err(|e| e.to_string())
}

/// Move a waiting run on once its question is settled: back to running as the answer goes to its
/// session, or to `status` when that session has gone. `None` when it was not waiting.
pub fn leave_waiting(
    conn: &Connection,
    run_id: &str,
    status: AutomationRunStatus,
) -> Result<Option<AutomationRun>, String> {
    let changed = conn
        .execute(
            "UPDATE runs
                SET status = ?1, finished_at = CASE WHEN ?1 = 'running' THEN NULL ELSE finished_at END
              WHERE id = ?2 AND status = 'waiting'",
            params![status_name(status), run_id],
        )
        .map_err(|e| format!("cannot move the run on: {e}"))?;
    if changed == 0 {
        return Ok(None);
    }
    get_run(conn, run_id)
}

/// Gated runs, oldest first, with the agent each waits on and what it starts with.
pub fn gated_runs(conn: &Connection) -> Vec<(AutomationRun, Option<String>)> {
    let read = || -> rusqlite::Result<Vec<(AutomationRun, Option<String>)>> {
        let mut statement =
            conn.prepare("SELECT * FROM runs WHERE status = 'gated' ORDER BY started_at, rowid")?;
        let rows = statement.query_map([], |row| Ok((row_to_run(row)?, row.get("payload")?)))?;
        rows.collect()
    };
    read().unwrap_or_else(|e| {
        crate::helpers::send_diag("warn", format!("[automation] cannot read gated runs: {e}"));
        Vec::new()
    })
}

/// Start a gated run: running from now. `false` when it was no longer gated.
pub fn ungate(conn: &Connection, run_id: &str) -> Result<bool, String> {
    conn.execute(
        "UPDATE runs SET status = 'running', started_at = ? WHERE id = ? AND status = 'gated'",
        params![Utc::now().to_rfc3339(), run_id],
    )
    .map(|changed| changed > 0)
    .map_err(|e| format!("cannot start the gated run: {e}"))
}

/// What a run started with: a webhook's delivery, an answer, a wake's note.
pub fn payload_of(conn: &Connection, run_id: &str) -> Option<String> {
    conn.query_row("SELECT payload FROM runs WHERE id = ?", [run_id], |row| {
        row.get(0)
    })
    .optional()
    .ok()
    .flatten()
    .flatten()
}

/// Remember what a run started with, so a usage limit can start it again.
pub fn set_payload(conn: &Connection, run_id: &str, payload: Option<&str>) -> Result<(), String> {
    conn.execute(
        "UPDATE runs SET payload = ? WHERE id = ?",
        params![payload, run_id],
    )
    .map(|_| ())
    .map_err(|e| format!("cannot record the run's payload: {e}"))
}

/// Whether this automation already has a run in flight, or one waiting on its agent's gate.
/// What the automation's check printed the last time it started a run.
pub fn check_last(conn: &Connection, automation_id: &str) -> Option<String> {
    conn.query_row(
        "SELECT check_last FROM automations WHERE id = ?",
        [automation_id],
        |row| row.get(0),
    )
    .ok()
    .flatten()
}

pub fn set_check_last(conn: &Connection, automation_id: &str, output: &str) -> Result<(), String> {
    conn.execute(
        "UPDATE automations SET check_last = ? WHERE id = ?",
        params![output, automation_id],
    )
    .map(|_| ())
    .map_err(|e| format!("cannot record the check's output: {e}"))
}

pub fn is_running(conn: &Connection, automation_id: &str) -> bool {
    conn.query_row(
        "SELECT 1 FROM runs WHERE automation_id = ? AND status IN ('running', 'gated') LIMIT 1",
        [automation_id],
        |_| Ok(()),
    )
    .optional()
    .ok()
    .flatten()
    .is_some()
}

/// The run a session belongs to, if a session belongs to one at all.
pub fn run_for_session(conn: &Connection, session_id: &str) -> Option<AutomationRun> {
    conn.query_row(
        "SELECT * FROM runs WHERE session_id = ? AND status = 'running'",
        [session_id],
        row_to_run,
    )
    .optional()
    .ok()
    .flatten()
}

pub fn list_runs(
    conn: &Connection,
    project_path: &str,
    limit: Option<u32>,
) -> Result<Vec<AutomationRun>, String> {
    let limit = limit.unwrap_or(RUN_LIMIT).min(RUN_LIMIT);
    let mut statement = conn
        .prepare(
            "SELECT * FROM runs WHERE project_path = ? ORDER BY started_at DESC, rowid DESC LIMIT ?",
        )
        .map_err(|e| e.to_string())?;
    let rows = statement
        .query_map(params![project_path, limit], row_to_run)
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<AutomationRun>>>()
        .map_err(|e| e.to_string())
}

pub fn get_run(conn: &Connection, run_id: &str) -> Result<Option<AutomationRun>, String> {
    conn.query_row("SELECT * FROM runs WHERE id = ?", [run_id], row_to_run)
        .optional()
        .map_err(|e| e.to_string())
}

pub fn delete_run(conn: &Connection, run_id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM runs WHERE id = ?", [run_id])
        .map(|_| ())
        .map_err(|e| format!("cannot delete the run: {e}"))
}

pub fn retention(conn: &Connection, project_path: &str) -> Result<RunRetention, String> {
    conn.query_row(
        "SELECT keep_last, max_age_days FROM retention WHERE project_path = ?",
        [project_path],
        |row| {
            Ok(RunRetention {
                keep_last: row.get(0)?,
                max_age_days: row.get(1)?,
            })
        },
    )
    .optional()
    .map(Option::unwrap_or_default)
    .map_err(|e| e.to_string())
}

pub fn set_retention(
    conn: &Connection,
    project_path: &str,
    retention: RunRetention,
) -> Result<(), String> {
    conn.execute(
        "INSERT INTO retention (project_path, keep_last, max_age_days) VALUES (?, ?, ?)
         ON CONFLICT(project_path) DO UPDATE
            SET keep_last = excluded.keep_last, max_age_days = excluded.max_age_days",
        params![project_path, retention.keep_last, retention.max_age_days],
    )
    .map(|_| ())
    .map_err(|e| format!("cannot save how much run history to keep: {e}"))
}

/// Every project with a run on record, so the startup pass can apply each one's retention.
pub fn projects_with_runs(conn: &Connection) -> Result<Vec<String>, String> {
    let mut statement = conn
        .prepare("SELECT DISTINCT project_path FROM runs")
        .map_err(|e| e.to_string())?;
    let rows = statement
        .query_map([], |row| row.get(0))
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<String>>>()
        .map_err(|e| e.to_string())
}

/// The runs this project's retention says to delete, counted per automation.
///
/// Running, waiting and gated runs take part in the ranking, since they are the newest, but are never
/// returned.
pub fn expired_runs(
    conn: &Connection,
    project_path: &str,
    now: DateTime<Utc>,
) -> Result<Vec<AutomationRun>, String> {
    let RunRetention {
        keep_last,
        max_age_days,
    } = retention(conn, project_path)?;
    if keep_last.is_none() && max_age_days.is_none() {
        return Ok(Vec::new());
    }
    let cutoff =
        max_age_days.map(|days| (now - chrono::Duration::days(i64::from(days))).to_rfc3339());
    let mut statement = conn
        .prepare(
            "SELECT * FROM (
                SELECT *, ROW_NUMBER() OVER (
                    PARTITION BY automation_id ORDER BY started_at DESC, rowid DESC
                ) AS rank
                  FROM runs WHERE project_path = ?1
             )
              WHERE status NOT IN ('running', 'waiting', 'gated')
                AND (?2 IS NULL OR rank > ?2)
                AND (?3 IS NULL OR started_at < ?3)",
        )
        .map_err(|e| e.to_string())?;
    let rows = statement
        .query_map(params![project_path, keep_last, cutoff], row_to_run)
        .map_err(|e| e.to_string())?;
    rows.collect::<rusqlite::Result<Vec<AutomationRun>>>()
        .map_err(|e| e.to_string())
}

/// Close out runs left open by a daemon that died mid-run.
///
/// Runs still going, across every project on this machine.
pub fn count_running(conn: &Connection) -> u32 {
    conn.query_row(
        "SELECT COUNT(*) FROM runs WHERE status = 'running'",
        [],
        |row| row.get(0),
    )
    .unwrap_or(0)
}

/// Called once at startup. The sessions they named are gone with the process that held them, so a
/// row still saying "running" would be a spinner nothing will ever stop.
/// The conversations finished runs happened in, as `(agent_id, agent_session_id)`: every one, or
/// only the one named.
pub fn finished_run_sessions(
    conn: &Connection,
    key: Option<(&str, &str)>,
) -> Result<Vec<(String, String)>, String> {
    let (agent_id, agent_session_id) = key.unzip();
    let mut statement = conn
        .prepare(
            "SELECT agent_id, agent_session_id FROM runs
             WHERE status != 'running' AND agent_id IS NOT NULL AND agent_session_id IS NOT NULL
               AND (?1 IS NULL OR (agent_id = ?1 AND agent_session_id = ?2))",
        )
        .map_err(|e| format!("cannot list the sessions of finished runs: {e}"))?;
    let rows = statement
        .query_map(params![agent_id, agent_session_id], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })
        .map_err(|e| format!("cannot list the sessions of finished runs: {e}"))?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|e| format!("cannot read the session of a finished run: {e}"))
}

pub fn fail_interrupted_runs(conn: &Connection) -> Result<usize, String> {
    conn.execute(
        "UPDATE runs SET status = 'failed', finished_at = ?, error = ?
         WHERE status = 'running'",
        params![
            Utc::now().to_rfc3339(),
            "The background server stopped while this was running"
        ],
    )
    .map_err(|e| format!("cannot close out interrupted runs: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> Connection {
        let conn = Connection::open_in_memory().expect("in-memory database");
        conn.execute_batch(V1_AUTOMATIONS).expect("schema");
        conn.execute_batch(crate::bots::V2_BOTS).expect("bots");
        conn.execute_batch(V3_GATED_RUNS).expect("gated runs");
        conn.execute_batch(V4_RUN_CHECKS).expect("checks");
        conn.execute_batch(V5_RUN_BOTS).expect("run bots");
        conn
    }

    #[test]
    fn a_gated_run_holds_its_payload_until_it_starts() {
        let conn = store();
        let saved = save(&conn, "/p", &automation("a", None)).expect("save");
        let until = Utc::now() + chrono::Duration::hours(2);
        let run = gate_run(
            &conn,
            &saved,
            RunTrigger::Wake,
            Some("note"),
            "bot-agent",
            until,
        )
        .expect("gate");
        assert_eq!(run.status, AutomationRunStatus::Gated);
        assert!(
            is_running(&conn, "a"),
            "a gated run keeps the next one from stacking up"
        );

        let gated = gated_runs(&conn);
        assert_eq!(gated.len(), 1);
        assert_eq!(gated[0].0.agent_id.as_deref(), Some("bot-agent"));
        assert_eq!(gated[0].0.trigger, RunTrigger::Wake);
        assert_eq!(gated[0].1.as_deref(), Some("note"));

        assert!(ungate(&conn, &run.id).expect("ungate"));
        assert!(!ungate(&conn, &run.id).expect("once"), "a run starts once");
        let run = get_run(&conn, &run.id).expect("read").expect("run");
        assert_eq!(run.status, AutomationRunStatus::Running);
        assert_eq!(run.gated_until, Some(until.to_rfc3339()));
        assert!(gated_runs(&conn).is_empty());
    }

    /// The tables as the earliest build that wrote this file made them, before any late column.
    const OLDEST: &str = "
        CREATE TABLE projects (path TEXT PRIMARY KEY, created_at TEXT NOT NULL);
        CREATE TABLE automations (
            id TEXT PRIMARY KEY,
            project_path TEXT NOT NULL REFERENCES projects(path) ON DELETE CASCADE,
            name TEXT NOT NULL, prompt TEXT NOT NULL, agent_id TEXT NOT NULL, cron TEXT,
            timezone TEXT NOT NULL, enabled INTEGER NOT NULL, model TEXT, permission_mode TEXT,
            effort TEXT, workspace TEXT NOT NULL, created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL, last_fired_at TEXT
        );
        CREATE TABLE runs (
            id TEXT PRIMARY KEY, automation_id TEXT NOT NULL, project_path TEXT NOT NULL,
            automation_name TEXT NOT NULL, status TEXT NOT NULL, scheduled INTEGER NOT NULL,
            started_at TEXT NOT NULL, finished_at TEXT, session_id TEXT, error TEXT
        );
        INSERT INTO projects (path, created_at) VALUES ('/repo', 'then');
        INSERT INTO automations (id, project_path, name, prompt, agent_id, timezone, enabled,
            workspace, created_at, updated_at)
            VALUES ('a1', '/repo', 'Nightly', 'Tidy up', 'claude', 'UTC', 1, 'null', 'then',
            'then');
        INSERT INTO runs (id, automation_id, project_path, automation_name, status, scheduled,
            started_at) VALUES ('r1', 'a1', '/repo', 'Nightly', 'succeeded', 0, 'then');
    ";

    /// A file left by a release, unversioned, opens with its rows and is stamped version 1.
    #[test]
    fn an_unversioned_file_of_any_shape_migrates_and_keeps_its_rows() {
        for shape in [OLDEST, V1_AUTOMATIONS] {
            let dir = tempfile::tempdir().expect("temp dir");
            {
                let conn = Connection::open(dir.path().join("automations.db")).expect("create");
                conn.execute_batch(shape).expect("old shape");
                if shape == V1_AUTOMATIONS {
                    conn.execute_batch(&OLDEST[OLDEST.find("INSERT").unwrap()..])
                        .expect("rows");
                }
            }
            let conn = open(dir.path()).expect("migrate");
            assert_eq!(
                crate::project_store::schema_version(&conn, "automations.db").unwrap(),
                MIGRATIONS.len() as i64
            );
            let automation = get(&conn, "a1").expect("read").expect("kept");
            assert_eq!(automation.name, "Nightly");
            assert!(!automation.webhook_enabled);
            assert_eq!(list_runs(&conn, "/repo", None).expect("runs").len(), 1);
            drop(conn);
            open(dir.path()).expect("a second open is a no-op");
        }
    }

    #[test]
    fn a_file_newer_than_this_build_is_refused() {
        let dir = tempfile::tempdir().expect("temp dir");
        open(dir.path()).expect("create");
        Connection::open(dir.path().join("automations.db"))
            .expect("reopen")
            .pragma_update(None, "user_version", MIGRATIONS.len() as i64 + 1)
            .expect("bump");
        let refused = open(dir.path()).expect_err("refused");
        assert!(refused.contains("newer"), "{refused}");
    }

    fn automation(id: &str, cron: Option<&str>) -> Automation {
        Automation {
            id: id.to_string(),
            project_path: "/p".to_string(),
            name: format!("Automation {id}"),
            prompt: "do the thing".to_string(),
            agent_id: "claude".to_string(),
            cron: cron.map(str::to_string),
            timezone: "Europe/Paris".to_string(),
            enabled: true,
            model: None,
            permission_mode: None,
            effort: None,
            workspace: AutomationWorkspace::Repository,
            next_due_at: None,
            webhook_enabled: false,
            webhook_overlap: Default::default(),
            webhook_secret: None,
            bot_id: None,
            kind: Default::default(),
            check: None,
        }
    }

    #[test]
    fn saving_twice_updates_rather_than_duplicates() {
        let conn = store();
        save(&conn, "/p", &automation("a", None)).expect("first save");
        let mut second = automation("a", None);
        second.name = "Renamed".to_string();
        save(&conn, "/p", &second).expect("second save");

        let listed = list(&conn, "/p").expect("list");
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].name, "Renamed");
    }

    #[test]
    fn a_five_field_cron_counts_weekdays_the_way_cron_does() {
        // Sunday is 0 in a crontab and 1 in the crate, so an unshifted expression would fire on
        // Saturdays instead.
        let after = DateTime::parse_from_rfc3339("2026-01-01T00:00:00Z")
            .unwrap()
            .with_timezone(&Utc);
        let next = next_due("0 9 * * 0", "UTC", after).expect("a next occurrence");
        assert_eq!(next.to_rfc3339(), "2026-01-04T09:00:00+00:00");
        assert_eq!(next.format("%A").to_string(), "Sunday");
    }

    #[test]
    fn a_step_expression_fires_within_the_hour() {
        // What the editor writes for anything below a day. The seconds field this prepends must
        // not shift the step onto the wrong column.
        let after = DateTime::parse_from_rfc3339("2026-01-01T09:07:00Z")
            .unwrap()
            .with_timezone(&Utc);
        let minutes = next_due("*/30 * * * *", "UTC", after).expect("a next occurrence");
        assert_eq!(minutes.to_rfc3339(), "2026-01-01T09:30:00+00:00");
        let hours = next_due("0 */6 * * *", "UTC", after).expect("a next occurrence");
        assert_eq!(hours.to_rfc3339(), "2026-01-01T12:00:00+00:00");
    }

    #[test]
    fn a_schedule_is_read_in_its_own_timezone() {
        let after = DateTime::parse_from_rfc3339("2026-01-01T00:00:00Z")
            .unwrap()
            .with_timezone(&Utc);
        let paris = next_due("0 9 * * *", "Europe/Paris", after).expect("next");
        let utc = next_due("0 9 * * *", "UTC", after).expect("next");
        assert_eq!(paris.to_rfc3339(), "2026-01-01T08:00:00+00:00");
        assert_eq!(utc.to_rfc3339(), "2026-01-01T09:00:00+00:00");
    }

    #[test]
    fn validation_refuses_what_the_clock_could_not_read() {
        let mut bad_zone = automation("a", None);
        bad_zone.timezone = "Middle/Earth".to_string();
        assert!(validate(&bad_zone).is_err());

        let bad_cron = automation("a", Some("not a cron"));
        assert!(validate(&bad_cron).is_err());

        assert!(validate(&automation("a", Some("*/5 * * * *"))).is_ok());
    }

    #[test]
    fn a_disabled_automation_has_no_next_occurrence() {
        let conn = store();
        let mut disabled = automation("a", Some("0 9 * * *"));
        disabled.enabled = false;
        save(&conn, "/p", &disabled).expect("save");
        save(&conn, "/p", &automation("b", Some("0 9 * * *"))).expect("save");

        let listed = list(&conn, "/p").expect("list");
        let by_id = |id: &str| listed.iter().find(|a| a.id == id).expect("present").clone();
        assert!(by_id("a").next_due_at.is_none());
        assert!(by_id("b").next_due_at.is_some());
        assert_eq!(list_scheduled(&conn).expect("scheduled").len(), 1);
    }

    #[test]
    fn a_run_outlives_the_automation_that_produced_it() {
        let conn = store();
        let saved = save(&conn, "/p", &automation("a", None)).expect("save");
        let run = start_run(&conn, &saved, RunTrigger::Schedule).expect("start");
        attach_session(
            &conn,
            &run.id,
            "session-1",
            "agent-session-1",
            "claude-acp",
            "/p",
            true,
        )
        .expect("attach");
        delete(&conn, "a").expect("delete");

        let runs = list_runs(&conn, "/p", None).expect("runs");
        assert_eq!(runs.len(), 1);
        assert_eq!(runs[0].automation_name, "Automation a");
        assert_eq!(runs[0].session_id.as_deref(), Some("session-1"));
        // The three below are what a closed session is reopened from, so a run keeps them even
        // after the automation that produced it is gone.
        assert_eq!(runs[0].agent_session_id.as_deref(), Some("agent-session-1"));
        assert_eq!(runs[0].agent_id.as_deref(), Some("claude-acp"));
        assert_eq!(runs[0].can_reload, Some(true));
    }

    #[test]
    fn a_run_list_survives_a_flag_stored_as_text() {
        // What an earlier migration left behind: `can_reload` added as TEXT, so `1` became `"1"`,
        // and the strict read that followed failed every run list on that machine.
        let conn = Connection::open_in_memory().expect("in-memory database");
        let migrated =
            V1_AUTOMATIONS.replace("can_reload        INTEGER", "can_reload        TEXT");
        assert_ne!(
            migrated, V1_AUTOMATIONS,
            "the column this test is about has moved"
        );
        conn.execute_batch(&migrated).expect("schema");
        conn.execute_batch(crate::bots::V2_BOTS).expect("bots");
        conn.execute_batch(V3_GATED_RUNS).expect("gated runs");
        conn.execute_batch(V4_RUN_CHECKS).expect("checks");
        conn.execute_batch(V5_RUN_BOTS).expect("run bots");

        let saved = save(&conn, "/p", &automation("a", None)).expect("save");
        let run = start_run(&conn, &saved, RunTrigger::Schedule).expect("start");
        attach_session(&conn, &run.id, "s", "as", "claude", "/p", true).expect("attach");
        let stored: String = conn
            .query_row("SELECT typeof(can_reload) FROM runs", [], |row| row.get(0))
            .expect("type");
        assert_eq!(stored, "text");

        let runs = list_runs(&conn, "/p", None).expect("the list still reads");
        assert_eq!(runs[0].can_reload, Some(true));
    }
    #[test]
    fn history_is_trimmed_only_past_both_limits_and_numbers_are_never_reused() {
        let conn = store();
        let saved = save(&conn, "/p", &automation("a", None)).expect("save");
        let now = Utc::now();
        let mut runs = Vec::new();
        for days_ago in [200, 150, 100, 10, 0] {
            let run = start_run(&conn, &saved, RunTrigger::Schedule).expect("start");
            finish_run(&conn, &run.id, AutomationRunStatus::Succeeded, None, None).expect("finish");
            let started = (now - chrono::Duration::days(days_ago)).to_rfc3339();
            conn.execute(
                "UPDATE runs SET started_at = ? WHERE id = ?",
                params![started, run.id],
            )
            .expect("age");
            runs.push(run);
        }

        // The default: past the newest 50 and older than 90 days. Five runs are all within 50.
        assert!(expired_runs(&conn, "/p", now).expect("default").is_empty());

        set_retention(
            &conn,
            "/p",
            RunRetention {
                keep_last: Some(2),
                max_age_days: Some(120),
            },
        )
        .expect("set");
        let expired: Vec<_> = expired_runs(&conn, "/p", now)
            .expect("expired")
            .into_iter()
            .map(|run| run.id)
            .collect();
        // 100 days old is past the newest two but not past 120 days, so it stays.
        assert_eq!(expired, vec![runs[1].id.clone(), runs[0].id.clone()]);

        set_retention(
            &conn,
            "/p",
            RunRetention {
                keep_last: None,
                max_age_days: None,
            },
        )
        .expect("keep everything");
        assert!(expired_runs(&conn, "/p", now).expect("none").is_empty());

        delete_run(&conn, &runs[4].id).expect("delete the newest");
        let next = start_run(&conn, &saved, RunTrigger::Schedule).expect("start");
        assert_eq!(next.ordinal, Some(6));
    }

    #[test]
    fn a_renamed_automation_keeps_naming_its_worktrees_the_same_way() {
        let conn = store();
        let saved = save(&conn, "/p", &automation("a", None)).expect("save");
        let first = start_run(&conn, &saved, RunTrigger::Schedule).expect("start");
        assert_eq!(worktree_slug(&conn, &saved).expect("slug"), "automation-a");
        assert_eq!(first.ordinal, Some(1));

        // A run happened, and then the automation was renamed. The directory the first run made is
        // still on disk under the old slug, so the next run must not start naming things anew.
        let mut renamed = saved.clone();
        renamed.name = "Something else entirely".to_string();
        let renamed = save(&conn, "/p", &renamed).expect("rename");

        let second = start_run(&conn, &renamed, RunTrigger::Schedule).expect("start");
        assert_eq!(
            worktree_slug(&conn, &renamed).expect("slug"),
            "automation-a"
        );
        assert_eq!(second.ordinal, Some(2));

        // Recreated under the same name, it is a new automation and counts from 1 again.
        let mut again = automation("b", None);
        again.name = saved.name.clone();
        let recreated = save(&conn, "/p", &again).expect("recreate");
        let fresh = start_run(&conn, &recreated, RunTrigger::Schedule).expect("start");
        assert_eq!(fresh.ordinal, Some(1));
    }

    #[test]
    fn a_removed_worktree_stops_being_something_to_deal_with() {
        let conn = store();
        let saved = save(&conn, "/p", &automation("a", None)).expect("save");
        let run = start_run(&conn, &saved, RunTrigger::Schedule).expect("start");
        attach_worktree(
            &conn,
            &run.id,
            "/p/.maestro/worktrees/automation-a-0",
            "maestro/a-0",
            "main",
        )
        .expect("attach");
        finish_run(&conn, &run.id, AutomationRunStatus::Succeeded, None, None).expect("finish");

        assert_eq!(
            runs_with_unsettled_worktrees(&conn)
                .expect("unsettled")
                .len(),
            1
        );

        let kept = settle_worktree(&conn, &run.id, Some("it has uncommitted changes"))
            .expect("settle")
            .expect("the run");
        assert_eq!(
            kept.worktree_kept.as_deref(),
            Some("it has uncommitted changes")
        );
        assert!(
            kept.worktree_path.is_some(),
            "a kept worktree is still there"
        );
        // Settled either way, so the startup sweep does not keep looking at it.
        assert!(runs_with_unsettled_worktrees(&conn)
            .expect("unsettled")
            .is_empty());

        let removed = settle_worktree(&conn, &run.id, None)
            .expect("settle")
            .expect("the run");
        assert!(
            removed.worktree_path.is_none(),
            "nothing left to adopt or warn about"
        );
        assert!(removed.worktree_kept.is_none());
    }

    #[test]
    fn an_interrupted_run_does_not_stay_running() {
        let conn = store();
        let saved = save(&conn, "/p", &automation("a", None)).expect("save");
        let run = start_run(&conn, &saved, RunTrigger::Manual).expect("start");
        attach_session(
            &conn,
            &run.id,
            "session-1",
            "agent-session-1",
            "claude-acp",
            "/p",
            true,
        )
        .expect("attach");
        assert!(run_for_session(&conn, "session-1").is_some());

        assert_eq!(fail_interrupted_runs(&conn).expect("sweep"), 1);
        assert!(run_for_session(&conn, "session-1").is_none());
        assert_eq!(
            list_runs(&conn, "/p", None).expect("runs")[0].status,
            AutomationRunStatus::Failed
        );
    }

    #[test]
    fn only_finished_runs_name_their_sessions() {
        let conn = store();
        let saved = save(&conn, "/p", &automation("a", None)).expect("save");
        let attach = |run: &AutomationRun, number: u32| {
            attach_session(
                &conn,
                &run.id,
                &format!("session-{number}"),
                &format!("agent-session-{number}"),
                "claude-acp",
                "/p",
                true,
            )
            .expect("attach");
        };
        let finished = start_run(&conn, &saved, RunTrigger::Manual).expect("start");
        attach(&finished, 1);
        finish_run(
            &conn,
            &finished.id,
            AutomationRunStatus::Succeeded,
            None,
            None,
        )
        .expect("end");
        let running = start_run(&conn, &saved, RunTrigger::Manual).expect("start");
        attach(&running, 2);
        start_run(&conn, &saved, RunTrigger::Manual).expect("a run with no session yet");

        let expected = vec![("claude-acp".to_string(), "agent-session-1".to_string())];
        assert_eq!(finished_run_sessions(&conn, None).expect("all"), expected);
        assert_eq!(
            finished_run_sessions(&conn, Some(("claude-acp", "agent-session-1"))).expect("one"),
            expected
        );
        assert!(
            finished_run_sessions(&conn, Some(("claude-acp", "agent-session-2")))
                .expect("running")
                .is_empty()
        );
    }
}
