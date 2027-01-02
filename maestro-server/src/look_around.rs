//! A bot's look-around: a read-only run of a hidden automation (`AutomationKind::LookAround`) whose
//! only output is suggestions. See phase 3 of `docs/bots-plan.md`.
//!
//! Read-only is held twice: the session gets a mode that asks before acting, and every request it
//! makes is answered here, reads and an allowlist of read-only commands allowed, the rest refused.
//! The gateway refuses every Maestro tool but `suggest` and the ones that only read.

use std::collections::HashSet;
use std::sync::{LazyLock, Mutex};

use chrono::Utc;
use maestro_protocol::{
    Automation, AutomationRun, AutomationWorkspace, CreateTaskRequest, ProjectRef, ServerRequest,
    ServerResponse, SettleSuggestionRequest, Suggestion, SuggestionState, Task, TaskStatus,
    TaskUpdate, UpdateTaskRequest, WorkspaceMode,
};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;

use crate::helpers::broadcast;
use crate::project_path::canonical_project_path;
use crate::task_store::requests::answer_into;

/// How many suggestions one look-around may make.
const MAX_PER_RUN: i64 = 5;
/// How many started and dismissed titles each look-around is told, newest first.
const TITLES_TOLD: i64 = 50;

/// The Maestro tools a look-around may call: `suggest`, and the ones that only read.
pub const ALLOWED_TOOLS: [&str; 12] = [
    "suggest",
    "list_tasks",
    "get_task",
    "loop_status",
    "list_automations",
    "get_automation",
    "list_automation_runs",
    "get_automation_run",
    "list_templates",
    "get_template",
    "list_prompts",
    "get_prompt",
];

/// The commands a look-around may run, as their first words. Anything chaining, substituting or
/// redirecting is refused before this is consulted.
const READ_COMMANDS: [&[&str]; 18] = [
    &["gh", "pr", "view"],
    &["gh", "pr", "list"],
    &["gh", "pr", "checks"],
    &["gh", "pr", "diff"],
    &["gh", "issue", "view"],
    &["gh", "issue", "list"],
    &["gh", "run", "view"],
    &["gh", "run", "list"],
    &["glab", "mr", "view"],
    &["glab", "mr", "list"],
    &["glab", "issue", "view"],
    &["glab", "issue", "list"],
    &["git", "log"],
    &["git", "show"],
    &["git", "diff"],
    &["git", "status"],
    &["git", "ls-files"],
    &["git", "branch"],
];

// ponytail: process-wide set beside `asks::WAITING`, never pruned; a look-around session that is
// joined later stays read-only, and the set holds one id per look-around since the daemon started.
static SESSIONS: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(Default::default);

pub fn mark(session_id: &str) {
    SESSIONS.lock().unwrap().insert(session_id.to_string());
}

/// Whether the session is a look-around's.
pub fn is(session_id: &str) -> bool {
    SESSIONS.lock().unwrap().contains(session_id)
}

/// The mode a look-around session runs in: one that asks before acting, so every request reaches
/// [`decide`]. `default` first, since it lets the Maestro tools through to be asked about.
pub fn mode(mode_ids: &[String]) -> Option<String> {
    ["default", "readonly", "plan"]
        .into_iter()
        .find(|mode| mode_ids.iter().any(|id| id == mode))
        .map(str::to_string)
}

/// The look-around as it runs: on its bot's agent and model, in the repository, asked the prompt
/// composed now. The automation's own `prompt` is the focus.
pub fn as_run(conn: &Connection, mut automation: Automation) -> Result<Automation, String> {
    let bot_id = automation
        .bot_id
        .clone()
        .ok_or("A look-around needs a bot")?;
    let bot = crate::bots::get(conn, &bot_id)?.ok_or("This look-around's bot no longer exists")?;
    automation.prompt = prompt(conn, &bot_id, &automation.prompt);
    automation.agent_id = bot.agent_id;
    automation.model = bot.model;
    automation.effort = bot.effort;
    automation.permission_mode = None;
    automation.workspace = AutomationWorkspace::Repository;
    Ok(automation)
}

