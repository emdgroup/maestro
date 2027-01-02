//! A bot's memory tidy-up: a run of a hidden automation (`AutomationKind::MemoryTidy`) whose only
//! tool is `rewrite_memory`. See phase 4 of `docs/bots-plan.md`.
//!
//! Every permission request the session makes is refused but the one for `rewrite_memory`, and the
//! gateway refuses every other Maestro tool. The rewrite is checked here before anything is written:
//! an answer that empties the memory or keeps less than half its lines is refused, and the run
//! fails. A line written or removed while it ran stays so, whatever it answers. What it replaces is kept in the bot's `.history/`, one JSON file per tidy-up, for Undo.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::SystemTime;

use chrono::Utc;
use maestro_protocol::{
    Automation, AutomationKind, AutomationWorkspace, Bot, HostToolCall, MemoryTidy, TidiedFile,
};
use rusqlite::Connection;
use serde_json::Value;

pub const ID_PREFIX: &str = "memory-tidy-";
/// Nightly, after 03:00 in the server's zone.
const NIGHTLY: &str = "0 3 * * *";
/// How many tidy-ups each bot's `.history/` keeps.
const KEPT: usize = 10;
/// Touched whenever a tidy-up ends or is undone: memory written after it is what a tidy-up is for.
const CHECKED: &str = "checked";

#[derive(Clone, Copy, PartialEq)]
enum State {
    Running,
    Applied,
    Refused,
}

// ponytail: process-wide map beside `look_around::SESSIONS`, never pruned: one entry per tidy-up
// since the daemon started.
static SESSIONS: LazyLock<Mutex<HashMap<String, (State, String)>>> =
    LazyLock::new(Default::default);

/// The prompt each running tidy-up was given, which holds every memory line it was shown.
static SHOWN: LazyLock<Mutex<HashMap<String, String>>> = LazyLock::new(Default::default);

/// Note that the session is a tidy-up's, started with `prompt`.
pub fn mark(session_id: &str, prompt: &str) {
    SHOWN
        .lock()
        .unwrap()
        .insert(session_id.to_string(), prompt.to_string());
    set(session_id, State::Running, String::new());
}

/// Whether the session is a tidy-up's.
pub fn is(session_id: &str) -> bool {
    SESSIONS.lock().unwrap().contains_key(session_id)
}

/// Why the tidy-up must fail: it was refused, and never applied a rewrite after.
pub fn failure(session_id: &str) -> Option<String> {
    match SESSIONS.lock().unwrap().get(session_id) {
        Some((State::Refused, why)) => Some(why.clone()),
        _ => None,
    }
}

fn set(session_id: &str, state: State, why: String) {
    SESSIONS
        .lock()
        .unwrap()
        .insert(session_id.to_string(), (state, why));
}

/// Give `bot` its tidy-up, nightly, if it has none.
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
            name: "Memory tidy-up".to_string(),
            prompt: String::new(),
            agent_id: bot.agent_id.clone(),
            cron: Some(NIGHTLY.to_string()),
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
            kind: AutomationKind::MemoryTidy,
            check: None,
        },
    )
    .map(|_| ())
}

/// Every bot made before tidy-ups existed gets one too. Run once when the store opens.
pub fn ensure_all(conn: &Connection) -> Result<(), String> {
    for bot in crate::bots_summary::all_bots(conn)? {
        ensure(conn, &bot)?;
    }
    Ok(())
}

fn history(home: &Path) -> PathBuf {
    home.join(".history")
}

/// The memory files, `MEMORY.md` first, then the topic files by name, as home-relative paths.
fn files(home: &Path) -> Vec<(String, String)> {
    let mut topics: Vec<String> = std::fs::read_dir(home.join("memory"))
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            name.ends_with(".md").then(|| format!("memory/{name}"))
        })
        .collect();
    topics.sort();
    std::iter::once("MEMORY.md".to_string())
        .chain(topics)
        .map(|path| {
            let text = std::fs::read_to_string(home.join(&path)).unwrap_or_default();
            (path, text)
        })
        .collect()
}

fn lines(text: &str) -> impl Iterator<Item = &str> {
    text.lines()
        .map(str::trim_end)
        .filter(|l| !l.trim().is_empty())
}

fn modified(path: &Path) -> Option<SystemTime> {
    std::fs::metadata(path).and_then(|m| m.modified()).ok()
}