/// A look-around's turn ended. One that succeeded replaces what the bot suggested before; one that
/// failed retires nothing. Either way its suggestions are shown.
pub async fn finished(
    store: &crate::automation_runner::Store,
    stdout: &crate::ClientOut,
    run: &AutomationRun,
    succeeded: bool,
) {
    if succeeded {
        let conn = store.lock().await;
        let bot_id = crate::automations::get(&conn, &run.automation_id)
            .ok()
            .flatten()
            .and_then(|automation| automation.bot_id);
        if let Some(bot_id) = bot_id {
            if let Err(e) = retire_others(&conn, &bot_id, &run.id) {
                crate::helpers::send_diag("warn", format!("[look-around] {e}"));
            }
        }
    }
    broadcast(stdout, changed(run.project_path.clone())).await;
}

/// Whether a shell command only reads.
pub fn read_only_command(command: &str) -> bool {
    if command
        .chars()
        .any(|c| matches!(c, '|' | '&' | ';' | '>' | '<' | '`' | '$' | '\n'))
    {
        return false;
    }
    let mut words: Vec<&str> = command.split_whitespace().collect();
    // `rtk` and `rtk proxy` only run the command after them, condensing its output.
    if words.first() == Some(&"rtk") {
        let skip = if words.get(1) == Some(&"proxy") { 2 } else { 1 };
        words.drain(..skip);
    }
    READ_COMMANDS
        .iter()
        .any(|prefix| words.len() >= prefix.len() && words[..prefix.len()] == **prefix)
        && (words[0] != "git" || git_only_reads(&words[1..]))
}

/// Whether an allowed git subcommand keeps to reading: `--output` writes a file, and `git branch`
/// makes, moves and deletes branches unless it is told to list them.
fn git_only_reads(words: &[&str]) -> bool {
    /// What `git branch` may be told without a name after it.
    const FLAGS: [&str; 10] = [
        "-a",
        "--all",
        "-r",
        "--remotes",
        "-v",
        "-vv",
        "--verbose",
        "--show-current",
        "--sort",
        "--format",
    ];
    /// With one of these a bare word is a pattern or a commit. Without, it names a new branch.
    const LISTS: [&str; 6] = [
        "--list",
        "--contains",
        "--no-contains",
        "--merged",
        "--no-merged",
        "--points-at",
    ];
    // As git gets them: the shell takes quotes and escapes out of a word.
    let words: Vec<String> = words
        .iter()
        .map(|word| word.replace(['"', '\'', '\\', '^'], ""))
        .collect();
    let names: Vec<&str> = words
        .iter()
        .map(|word| word.split('=').next().unwrap_or_default())
        .collect();
    // Git takes a long option cut short, and the shell can spell one with braces.
    if names.iter().any(|name| {
        name.starts_with("--ou") || (name.starts_with(['-', '{']) && name.contains('{'))
    }) {
        return false;
    }
    if names[0] != "branch" {
        return true;
    }
    let listing = names.iter().any(|name| LISTS.contains(name));
    names[1..].iter().all(|name| {
        if name.starts_with('-') {
            FLAGS.contains(name) || LISTS.contains(name)
        } else {
            listing
        }
    })
}

/// The option to answer a look-around's permission request with: an allow for a read, a search, a
/// fetch, a read-only command or a Maestro tool (which the gateway vets), else a refusal. `None`
/// when the agent offers no option of the kind wanted, which refuses too.
pub fn decide(payload: &Value) -> Option<String> {
    let call = payload.get("toolCall");
    let text = |pointer: &str| {
        call.and_then(|c| c.pointer(pointer))
            .and_then(Value::as_str)
    };
    let command = match call.and_then(|c| c.pointer("/rawInput/command")) {
        Some(Value::String(command)) => Some(command.clone()),
        Some(Value::Array(words)) => Some(
            words
                .iter()
                .filter_map(Value::as_str)
                .collect::<Vec<_>>()
                .join(" "),
        ),
        _ => None,
    };
    let maestro = |name: Option<&str>| name.is_some_and(|n| n.starts_with("mcp__maestro__"));
    let allowed = match text("/kind") {
        Some("read" | "search" | "fetch" | "think") => true,
        Some("execute") => command.as_deref().is_some_and(read_only_command),
        _ => {
            maestro(text("/title"))
                || maestro(text("/name"))
                || maestro(text("/_meta/claudeCode/toolName"))
        }
    };
    let wanted = |kind: &str| {
        if allowed {
            kind.contains("allow") && kind != "allow_always"
        } else {
            kind.contains("reject")
        }
    };
    payload
        .get("options")?
        .as_array()?
        .iter()
        .find(|option| {
            option
                .get("kind")
                .and_then(Value::as_str)
                .is_some_and(wanted)
        })?
        .get("optionId")?
        .as_str()
        .map(str::to_string)
}