/// Whether the bot's memory changed since its last tidy-up ended, or, before its first, holds
/// anything at all.
pub fn worth_running(home: &Path) -> bool {
    let memory = files(home);
    match modified(&history(home).join(CHECKED)) {
        None => memory.iter().any(|(_, text)| lines(text).next().is_some()),
        Some(checked) => memory
            .iter()
            .any(|(path, _)| modified(&home.join(path)).is_some_and(|at| at > checked)),
    }
}

fn touch_checked(home: &Path) {
    let dir = history(home);
    if let Err(e) = std::fs::create_dir_all(&dir)
        .and_then(|()| std::fs::write(dir.join(CHECKED), Utc::now().to_rfc3339()))
    {
        crate::helpers::send_diag("warn", format!("[memory-tidy] cannot mark {dir:?}: {e}"));
    }
}

/// The tidy-up as it runs: on its bot's agent and model, in the repository, asked to tidy the
/// memory files as they are now.
pub fn as_run(conn: &Connection, mut automation: Automation) -> Result<Automation, String> {
    let bot_id = automation.bot_id.clone().ok_or("A tidy-up needs a bot")?;
    let bot = crate::bots::get(conn, &bot_id)?.ok_or("This tidy-up's bot no longer exists")?;
    automation.prompt = prompt(&crate::bots::home(&bot.project_path, &bot.slug));
    automation.agent_id = bot.agent_id;
    automation.model = bot.model;
    automation.effort = bot.effort;
    automation.permission_mode = None;
    automation.workspace = AutomationWorkspace::Repository;
    Ok(automation)
}

/// The bot's home, for an automation of one.
pub fn home_of(conn: &Connection, automation_id: &str) -> Option<PathBuf> {
    let automation = crate::automations::get(conn, automation_id).ok()??;
    let bot = crate::bots::get(conn, automation.bot_id.as_deref()?).ok()??;
    Some(crate::bots::home(&bot.project_path, &bot.slug))
}

fn prompt(home: &Path) -> String {
    let files: String = files(home)
        .iter()
        .map(|(path, text)| format!("### {path}\n\n```text\n{}\n```\n\n", text.trim()))
        .collect();
    format!(
        "This is a memory tidy-up. Below is every file of your memory. Tidy it so it stays short \
         and true: merge duplicates, drop lines that no longer hold or that a later line \
         supersedes, and move details out of MEMORY.md into topic files (`memory/<topic>.md`) \
         when MEMORY.md grows long, leaving one line there that says where they went.\n\n\
         Keep every line in the form `- <date> · <text> · <where>`. Keep a line you do not change \
         exactly as it is. A line you merge or rewrite takes the newest date of the lines it \
         replaces, and `tidy-up` as its where. Never add anything you did not already remember.\n\n\
         Call `rewrite_memory` once, with the whole new contents of each file you change and one \
         sentence saying what you did. Leave out a file you do not change; give a topic file empty \
         contents to delete it. An answer that keeps less than half of the lines is refused. \
         Every other tool is refused too. When nothing needs tidying, end your turn without \
         calling it.\n\n{files}"
    )
}

/// The option to answer a tidy-up's permission request with: an allow for `rewrite_memory`, a
/// refusal for everything else.
pub fn decide(payload: &Value) -> Option<String> {
    let call = payload.get("toolCall");
    let names_it = |pointer: &str| {
        call.and_then(|c| c.pointer(pointer))
            .and_then(Value::as_str)
            .is_some_and(|name| name == "mcp__maestro__rewrite_memory")
    };
    let allowed = names_it("/title") || names_it("/name") || names_it("/_meta/claudeCode/toolName");
    payload
        .get("options")?
        .as_array()?
        .iter()
        .find(|option| {
            option
                .get("kind")
                .and_then(Value::as_str)
                .is_some_and(|kind| {
                    if allowed {
                        kind == "allow_once"
                    } else {
                        kind.contains("reject")
                    }
                })
        })?
        .get("optionId")?
        .as_str()
        .map(str::to_string)
}

/// A path `rewrite_memory` may write: `MEMORY.md`, or a topic file named as `remember` names them.
fn valid_path(path: &str) -> bool {
    path == "MEMORY.md"
        || path
            .strip_prefix("memory/")
            .and_then(|name| name.strip_suffix(".md"))
            .is_some_and(|topic| !topic.is_empty() && crate::worktree::slugify(topic) == topic)
}