/// What the look-around is asked, after the bot's preamble: the focus, what is open, started and
/// dismissed, and the rules.
pub fn prompt(conn: &Connection, bot_id: &str, focus: &str) -> String {
    let titles = |state: &str, limit: i64| -> Vec<String> {
        conn.prepare(
            "SELECT title FROM suggestions WHERE bot_id = ? AND state = ? ORDER BY id DESC LIMIT ?",
        )
        .and_then(|mut s| {
            s.query_map(params![bot_id, state, limit], |row| row.get(0))?
                .collect()
        })
        .unwrap_or_default()
    };
    let list = |titles: Vec<String>| {
        if titles.is_empty() {
            "- none".to_string()
        } else {
            titles
                .iter()
                .map(|t| format!("- {t}"))
                .collect::<Vec<_>>()
                .join("\n")
        }
    };
    let focus = match focus.trim() {
        "" => String::new(),
        focus => format!("Focus on: {focus}\n\n"),
    };
    format!(
        "This is a look-around. Look at where the project stands and suggest what the user could \
         do next. You are read-only: you may read, search, fetch, and run read-only gh, glab and \
         git commands; everything else is refused. Run each command on its own: one with a pipe, \
         `;`, `&&` or a redirect is refused whole.\n\n{focus}Call `suggest` once for each \
         suggestion, at most {MAX_PER_RUN}, then end your turn. Write `ask` as the prompt the user \
         would send, in their words. Suggest nothing when nothing is worth doing.\n\n\
         Open suggestions. Repeat one only if it still holds; the ones you do not repeat are \
         retired:\n{}\n\nAlready started, never suggest again:\n{}\n\nDismissed by the user, never \
         suggest again:\n{}",
        list(titles("open", i64::MAX)),
        list(titles("started", TITLES_TOLD)),
        list(titles("dismissed", TITLES_TOLD)),
    )
}

fn state_name(state: SuggestionState) -> &'static str {
    match state {
        SuggestionState::Open => "open",
        SuggestionState::Started => "started",
        SuggestionState::Dismissed => "dismissed",
        SuggestionState::Retired => "retired",
    }
}

pub(crate) fn from_row(row: &rusqlite::Row) -> rusqlite::Result<Suggestion> {
    let state: String = row.get("state")?;
    Ok(Suggestion {
        id: row.get("id")?,
        bot_id: row.get("bot_id")?,
        project_path: row.get("project_path")?,
        run_id: row.get("run_id")?,
        title: row.get("title")?,
        why: row.get("why")?,
        ask: row.get("ask")?,
        link: row.get("link")?,
        created_at: row.get("created_at")?,
        state: match state.as_str() {
            "started" => SuggestionState::Started,
            "dismissed" => SuggestionState::Dismissed,
            "retired" => SuggestionState::Retired,
            _ => SuggestionState::Open,
        },
        settled_at: row.get("settled_at")?,
        task_id: row.get("task_id")?,
    })
}

pub struct NewSuggestion<'a> {
    pub bot_id: &'a str,
    pub project_path: &'a str,
    pub run_id: &'a str,
}

/// Record a `suggest` call, refusing what breaks the limits or repeats what the user settled.
pub fn suggest(conn: &Connection, new: NewSuggestion, arguments: &Value) -> Result<(), String> {
    let field = |name: &str| {
        arguments
            .get(name)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
    };
    let title = field("title").ok_or("`title` is required")?;
    let why = field("why").ok_or("`why` is required")?;
    let ask = field("ask").ok_or("`ask` is required")?;
    if !(3..=255).contains(&title.chars().count()) {
        return Err("`title` must be 3 to 255 characters".to_string());
    }
    let fail = |e: rusqlite::Error| format!("cannot record the suggestion: {e}");
    let made: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM suggestions WHERE run_id = ?",
            [new.run_id],
            |row| row.get(0),
        )
        .map_err(fail)?;
    if made >= MAX_PER_RUN {
        return Err(format!(
            "A look-around makes at most {MAX_PER_RUN} suggestions. End your turn."
        ));
    }
    let settled: Option<String> = conn
        .query_row(
            "SELECT state FROM suggestions WHERE bot_id = ?1 AND lower(title) = lower(?2)
             AND (state IN ('started', 'dismissed') OR (state = 'open' AND run_id = ?3)) LIMIT 1",
            params![new.bot_id, title, new.run_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(fail)?;
    match settled.as_deref() {
        Some("started") => return Err("This was already started. Suggest something else.".into()),
        Some("dismissed") => return Err("The user dismissed this. Never suggest it again.".into()),
        Some(_) => return Err("You already suggested this in this look-around.".into()),
        None => {}
    }
    conn.execute(
        "INSERT INTO suggestions (bot_id, project_path, run_id, title, why, ask, link, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        params![
            new.bot_id,
            new.project_path,
            new.run_id,
            title,
            why,
            ask,
            field("link"),
            Utc::now().to_rfc3339()
        ],
    )
    .map(|_| ())
    .map_err(fail)
}