/// Check and apply one rewrite into `home`, recording it under `run_id`. Answers with what changed.
/// `shown` is the prompt the tidy-up was given: a line on disk that is not in it was written since
/// and is kept, and a line of it no longer on disk was removed since and does not come back.
pub fn rewrite(
    home: &Path,
    run_id: &str,
    shown: &str,
    arguments: &Value,
) -> Result<MemoryTidy, String> {
    let note = arguments
        .get("note")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or_default()
        .to_string();
    let mut wanted: Vec<(String, String)> = arguments
        .get("files")
        .and_then(Value::as_array)
        .ok_or("`files` must be a list of {path, content}")?
        .iter()
        .map(|file| {
            let path = file.get("path").and_then(Value::as_str).unwrap_or_default();
            let content = file.get("content").and_then(Value::as_str);
            match content {
                Some(content) if valid_path(path) => Ok((path.to_string(), content.to_string())),
                _ => Err(format!(
                    "'{path}' is not a memory file: write MEMORY.md or memory/<topic>.md, with content"
                )),
            }
        })
        .collect::<Result<_, _>>()?;
    if wanted.is_empty() {
        return Err("Name at least one file, or end your turn when nothing needs tidying".into());
    }
    if wanted
        .iter()
        .any(|(path, text)| path == "MEMORY.md" && text.trim().is_empty())
    {
        return Err("MEMORY.md cannot be emptied".to_string());
    }
    if let Some(line) = wanted
        .iter()
        .flat_map(|(_, text)| lines(text))
        .find(|line| crate::bot_memory::looks_like_secret(line))
    {
        return Err(format!(
            "This line looks like a secret, and secrets are never stored: {line}"
        ));
    }

    let current: HashMap<String, String> = files(home).into_iter().collect();
    let shown: HashSet<&str> = lines(shown).map(str::trim).collect();
    let on_disk: HashSet<&str> = current
        .values()
        .flat_map(|text| lines(text))
        .map(str::trim)
        .collect();
    for (path, text) in &mut wanted {
        let removed = |line: &str| shown.contains(line) && !on_disk.contains(line);
        let mut kept: Vec<&str> = text.lines().filter(|l| !removed(l.trim())).collect();
        let since = lines(current.get(path).map_or("", String::as_str))
            .filter(|l| !shown.contains(l.trim()) && !text.contains(*l));
        kept.extend(since);
        *text = kept.join("\n");
    }
    let count = |text: &str| lines(text).count();
    let before: usize = current.values().map(|text| count(text)).sum();
    let after: usize = current
        .iter()
        .filter(|(path, _)| !wanted.iter().any(|(p, _)| p == *path))
        .map(|(_, text)| count(text))
        .chain(wanted.iter().map(|(_, text)| count(text)))
        .sum();
    if after == 0 || after * 2 < before {
        return Err(format!(
            "Refused: this keeps {after} of {before} lines, and a tidy-up may not drop more than \
             half. Nothing was changed."
        ));
    }

    let tidy = MemoryTidy {
        run_id: run_id.to_string(),
        at: Utc::now().to_rfc3339(),
        note,
        files: wanted
            .iter()
            .map(|(path, text)| TidiedFile {
                path: path.clone(),
                before: current.get(path).filter(|t| !t.is_empty()).cloned(),
                after: (!text.trim().is_empty()).then(|| format!("{}\n", text.trim_end())),
            })
            .filter(|file| file.before != file.after)
            .collect(),
        undone: false,
    };
    if tidy.files.is_empty() {
        return Err("Nothing in this differs from the memory as it is".to_string());
    }
    record(home, &tidy)?;
    write(home, &tidy.files, |file| file.after.as_deref())?;
    Ok(tidy)
}

fn write<'a>(
    home: &Path,
    files: &'a [TidiedFile],
    side: impl Fn(&'a TidiedFile) -> Option<&'a str>,
) -> Result<(), String> {
    for file in files {
        let path = home.join(&file.path);
        let result = match side(file) {
            Some(text) => path
                .parent()
                .map_or(Ok(()), std::fs::create_dir_all)
                .and_then(|()| std::fs::write(&path, text)),
            None => match std::fs::remove_file(&path) {
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
                other => other,
            },
        };
        result.map_err(|e| format!("cannot write {path:?}: {e}"))?;
    }
    Ok(())
}

fn record_path(home: &Path, tidy: &MemoryTidy) -> PathBuf {
    let stamp: String = tidy
        .at
        .chars()
        .filter(char::is_ascii_digit)
        .take(14)
        .collect();
    history(home).join(format!("{stamp}-{}.json", tidy.run_id))
}