/// A look-around's `suggest` call, filed under its run and bot.
pub async fn suggest_call(
    call: &maestro_protocol::HostToolCall,
    automation_store: Option<&crate::automation_runner::Store>,
) -> Result<(), String> {
    let store = automation_store.ok_or(crate::automations::UNAVAILABLE)?;
    let conn = store.lock().await;
    let run = crate::automations::run_for_session(&conn, &call.session_id)
        .ok_or("This look-around's run has ended")?;
    let bot_id = crate::automations::get(&conn, &run.automation_id)?
        .and_then(|automation| automation.bot_id)
        .ok_or("This look-around has no bot")?;
    let new = NewSuggestion {
        bot_id: &bot_id,
        project_path: &run.project_path,
        run_id: &run.id,
    };
    suggest(&conn, new, &call.arguments)
}

/// Retire the bot's open suggestions that `run_id` did not make. Returns how many.
pub fn retire_others(conn: &Connection, bot_id: &str, run_id: &str) -> Result<usize, String> {
    conn.execute(
        "UPDATE suggestions SET state = 'retired', settled_at = ?
         WHERE bot_id = ? AND state = 'open' AND (run_id IS NULL OR run_id != ?)",
        params![Utc::now().to_rfc3339(), bot_id, run_id],
    )
    .map_err(|e| format!("cannot retire the old suggestions: {e}"))
}

/// The project's open suggestions, newest first.
pub fn list_open(conn: &Connection, project_path: &str) -> Result<Vec<Suggestion>, String> {
    let fail = |e: rusqlite::Error| format!("cannot list the suggestions: {e}");
    let mut statement = conn
        .prepare(
            "SELECT * FROM suggestions WHERE project_path = ? AND state = 'open' ORDER BY id DESC",
        )
        .map_err(fail)?;
    let rows = statement
        .query_map([project_path], from_row)
        .map_err(fail)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(fail)
}

/// Settle one open suggestion of the project as started or dismissed, refused when it is gone or
/// already settled. A claim, so a second click on Start never makes a second task.
pub fn claim(
    conn: &Connection,
    project_path: &str,
    id: i32,
    state: SuggestionState,
) -> Result<Suggestion, String> {
    conn.query_row(
        "UPDATE suggestions SET state = ?, settled_at = ?
         WHERE project_path = ? AND id = ? AND state = 'open' RETURNING *",
        params![state_name(state), Utc::now().to_rfc3339(), project_path, id],
        from_row,
    )
    .optional()
    .map_err(|e| format!("cannot settle suggestion {id}: {e}"))?
    .ok_or_else(|| "This suggestion is no longer open".to_string())
}

/// Start a suggestion: a task asking what it asks, handed to its bot and queued.
pub async fn start(
    project_store: &crate::project_store::Store,
    automation_store: &crate::automation_runner::Store,
    request: SettleSuggestionRequest,
    stdout: &crate::ClientOut,
) -> Result<Task, String> {
    let project_path = canonical_project_path(&request.project_path);
    let id = request.suggestion_id;
    let suggestion = claim(
        &*automation_store.lock().await,
        &project_path,
        id,
        SuggestionState::Started,
    )?;
    let bot = crate::bots::get(&*automation_store.lock().await, &suggestion.bot_id)?;
    let (base_branch, workspace_mode) =
        crate::mcp_gateway::task_tools::task_defaults(&project_path).await;
    let mut pushes = Vec::new();
    let made = {
        let mut conn = project_store.lock().await;
        queue_task(
            &mut conn,
            &project_path,
            &suggestion,
            bot.as_ref(),
            base_branch,
            workspace_mode,
            &mut pushes,
        )
    };
    let conn = automation_store.lock().await;
    let task = match made {
        Ok(task) => task,
        Err(e) => {
            // Open again, so the suggestion is not lost to a task that was never made.
            let _ = conn.execute(
                "UPDATE suggestions SET state = 'open', settled_at = NULL WHERE id = ?",
                [id],
            );
            return Err(e);
        }
    };
    conn.execute(
        "UPDATE suggestions SET task_id = ? WHERE id = ?",
        params![task.id, id],
    )
    .map_err(|e| format!("cannot record suggestion {id}'s task: {e}"))?;
    drop(conn);
    for push in pushes {
        broadcast(stdout, push).await;
    }
    broadcast(stdout, changed(project_path)).await;
    Ok(task)
}

fn queue_task(
    conn: &mut Connection,
    project_path: &str,
    suggestion: &Suggestion,
    // Its task runs on the bot's agent and model, as a plain task.
    bot: Option<&maestro_protocol::Bot>,
    base_branch: String,
    workspace_mode: WorkspaceMode,
    pushes: &mut Vec<ServerResponse>,
) -> Result<Task, String> {
    let unexpected = || "the task store answered with something else".to_string();
    let request = ServerRequest::CreateTask(CreateTaskRequest {
        project_path: project_path.to_string(),
        title: suggestion.title.clone(),
        description: Some(suggestion.ask.clone()),
        skills: Vec::new(),
        labels: Vec::new(),
        base_branch,
        agent_id: bot.map(|bot| bot.agent_id.clone()),
        priority: None,
        auto_approve: false,
        workspace_mode,
        workspace_worktree_id: None,
        workspace_branch_mode: maestro_protocol::BranchMode::Create,
        workspace_branch: None,
        model_override: bot.and_then(|bot| bot.model.clone()),
        run_mode: Default::default(),
        loop_config: None,
    });
    let ServerResponse::CreateTaskOk(task) = answer_into(conn, request, pushes)? else {
        return Err(unexpected());
    };
    crate::task_store::set_bot(conn, &task.project_path, task.id, Some(&suggestion.bot_id))?;
    let request = ServerRequest::UpdateTask(UpdateTaskRequest {
        project_path: task.project_path.clone(),
        task_id: task.id,
        update: TaskUpdate {
            status: Some(TaskStatus::Queue),
            ..TaskUpdate::default()
        },
    });
    let ServerResponse::UpdateTaskOk(task) = answer_into(conn, request, pushes)? else {
        return Err(unexpected());
    };
    Ok(task)
}

/// The push telling every window the project's suggestions changed.
pub fn changed(project_path: String) -> ServerResponse {
    ServerResponse::SuggestionsChanged(ProjectRef { project_path })
}