/// Write `tidy`'s record, and drop the oldest past [`KEPT`].
fn record(home: &Path, tidy: &MemoryTidy) -> Result<(), String> {
    let dir = history(home);
    std::fs::create_dir_all(&dir).map_err(|e| format!("cannot create {dir:?}: {e}"))?;
    let json = serde_json::to_string_pretty(tidy).map_err(|e| e.to_string())?;
    let path = record_path(home, tidy);
    std::fs::write(&path, json).map_err(|e| format!("cannot write {path:?}: {e}"))?;
    let records = records(home);
    for old in records.iter().skip(KEPT) {
        let _ = std::fs::remove_file(old);
    }
    Ok(())
}

/// The record files, newest first.
fn records(home: &Path) -> Vec<PathBuf> {
    let mut records: Vec<PathBuf> = std::fs::read_dir(history(home))
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "json"))
        .collect();
    records.sort();
    records.reverse();
    records
}

/// The bot's last tidy-up that changed anything, undone or not.
pub fn last(home: &Path) -> Option<MemoryTidy> {
    let path = records(home).into_iter().next()?;
    serde_json::from_str(&std::fs::read_to_string(path).ok()?).ok()
}

/// Lines out and in, as `−3 +1`.
pub fn delta(tidy: &MemoryTidy) -> String {
    let (mut out, mut ins) = (0, 0);
    for file in &tidy.files {
        let before: Vec<&str> = lines(file.before.as_deref().unwrap_or_default()).collect();
        let after: Vec<&str> = lines(file.after.as_deref().unwrap_or_default()).collect();
        out += before.iter().filter(|l| !after.contains(l)).count();
        ins += after.iter().filter(|l| !before.contains(l)).count();
    }
    format!("\u{2212}{out} +{ins}")
}

/// Put back what the last tidy-up replaced. A line written since it, by `remember` or by hand, is
/// kept after what comes back.
pub fn undo(home: &Path) -> Result<(), String> {
    let mut tidy = last(home).ok_or("This bot has no tidy-up to undo")?;
    if tidy.undone {
        return Err("The last tidy-up is already undone".to_string());
    }
    let restored: Vec<TidiedFile> = tidy
        .files
        .iter()
        .map(|file| {
            let now = std::fs::read_to_string(home.join(&file.path)).unwrap_or_default();
            let tidied: Vec<&str> = lines(file.after.as_deref().unwrap_or_default()).collect();
            let since: Vec<&str> = lines(&now).filter(|l| !tidied.contains(l)).collect();
            let mut text = file.before.clone().unwrap_or_default();
            if !since.is_empty() {
                if !text.is_empty() && !text.ends_with('\n') {
                    text.push('\n');
                }
                text.push_str(&since.join("\n"));
                text.push('\n');
            }
            TidiedFile {
                path: file.path.clone(),
                before: None,
                after: (!text.is_empty()).then_some(text),
            }
        })
        .collect();
    write(home, &restored, |file| file.after.as_deref())?;
    tidy.undone = true;
    let json = serde_json::to_string_pretty(&tidy).map_err(|e| e.to_string())?;
    let path = record_path(home, &tidy);
    std::fs::write(&path, json).map_err(|e| format!("cannot write {path:?}: {e}"))?;
    touch_checked(home);
    Ok(())
}

/// `rewrite_memory`, called from the tidy-up's own session.
pub async fn rewrite_call(
    call: &HostToolCall,
    store: Option<&crate::automation_runner::Store>,
) -> Result<String, String> {
    if SESSIONS.lock().unwrap().get(&call.session_id).map(|s| s.0) == Some(State::Applied) {
        return Err("Memory was already rewritten in this tidy-up; end your turn".to_string());
    }
    let store = store.ok_or(crate::automations::UNAVAILABLE)?;
    let (run, home) = {
        let conn = store.lock().await;
        let run = crate::automations::run_for_session(&conn, &call.session_id)
            .ok_or("This tidy-up's run is no longer open")?;
        let home = home_of(&conn, &run.automation_id).ok_or("This tidy-up's bot is gone")?;
        (run, home)
    };
    let shown = SHOWN.lock().unwrap().get(&call.session_id).cloned();
    let shown = shown.ok_or("This tidy-up has already ended")?;
    match rewrite(&home, &run.id, &shown, &call.arguments) {
        Ok(tidy) => {
            set(&call.session_id, State::Applied, String::new());
            Ok(format!("Memory rewritten: {} lines.", delta(&tidy)))
        }
        Err(e) => {
            set(&call.session_id, State::Refused, e.clone());
            Err(e)
        }
    }
}