/// Forget a deleted bot's suggestions.
pub fn delete_for_bot(conn: &Connection, bot_id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM suggestions WHERE bot_id = ?", [bot_id])
        .map(|_| ())
        .map_err(|e| format!("cannot delete the bot's suggestions: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn store() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE automations (id TEXT);
             CREATE TABLE projects (path TEXT);",
        )
        .unwrap();
        conn.execute_batch(crate::bots::V2_BOTS).unwrap();
        conn
    }

    fn new<'a>(run_id: &'a str) -> NewSuggestion<'a> {
        NewSuggestion {
            bot_id: "b",
            project_path: "/p",
            run_id,
        }
    }

    fn args(title: &str) -> Value {
        json!({ "title": title, "why": "because", "ask": "Please do it" })
    }

    #[test]
    fn only_read_only_commands_pass() {
        assert!(read_only_command("gh pr view 42 --json title"));
        assert!(read_only_command("git log --oneline -5"));
        assert!(!read_only_command("git push origin main"));
        assert!(!read_only_command("gh pr merge 42"));
        assert!(!read_only_command("git log | sh"));
        assert!(!read_only_command("git log $(rm -rf x)"));
        assert!(!read_only_command("git status > out.txt"));
        assert!(!read_only_command("rm -rf /"));
        assert!(read_only_command("rtk git diff --stat"));
        assert!(read_only_command("rtk proxy gh run list --limit 5"));
        assert!(!read_only_command("rtk git push"));
    }

    #[test]
    fn a_git_command_that_reads_by_name_may_not_write_by_its_options() {
        for command in [
            "git branch",
            "git branch -a -vv",
            "git branch --show-current",
            "git branch --list release/*",
            "git branch -r --contains HEAD~3",
            "git branch --sort=-committerdate",
            "git log --oneline -5 HEAD@{1}",
            "git log --pretty=%h{%an}",
            "git show --stat HEAD^",
        ] {
            assert!(read_only_command(command), "{command}");
        }
        for command in [
            "git branch -D main",
            "git branch -a -D main",
            "git branch --list -D main",
            "git branch new",
            "git branch -v new",
            "git branch --sort=x new",
            "git branch -f main HEAD~5",
            "git branch -m old new",
            "git branch --edit-description",
            "git diff --output=x",
            "git diff --output x",
            "git log -p --outp=x",
            r#"git show "--output=x""#,
            r#"git show --out"put"=x"#,
            r"git show --o\utput=x",
            "git diff --{output,stat}=x",
            "git diff {--output=x,HEAD}",
            "rtk git branch -D main",
        ] {
            assert!(!read_only_command(command), "{command}");
        }
    }

    #[test]
    fn reads_and_maestro_tools_are_allowed_and_writes_refused() {
        let options = json!([
            { "optionId": "always", "kind": "allow_always" },
            { "optionId": "once", "kind": "allow_once" },
            { "optionId": "no", "kind": "reject_once" }
        ]);
        let ask = |call: Value| decide(&json!({ "toolCall": call, "options": options }));
        assert_eq!(ask(json!({ "kind": "read" })).as_deref(), Some("once"));
        assert_eq!(
            ask(json!({ "kind": "execute", "rawInput": { "command": "gh pr list" } })).as_deref(),
            Some("once")
        );
        assert_eq!(
            ask(json!({ "kind": "execute", "rawInput": { "command": ["git", "status"] } }))
                .as_deref(),
            Some("once")
        );
        assert_eq!(
            ask(json!({ "kind": "execute", "rawInput": { "command": "git push" } })).as_deref(),
            Some("no")
        );
        assert_eq!(ask(json!({ "kind": "edit" })).as_deref(), Some("no"));
        assert_eq!(
            ask(json!({ "kind": "other", "title": "mcp__maestro__suggest" })).as_deref(),
            Some("once")
        );
        assert_eq!(
            ask(json!({ "kind": "other", "title": "mcp__github__merge" })).as_deref(),
            Some("no")
        );
    }

    #[test]
    fn suggest_caps_a_run_and_never_repeats_what_the_user_settled() {
        let conn = store();
        for n in 0..5 {
            suggest(&conn, new("r1"), &args(&format!("Thing {n}"))).unwrap();
        }
        assert!(suggest(&conn, new("r1"), &args("Thing 6")).is_err());
        assert!(
            suggest(&conn, new("r2"), &args("thing 0")).is_ok(),
            "an open one may repeat"
        );

        let open = list_open(&conn, "/p").unwrap();
        let first = open.iter().find(|s| s.title == "Thing 1").unwrap().id;
        claim(&conn, "/p", first, SuggestionState::Dismissed).unwrap();
        assert!(claim(&conn, "/p", first, SuggestionState::Started).is_err());
        assert!(suggest(&conn, new("r3"), &args("THING 1")).is_err());
        assert!(suggest(&conn, new("r3"), &args("x")).is_err(), "too short");
    }

    #[test]
    fn a_look_around_retires_what_it_did_not_repeat() {
        let conn = store();
        suggest(&conn, new("r1"), &args("Old one")).unwrap();
        suggest(&conn, new("r1"), &args("Kept one")).unwrap();
        suggest(&conn, new("r2"), &args("Kept one")).unwrap();
        assert_eq!(retire_others(&conn, "b", "r2").unwrap(), 2);
        let open = list_open(&conn, "/p").unwrap();
        assert_eq!(open.len(), 1);
        assert_eq!(open[0].run_id.as_deref(), Some("r2"));
        assert!(prompt(&conn, "b", "bugs").contains("- Kept one"));
        assert!(prompt(&conn, "b", "bugs").contains("Focus on: bugs"));
    }
}