/// A tidy-up's turn ended: one that did not fail has looked at the memory as it is now.
pub async fn finished(
    store: &crate::automation_runner::Store,
    session_id: &str,
    automation_id: &str,
    ok: bool,
) {
    SHOWN.lock().unwrap().remove(session_id);
    if !ok {
        return;
    }
    if let Some(home) = home_of(&*store.lock().await, automation_id) {
        touch_checked(&home);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn home() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("MEMORY.md"),
            "- 2026-12-01 · a · x\n- 2026-12-02 · a again · y\n- 2026-12-03 · b · z\n- 2026-12-04 · c · z\n",
        )
        .unwrap();
        dir
    }

    fn args(files: Value) -> Value {
        json!({ "note": "Merged a.", "files": files })
    }

    #[test]
    fn a_rewrite_is_checked_kept_and_undone_keeping_later_lines() {
        let dir = home();
        let home = dir.path();
        let shown = prompt(home);
        assert!(worth_running(home));

        let refused = rewrite(
            home,
            "r1",
            &shown,
            &args(json!([{ "path": "MEMORY.md", "content": "- 2026-12-04 · c · z" }])),
        );
        assert!(refused.unwrap_err().contains("keeps 1 of 4"));
        assert!(rewrite(
            home,
            "r1",
            &shown,
            &args(json!([{ "path": "../x.md", "content": "y" }]))
        )
        .is_err());
        assert!(rewrite(
            home,
            "r1",
            &shown,
            &args(json!([{ "path": "MEMORY.md", "content": "" }]))
        )
        .is_err());

        let tidy = rewrite(
            home,
            "r1",
            &shown,
            &args(json!([
                { "path": "MEMORY.md", "content": "- 2026-12-02 · a, twice · tidy-up\n- 2026-12-04 · c · z\nb: see memory/topic.md" },
                { "path": "memory/topic.md", "content": "- 2026-12-03 · b · z" }
            ])),
        )
        .unwrap();
        assert_eq!(delta(&tidy), "\u{2212}3 +3");
        assert_eq!(tidy.files[1].before, None);
        assert!(home.join("memory/topic.md").exists());
        assert_eq!(last(home).unwrap().run_id, "r1");

        touch_checked(home);
        assert!(!worth_running(home));
        std::thread::sleep(std::time::Duration::from_millis(20));
        let mut text = std::fs::read_to_string(home.join("MEMORY.md")).unwrap();
        text.push_str("- 2026-12-05 · d · w\n");
        std::fs::write(home.join("MEMORY.md"), text).unwrap();
        assert!(worth_running(home));

        undo(home).unwrap();
        let memory = std::fs::read_to_string(home.join("MEMORY.md")).unwrap();
        assert!(memory.starts_with("- 2026-12-01 · a · x\n"));
        assert!(memory.ends_with("- 2026-12-04 · c · z\n- 2026-12-05 · d · w\n"));
        assert!(!home.join("memory/topic.md").exists());
        assert!(last(home).unwrap().undone);
        assert!(undo(home).is_err());
    }

    #[test]
    fn a_rewrite_keeps_what_changed_while_it_was_written() {
        let dir = home();
        let home = dir.path();
        let shown = prompt(home);
        // While the agent thinks: `d` is remembered and `c` forgotten.
        std::fs::write(
            home.join("MEMORY.md"),
            "- 2026-12-01 · a · x\n- 2026-12-02 · a again · y\n- 2026-12-03 · b · z\n- 2026-12-05 · d · w\n",
        )
        .unwrap();
        rewrite(
            home,
            "r1",
            &shown,
            &args(json!([{
                "path": "MEMORY.md",
                "content": "- 2026-12-02 · a, twice · tidy-up\n- 2026-12-03 · b · z\n- 2026-12-04 · c · z"
            }])),
        )
        .unwrap();
        assert_eq!(
            std::fs::read_to_string(home.join("MEMORY.md")).unwrap(),
            "- 2026-12-02 · a, twice · tidy-up\n- 2026-12-03 · b · z\n- 2026-12-05 · d · w\n"
        );
    }

    #[test]
    fn only_rewrite_memory_is_allowed() {
        let options = json!([
            { "optionId": "always", "kind": "allow_always" },
            { "optionId": "once", "kind": "allow_once" },
            { "optionId": "no", "kind": "reject_once" }
        ]);
        let ask = |call: Value| decide(&json!({ "toolCall": call, "options": options }));
        assert_eq!(
            ask(json!({ "title": "mcp__maestro__rewrite_memory" })).as_deref(),
            Some("once")
        );
        assert_eq!(ask(json!({ "kind": "read" })).as_deref(), Some("no"));
        assert_eq!(
            ask(json!({ "title": "mcp__maestro__remember" })).as_deref(),
            Some("no")
        );
    }
}
