//! The clock, and what it does when an automation comes round.
//!
//! This is the half of automations that needs no window. The store next door says what should run
//! and when; this decides that the time has come, spawns the agent, and records what happened.
//!
//! A run is an ordinary session. It has a row in the project store like any other, its permission
//! prompts reach whoever is attached, and phase 2's sweep closes it once the agent is done and
//! nobody is watching. What makes it an automation is the `runs` row pointing at it.

use std::sync::Arc;

use chrono::{DateTime, Utc};
use maestro_protocol::{
    Automation, AutomationRun, AutomationRunStatus, AutomationWorkspace, RunTrigger, ServerRequest,
    ServerResponse,
};
use rusqlite::Connection;

use crate::automations;
use crate::helpers::{
    ensure_and_get_connection, error_response, reply, resolve_agent_spawn_params, send_response,
};
use crate::send_diag;
use crate::session::create_session_on_connection;
use crate::sessions::{ActiveSession, SessionCommand, SessionMap};

/// Shared because the clock writes runs from a spawned task while requests read them on the main
/// loop. A tokio mutex rather than a std one: the writes sit inside async paths either side.
pub type Store = Arc<tokio::sync::Mutex<Connection>>;

/// The automation store, set once when it opens, for a task stage: a bot's task runs with the bot's
/// soul and memory, and the task runner is handed this store by none of its callers.
pub static SHARED: std::sync::OnceLock<Store> = std::sync::OnceLock::new();

/// Everything the runner needs to put an agent on a prompt. The same pieces the `Spawn` arm holds,
/// passed as one so the clock's tick does not grow a five-argument tail.
pub struct Spawner<'a> {
    pub agents_with_spawn: &'a mut Vec<crate::agent::registry::DiscoveredAgentWithSpawn>,
    pub agent_connections: &'a crate::sessions::SharedAgentConnections,
    pub stdout: &'a crate::ClientOut,
    pub spawn_result_tx: &'a tokio::sync::mpsc::Sender<(String, ActiveSession)>,
    /// Where the agents' usage-limit gates are. `None` while that store is unavailable, and then
    /// no run waits on a gate.
    pub project_store: Option<&'a crate::project_store::Store>,
}

/// Answer an automation or webhook request through `spawner.stdout`. Starting a run, deleting
/// one, trimming runs and rebinding the webhook are answered here; the rest only touch the store.
pub async fn answer(
    store: &Store,
    request: ServerRequest,
    sessions: &SessionMap,
    spawner: Spawner<'_>,
) {
    let stdout = spawner.stdout;
    let answered = match request {
        ServerRequest::RunAutomation(req) => {
            // The run is announced by the runner, whether it starts or fails, so there is nothing
            // to answer with here beyond an error the request itself could not get past.
            if let Err(e) =
                start(store, &req.automation_id, RunTrigger::Manual, None, spawner).await
            {
                reply(stdout, &error_response(e)).await;
            }
            return;
        }
        ServerRequest::HandOff(req) => {
            let new = crate::handoffs::NewHandoff {
                bot_id: &req.bot_id,
                task_id: req.task_id,
                brief: &req.brief,
                from_session: req.session_id.as_deref(),
                from_conversation: req
                    .session_id
                    .as_deref()
                    .and_then(|id| crate::handoffs::conversation(sessions, id)),
                context: req.context.as_deref(),
                ..Default::default()
            };
            let handed = crate::handoffs::hand_off(store, &req.project_path, &new, spawner).await;
            reply(
                stdout,
                &handed.map_or_else(error_response, ServerResponse::HandOffOk),
            )
            .await;
            return;
        }
        ServerRequest::SetTaskBot(req) => {
            let set = crate::handoffs::set_task_bot(store, req, spawner).await;
            reply(
                stdout,
                &set.map_or_else(error_response, ServerResponse::SetTaskBotOk),
            )
            .await;
            return;
        }
        ServerRequest::CancelHandOff(req) => crate::handoffs::cancel(store, req, sessions, stdout)
            .await
            .map(ServerResponse::CancelHandOffOk),
        ServerRequest::ListHandOffs(req) => {
            let project_path = crate::project_path::canonical_project_path(&req.project_path);
            crate::handoffs::list(&*store.lock().await, &project_path).map(|handoffs| {
                ServerResponse::ListHandOffsOk(maestro_protocol::HandoffList { handoffs })
            })
        }
        ServerRequest::DeleteAutomationRun(req) => {
            let run = automations::get_run(&*store.lock().await, &req.run_id);
            // A run still going, or one whose session is still open, has an agent working in its
            // worktree: removing that from under it is not deleting history.
            match run {
                Ok(None) => Ok(ServerResponse::DeleteAutomationRunOk),
                Ok(Some(run)) if matches!(run.status, AutomationRunStatus::Running) => {
                    Err("Stop this run before deleting it".to_string())
                }
                Ok(Some(run))
                    if run
                        .session_id
                        .as_ref()
                        .is_some_and(|session_id| sessions.contains_key(session_id)) =>
                {
                    Err(
                        "This run's session is still open. Close it before deleting the run"
                            .to_string(),
                    )
                }
                Ok(Some(run)) => {
                    // Answered from its own task: removing a worktree is a git process, and the
                    // loop every session's traffic goes through must not wait on one.
                    let store = Arc::clone(store);
                    let stdout = Arc::clone(stdout);
                    tokio::spawn(async move {
                        let response = match discard_run(&store, &run).await {
                            Ok(()) => {
                                crate::handoffs::run_deleted(&store, &stdout, &run.id).await;
                                ServerResponse::DeleteAutomationRunOk
                            }
                            Err(e) => error_response(e),
                        };
                        reply(&stdout, &response).await;
                    });
                    return;
                }
                Err(e) => Err(e),
            }
        }
        ServerRequest::SetRunRetention(req) => {
            let project_path = crate::project_path::canonical_project_path(&req.project_path);
            let saved =
                automations::set_retention(&*store.lock().await, &project_path, req.retention);
            match saved {
                Ok(()) => {
                    // Answered once trimmed, so the client's next read of the list is already the
                    // short one. From its own task, because trimming removes worktrees.
                    let store = Arc::clone(store);
                    let stdout = Arc::clone(stdout);
                    tokio::spawn(async move {
                        apply_retention(&store, &project_path).await;
                        reply(&stdout, &ServerResponse::SetRunRetentionOk).await;
                    });
                    return;
                }
                Err(e) => Err(e),
            }
        }
        ServerRequest::SetWebhookSettings(settings) => {
            let saved = crate::webhook::save_settings(&*store.lock().await, &settings);
            match saved {
                Ok(()) => {
                    // Rebound straight away, so the answer already says whether the new address
                    // works.
                    crate::webhook::restart(store).await;
                    let status = crate::webhook::status(&*store.lock().await);
                    Ok(ServerResponse::WebhookSettingsOk(status))
                }
                Err(e) => Err(e),
            }
        }
        request => automations::answer(&*store.lock().await, request),
    };
    reply(stdout, &answered.unwrap_or_else(error_response)).await;
}

/// `prompt` behind a bot's preamble, for an agent that takes no system prompt.
pub(crate) fn with_preamble(preamble: Option<&str>, prompt: String) -> String {
    match preamble {
        Some(preamble) => format!("{preamble}\n\n{prompt}"),
        None => prompt,
    }
}

/// Where this automation's agent runs, provisioning a worktree when that is what it asked for.
///
/// A missing directory stops the run rather than moving it to the project: an automation that asked
/// for an isolated workspace must never end up editing the user's checkout unattended.
async fn resolve_cwd(
    store: &Store,
    stdout: &crate::ClientOut,
    automation: &maestro_protocol::Automation,
    run_id: &str,
    ordinal: u32,
) -> Result<String, String> {
    match &automation.workspace {
        AutomationWorkspace::Repository => Ok(automation.project_path.clone()),
        AutomationWorkspace::Path { path } => {
            if std::path::Path::new(path).is_dir() {
                Ok(path.clone())
            } else {
                Err(format!("The workspace {path} is not there any more"))
            }
        }
        AutomationWorkspace::NewWorktree { base_branch } => {
            let slug = {
                let conn = store.lock().await;
                automations::worktree_slug(&conn, automation)?
            };
            let provisioned = crate::worktree::create(
                &automation.project_path,
                base_branch,
                &slug,
                i64::from(ordinal),
            )
            .await?;
            // The project's own row, so the worktree is on the Workspaces screen like any other.
            // Removal writes none: the app prunes a row whose directory is gone.
            if let Some(projects) = crate::project_store::SHARED.get() {
                let adopted = crate::task_store::worktrees::adopt(
                    &*projects.lock().await,
                    &automation.project_path,
                    &provisioned.branch,
                    Some(&provisioned.base),
                    &maestro_protocol::worktree_names::automation_worktree_path(
                        &slug,
                        i64::from(ordinal),
                    ),
                );
                match adopted {
                    Ok(true) => {
                        let project_path = automation.project_path.clone();
                        crate::helpers::broadcast(
                            stdout,
                            ServerResponse::WorktreesChanged(maestro_protocol::ProjectRef {
                                project_path,
                            }),
                        )
                        .await;
                    }
                    Ok(false) => {}
                    Err(e) => send_diag("warn", format!("[automation] {e}")),
                }
            }
            {
                let conn = store.lock().await;
                automations::attach_worktree(
                    &conn,
                    run_id,
                    &provisioned.path,
                    &provisioned.branch,
                    &provisioned.base,
                )?;
            }
            Ok(provisioned.path)
        }
    }
}

/// Announce the run a session belongs to, once that session is live.
///
/// The run was announced when it opened, before it had a session, and a client holding that copy
/// has nothing to open and nothing to stop. Every session passes through here, and all but an
/// automation's find no run.
pub async fn announce_session(store: &Store, stdout: &crate::ClientOut, session_id: &str) {
    let run = {
        let conn = store.lock().await;
        automations::run_for_session(&conn, session_id)
    };
    if let Some(run) = run {
        announce(stdout, &run).await;
    }
}

/// Deal with the worktree a run left behind, once its session is closed.
///
/// Waiting for the close is not politeness: the agent holds files open under that directory for as
/// long as the session lives, and on Windows a removal while it does simply fails. Nothing here
/// runs for a session that was not an automation's, which is all but a few of them.
pub async fn settle_worktree_for_session(
    store: &Store,
    stdout: &crate::ClientOut,
    session_id: &str,
) {
    let run = {
        let conn = store.lock().await;
        automations::any_run_for_session(&conn, session_id)
    };
    let Some(run) = run else { return };
    settle(store, stdout, &run).await;
}

/// Remove one run's worktree, or record why it was kept.
async fn settle(store: &Store, stdout: &crate::ClientOut, run: &AutomationRun) {
    let (Some(path), Some(branch)) = (run.worktree_path.as_deref(), run.worktree_branch.as_deref())
    else {
        return;
    };
    if run.worktree_kept.is_some() {
        return;
    }

    // A git failure says nothing about whether the tree is clean, so it falls on the keep side —
    // the same rule the app's own sweep follows.
    let kept = match crate::worktree::reason_to_keep(path, branch).await {
        Ok(reason) => reason,
        Err(e) => Some(format!("Maestro could not check it: {e}")),
    };
    let kept = match kept {
        Some(reason) => Some(reason),
        None => match crate::worktree::remove(&run.project_path, path, branch).await {
            Ok(()) => None,
            Err(e) => Some(format!("Maestro could not remove it: {e}")),
        },
    };

    if let Some(reason) = &kept {
        send_diag("info", format!("[automation] keeping {path}: {reason}"));
    }
    let settled = {
        let conn = store.lock().await;
        automations::settle_worktree(&conn, &run.id, kept.as_deref())
    };
    match settled {
        Ok(Some(run)) => announce(stdout, &run).await,
        Ok(None) => {}
        Err(e) => send_diag(
            "warn",
            format!("[automation] could not settle a worktree: {e}"),
        ),
    }
}

/// Close the project's row for the conversation a finished run happened in: every such row, or
/// only the one named.
///
/// A finished run is read from its run card and reopened from there, since the run keeps what a
/// reload needs. Left open, its row would be reloaded by every project open, one session per
/// retained run, each in that run's worktree. A running run is not touched.
pub async fn close_finished_run_rows(
    store: &Store,
    project_store: &crate::project_store::Store,
    key: Option<(&str, &str)>,
) {
    let keys = {
        let conn = store.lock().await;
        automations::finished_run_sessions(&conn, key)
    };
    match keys {
        Ok(keys) => {
            let conn = project_store.lock().await;
            for (agent_id, acp_session_id) in keys {
                crate::project_store::report(crate::project_store::close_dormant(
                    &conn,
                    &agent_id,
                    &acp_session_id,
                    chrono::Utc::now(),
                ));
            }
        }
        Err(e) => send_diag("warn", format!("[automation] {e}")),
    }
}

/// Deal with worktrees whose runs ended when the server did.
///
/// Called once at startup, after `fail_interrupted_runs` has closed those runs out. Without it a
/// crash mid-run would leave a workspace nothing ever looks at again.
pub async fn sweep_worktrees(store: &Store, stdout: &crate::ClientOut) {
    let unsettled = {
        let conn = store.lock().await;
        automations::runs_with_unsettled_worktrees(&conn)
    };
    match unsettled {
        Ok(runs) => {
            for run in runs {
                settle(store, stdout, &run).await;
            }
        }
        Err(e) => send_diag(
            "warn",
            format!("[automation] cannot look for leftover worktrees: {e}"),
        ),
    }
}

/// Forget one run, removing the worktree and branch it made first if they are still there.
///
/// The worktree goes before the row: a row left behind by a failed removal still points at the
/// directory, where a removed row would leave a directory nothing points at.
pub async fn discard_run(store: &Store, run: &AutomationRun) -> Result<(), String> {
    if let (Some(path), Some(branch)) =
        (run.worktree_path.as_deref(), run.worktree_branch.as_deref())
    {
        crate::worktree::discard(&run.project_path, path, branch).await?;
    }
    let conn = store.lock().await;
    automations::delete_run(&conn, &run.id)
}

/// Delete whatever this project's run history has grown past.
pub async fn apply_retention(store: &Store, project_path: &str) {
    let expired = {
        let conn = store.lock().await;
        automations::expired_runs(&conn, project_path, Utc::now())
    };
    match expired {
        Ok(runs) => {
            for run in runs {
                if let Err(e) = discard_run(store, &run).await {
                    send_diag(
                        "warn",
                        format!("[automation] could not delete an expired run: {e}"),
                    );
                }
            }
        }
        Err(e) => send_diag(
            "warn",
            format!("[automation] cannot work out which runs have expired: {e}"),
        ),
    }
}

/// Apply retention once a run has ended, off the loop that noticed: removing a worktree is a git
/// process, and the server's main loop must not wait on one.
fn trim_in_background(store: &Store, project_path: &str) {
    let store = Arc::clone(store);
    let project_path = project_path.to_string();
    tokio::spawn(async move { apply_retention(&store, &project_path).await });
}

/// Apply every project's retention, for the history that aged while the server was down.
pub async fn apply_all_retention(store: &Store) {
    let projects = {
        let conn = store.lock().await;
        automations::projects_with_runs(&conn)
    };
    match projects {
        Ok(projects) => {
            for project_path in projects {
                apply_retention(store, &project_path).await;
            }
        }
        Err(e) => send_diag(
            "warn",
            format!("[automation] cannot list projects to trim run history: {e}"),
        ),
    }
}

pub(crate) async fn announce(stdout: &crate::ClientOut, run: &AutomationRun) {
    if let Err(e) = send_response(stdout, &ServerResponse::AutomationRunChanged(run.clone())).await
    {
        send_diag(
            "warn",
            format!("[automation] could not announce a run: {e}"),
        );
    }
}

async fn fail(store: &Store, stdout: &crate::ClientOut, run_id: &str, error: String) {
    send_diag("warn", format!("[automation] {error}"));
    let finished = {
        let conn = store.lock().await;
        automations::finish_run(
            &conn,
            run_id,
            AutomationRunStatus::Failed,
            Some(error),
            None,
        )
    };
    match finished {
        Ok(Some(run)) => {
            announce(stdout, &run).await;
            crate::handoffs::run_ended(store, stdout, &run).await;
            trim_in_background(store, &run.project_path);
        }
        Ok(None) => {}
        Err(e) => send_diag("warn", format!("[automation] could not close a run: {e}")),
    }
}

/// Start one automation, whatever its schedule says.
///
/// Returns the run it opened, which is already recorded by the time this returns: the workspace and
/// the spawn happen in the background, so a slow checkout or agent does not hold up the loop that
/// asked, and a failure there fails the run.
pub async fn start(
    store: &Store,
    automation_id: &str,
    trigger: RunTrigger,
    // Appended to the prompt: what a webhook delivered, already formatted for the agent.
    payload: Option<String>,
    spawner: Spawner<'_>,
) -> Result<AutomationRun, String> {
    let automation = {
        let conn = store.lock().await;
        automations::get(&conn, automation_id)?
            .ok_or_else(|| format!("no automation with id {automation_id}"))?
    };
    let automation = prepare(store, automation, trigger).await?;

    // While its agent's usage limit is spent, the run waits for the reset rather than fail.
    let gated_until = match spawner.project_store {
        Some(projects) => crate::agent_gate::closed_until(
            &*projects.lock().await,
            &automation.agent_id,
            Utc::now(),
        ),
        None => None,
    };
    if let Some(until) = gated_until {
        let run = {
            let conn = store.lock().await;
            automations::gate_run(
                &conn,
                &automation,
                trigger,
                payload.as_deref(),
                &automation.agent_id,
                until,
            )?
        };
        announce(spawner.stdout, &run).await;
        return Ok(run);
    }

    let run = {
        let conn = store.lock().await;
        let run = automations::start_run(&conn, &automation, trigger)?;
        if payload.is_some() {
            automations::set_payload(&conn, &run.id, payload.as_deref())?;
        }
        run
    };
    announce(spawner.stdout, &run).await;
    launch(store, automation, run, payload, spawner).await
}

/// The automation as it runs: a bot's hidden ones compose their prompt and take the bot's agent.
async fn prepare(
    store: &Store,
    automation: Automation,
    trigger: RunTrigger,
) -> Result<Automation, String> {
    let conn = store.lock().await;
    match automation.kind {
        maestro_protocol::AutomationKind::Plain => Ok(automation),
        maestro_protocol::AutomationKind::LookAround => {
            crate::look_around::as_run(&conn, automation)
        }
        maestro_protocol::AutomationKind::MemoryTidy => {
            crate::memory_tidy::as_run(&conn, automation)
        }
        maestro_protocol::AutomationKind::Wake => {
            crate::bot_wake::as_run(&conn, automation, trigger)
        }
    }
}

/// Put an agent on a run already recorded as running.
async fn launch(
    store: &Store,
    automation: Automation,
    run: AutomationRun,
    payload: Option<String>,
    spawner: Spawner<'_>,
) -> Result<AutomationRun, String> {
    let look_around = automation.kind == maestro_protocol::AutomationKind::LookAround;
    let tidy = automation.kind == maestro_protocol::AutomationKind::MemoryTidy;

    let Some((command, args, env)) = resolve_agent_spawn_params(
        &automation.agent_id,
        spawner.agents_with_spawn,
        spawner.stdout,
    )
    .await
    else {
        let error = format!("The agent {} is not installed here", automation.agent_id);
        fail(store, spawner.stdout, &run.id, error.clone()).await;
        return Err(error);
    };

    let session_id = uuid::Uuid::new_v4().to_string();
    // The agent process runs in the project, never in the worktree: the pooled connection outlives
    // the run, and a process whose working directory is the worktree makes that directory
    // undeletable on Windows. `session/new` below carries the real cwd, which is what the agent
    // works in.
    let agent_cwd = automation.project_path.clone();
    let store = Arc::clone(store);
    let stdout = Arc::clone(spawner.stdout);
    let agent_connections = Arc::clone(spawner.agent_connections);
    let spawn_result_tx = spawner.spawn_result_tx.clone();
    let opened = run.clone();

    if look_around {
        crate::look_around::mark(&session_id);
    }
    if tidy {
        crate::memory_tidy::mark(&session_id, &automation.prompt);
    }

    tokio::spawn(async move {
        // Off the loop: a new worktree is a checkout, and waits behind any other in the project.
        let ordinal = opened.ordinal.unwrap_or(1);
        let cwd = match resolve_cwd(&store, &stdout, &automation, &opened.id, ordinal).await {
            Ok(cwd) => cwd,
            Err(e) => {
                fail(&store, &stdout, &opened.id, e).await;
                return;
            }
        };
        let Some(connection) = ensure_and_get_connection(
            &opened.automation_id,
            &agent_connections,
            &command,
            &args,
            &env,
            &agent_cwd,
            &stdout,
        )
        .await
        else {
            fail(
                &store,
                &stdout,
                &opened.id,
                "The agent could not be started".to_string(),
            )
            .await;
            return;
        };

        // A bot's soul and memory open the run: as the system prompt where the agent takes one,
        // ahead of the prompt where it does not.
        let (bot, preamble) = crate::bots::for_session(Some(&store), automation.bot_id.as_deref())
            .await
            .unzip();
        let inline_preamble = preamble
            .clone()
            .filter(|_| !connection.capabilities.supports_system_prompt);
        let initial = opening_settings(&automation);
        let result = create_session_on_connection(
            &connection,
            session_id.clone(),
            &automation.agent_id,
            &cwd,
            &[],
            preamble.as_deref(),
            bot.as_ref().map(|bot| bot.id.as_str()),
            &initial,
            Arc::clone(&stdout),
        )
        .await;
        let mut result = match result {
            Ok(result) => result,
            Err(e) => {
                fail(&store, &stdout, &opened.id, e.to_string()).await;
                return;
            }
        };

        {
            let conn = store.lock().await;
            if let Err(e) = automations::attach_session(
                &conn,
                &opened.id,
                &session_id,
                &result.acp_session_id,
                &automation.agent_id,
                &cwd,
                result.supports_session_load,
            ) {
                send_diag("warn", format!("[automation] {e}"));
            }
        }

        // Applied before the prompt and not waited on: each is a request the agent answers in
        // order, and the prompt queued behind them cannot overtake them on one command channel.
        let mut permission_mode = automation.permission_mode.clone();
        if look_around || tidy {
            let modes = crate::task_runner::capabilities(
                result.models.as_ref(),
                result.modes.as_ref(),
                result.config_options.as_ref(),
            )
            .mode_ids;
            // ponytail: without a mode that asks first, the agent's own mode stands and only the
            // requests it does send reach `look_around::decide`; the gateway still refuses writes.
            permission_mode = crate::look_around::mode(&modes);
        }
        let automation_settings = crate::sessions::settings_commands(
            automation.model.clone(),
            automation.effort.clone(),
            permission_mode,
            result.config_options.as_ref(),
            &result.applied,
        );
        for command in automation_settings {
            if result.session.cmd_tx.send(command).await.is_err() {
                fail(
                    &store,
                    &stdout,
                    &opened.id,
                    "The session ended before it could be set up".to_string(),
                )
                .await;
                return;
            }
        }

        if result
            .session
            .cmd_tx
            .send(SessionCommand::Prompt(with_preamble(
                inline_preamble.as_deref(),
                match &payload {
                    Some(payload) => format!(
                        "{}

{payload}",
                        automation.prompt
                    ),
                    None => automation.prompt.clone(),
                },
            )))
            .await
            .is_err()
        {
            fail(
                &store,
                &stdout,
                &opened.id,
                "The session ended before it was asked anything".to_string(),
            )
            .await;
            return;
        }

        result.session.agent_id = automation.agent_id.clone();
        result.session.cwd = cwd;
        result.session.project = Some(crate::sessions::ProjectBinding {
            project_path: automation.project_path.clone(),
            meta: maestro_protocol::SessionMeta {
                session_name: Some(automation.name.clone()),
                bot_id: bot.map(|bot| bot.id),
                name_origin: Some(maestro_protocol::NameOrigin::Maestro),
                ..Default::default()
            },
            can_reload: result.supports_session_load,
            requested_at: chrono::Utc::now(),
        });
        if spawn_result_tx
            .send((session_id, result.session))
            .await
            .is_err()
        {
            fail(
                &store,
                &stdout,
                &opened.id,
                "The server stopped before the run could start".to_string(),
            )
            .await;
        }
    });

    Ok(run)
}

/// What the run's session opens with. A look around and a tidy-up get their mode only once the agent
/// has said what it offers: opened in the automation's own they would keep it, since a setting the
/// session opened with is not sent again.
fn opening_settings(automation: &Automation) -> Vec<(&'static str, String)> {
    use maestro_protocol::AutomationKind::{LookAround, MemoryTidy};
    let mode = automation
        .permission_mode
        .clone()
        .filter(|_| !matches!(automation.kind, LookAround | MemoryTidy));
    crate::sessions::initial_settings(automation.model.clone(), mode)
}

/// Close out the run a finished turn belongs to, if it belongs to one.
///
/// Every turn on the server passes through here, and all but an automation's own find nothing.
pub async fn finish_for_session(
    store: &Store,
    stdout: &crate::ClientOut,
    ended: crate::helpers::TurnEnd,
    // When the agent's gate opens, if this turn was refused for a usage limit.
    limited_until: Option<DateTime<Utc>>,
) {
    let crate::helpers::TurnEnd {
        session_id,
        stop_reason,
        facts,
        ..
    } = ended;
    let run = {
        let conn = store.lock().await;
        automations::run_for_session(&conn, &session_id)
    };
    let Some(run) = run else { return };

    // Anything other than the agent deciding it was done leaves the work unfinished, whether it
    // ran out of budget, refused, or was stopped by hand.
    // A run that left a question waits on the user, however the turn ended.
    let (status, error) = match stop_reason.as_str() {
        _ if limited_until.is_some() => (
            AutomationRunStatus::Failed,
            Some("The agent hit its usage limit. The run starts again after the reset".to_string()),
        ),
        _ if crate::asks::waiting(&session_id) => (AutomationRunStatus::Waiting, None),
        // A tidy-up whose rewrite was refused changed nothing, whatever the agent says after.
        _ if crate::memory_tidy::failure(&session_id).is_some() => (
            AutomationRunStatus::Failed,
            crate::memory_tidy::failure(&session_id),
        ),
        "end_turn" => (AutomationRunStatus::Succeeded, None),
        other => (
            AutomationRunStatus::Failed,
            Some(format!("The agent stopped: {other}")),
        ),
    };
    let finished = {
        let conn = store.lock().await;
        automations::finish_run(&conn, &run.id, status, error, facts.closing_message)
    };
    match finished {
        Ok(Some(run)) => {
            announce(stdout, &run).await;
            // A run the gate starts again below keeps its hand-off, which follows it there.
            if limited_until.is_none() {
                crate::handoffs::run_ended(store, stdout, &run).await;
            }
        }
        Ok(None) => {}
        Err(e) => send_diag("warn", format!("[automation] could not close a run: {e}")),
    }
    if crate::look_around::is(&session_id) {
        let succeeded = matches!(status, AutomationRunStatus::Succeeded);
        crate::look_around::finished(store, stdout, &run, succeeded).await;
    }
    if crate::memory_tidy::is(&session_id) {
        let succeeded = matches!(status, AutomationRunStatus::Succeeded);
        crate::memory_tidy::finished(store, &session_id, &run.automation_id, succeeded).await;
    }
    if let Some(until) = limited_until {
        let again = {
            let conn = store.lock().await;
            automations::get(&conn, &run.automation_id)
                .and_then(|automation| automation.ok_or("its automation is gone".to_string()))
                .and_then(|automation| {
                    automations::gate_run(
                        &conn,
                        &automation,
                        run.trigger,
                        automations::payload_of(&conn, &run.id).as_deref(),
                        run.agent_id.as_deref().unwrap_or(&automation.agent_id),
                        until,
                    )
                })
                .inspect(|again| crate::handoffs::follow(&conn, &run.id, &again.id))
        };
        match again {
            Ok(again) => announce(stdout, &again).await,
            Err(e) => send_diag("warn", format!("[automation] cannot run again later: {e}")),
        }
    }
    trim_in_background(store, &run.project_path);
}

/// Start every gated run whose agent's gate has opened, at its reset or by Try now.
pub async fn resume_gated(store: &Store, spawner: Spawner<'_>) {
    let Some(projects) = spawner.project_store else {
        return;
    };
    let gated = automations::gated_runs(&*store.lock().await);
    let Spawner {
        agents_with_spawn,
        agent_connections,
        stdout,
        spawn_result_tx,
        project_store,
    } = spawner;
    for (run, payload) in gated {
        let agent_id = run.agent_id.clone().unwrap_or_default();
        if crate::agent_gate::closed_until(&*projects.lock().await, &agent_id, Utc::now()).is_some()
        {
            continue;
        }
        let (automation, run) = {
            let conn = store.lock().await;
            if !matches!(automations::ungate(&conn, &run.id), Ok(true)) {
                continue;
            }
            (
                automations::get(&conn, &run.automation_id),
                automations::get_run(&conn, &run.id),
            )
        };
        let Ok(Some(run)) = run else { continue };
        let automation = match automation {
            Ok(Some(automation)) => prepare(store, automation, run.trigger).await,
            Ok(None) => Err("Its automation was deleted while it waited".to_string()),
            Err(e) => Err(e),
        };
        let automation = match automation {
            Ok(automation) => automation,
            Err(e) => {
                fail(store, stdout, &run.id, e).await;
                continue;
            }
        };
        announce(stdout, &run).await;
        let spawner = Spawner {
            agents_with_spawn: &mut *agents_with_spawn,
            agent_connections,
            stdout,
            spawn_result_tx,
            project_store,
        };
        if let Err(e) = launch(store, automation, run, payload, spawner).await {
            send_diag(
                "warn",
                format!("[automation] a gated run could not start: {e}"),
            );
        }
    }
}

/// Start the next waiting webhook delivery of every automation whose run has ended.
///
/// Called after a turn closes a run and on every tick, the second for runs that ended some other
/// way, a spawn that failed or a server that restarted with deliveries still queued.
pub async fn drain_webhook_queues(store: &Store, spawner: Spawner<'_>) {
    let ready = {
        let conn = store.lock().await;
        crate::webhook::ready_to_dequeue(&conn)
    };
    let Spawner {
        agents_with_spawn,
        agent_connections,
        stdout,
        spawn_result_tx,
        project_store,
    } = spawner;
    for automation_id in ready {
        let next = {
            let conn = store.lock().await;
            crate::webhook::dequeue(&conn, &automation_id)
        };
        let Some((delivery_id, payload)) = next else {
            continue;
        };
        let started = start(
            store,
            &automation_id,
            RunTrigger::Webhook,
            Some(payload),
            Spawner {
                agents_with_spawn: &mut *agents_with_spawn,
                agent_connections,
                stdout,
                spawn_result_tx,
                project_store,
            },
        )
        .await;
        match started {
            Ok(run) => {
                let conn = store.lock().await;
                crate::webhook::attach_run(&conn, &delivery_id, &run.id);
            }
            Err(e) => send_diag(
                "warn",
                format!("[webhook] a queued delivery for {automation_id} could not start: {e}"),
            ),
        }
    }
}

/// Which automations are due, and claiming them so one tick cannot fire the same occurrence twice.
///
/// `floor` is when this server started. An occurrence that passed while it was down is dropped
/// rather than run late: a machine asleep for a day should not wake up and work through
/// twenty-four hourly runs.
fn due_now(conn: &Connection, floor: DateTime<Utc>, now: DateTime<Utc>) -> Vec<String> {
    let scheduled = match automations::list_scheduled(conn) {
        Ok(scheduled) => scheduled,
        Err(e) => {
            send_diag(
                "warn",
                format!("[automation] cannot read the schedule: {e}"),
            );
            return Vec::new();
        }
    };

    scheduled
        .into_iter()
        .filter(|automation| {
            let Some(expression) = automation.cron.as_deref() else {
                return false;
            };
            // Still going from last time. Skipping is what keeps a slow daily run from stacking up
            // agents in the same workspace.
            if automations::is_running(conn, &automation.id) {
                return false;
            }
            // A tidy-up is the exception: a night missed while the server was down is caught up
            // as soon as it starts.
            let last = automations::last_fired_at(conn, &automation.id);
            let since = match automation.kind {
                maestro_protocol::AutomationKind::MemoryTidy => last.unwrap_or(floor),
                _ => last.unwrap_or(floor).max(floor),
            };
            automations::next_due(expression, &automation.timezone, since)
                .is_some_and(|next| next <= now)
        })
        .map(|automation| automation.id)
        .collect()
}

/// One turn of the clock.
pub async fn tick(store: &Store, floor: DateTime<Utc>, spawner: Spawner<'_>) {
    use crate::automation_check::{self, Checked};
    let now = Utc::now();
    // What starts now, with its payload, and the runs of checks that could not run.
    let mut starting: Vec<(String, Option<String>)> = Vec::new();
    let mut failed_checks: Vec<(AutomationRun, String)> = Vec::new();
    {
        let conn = store.lock().await;
        for (automation_id, command, ran) in automation_check::finished() {
            // Edited while its check ran: the old command's answer is not the new one's.
            let current = automations::get(&conn, &automation_id).ok().flatten();
            if current.and_then(|automation| automation.check).as_deref() != Some(command.as_str())
            {
                continue;
            }
            let last = automations::check_last(&conn, &automation_id);
            match automation_check::decide(&command, &ran, last.as_deref()) {
                Checked::Run(output) => {
                    if let Some(output) = &output {
                        if let Err(e) = automations::set_check_last(&conn, &automation_id, output) {
                            send_diag("warn", format!("[automation] {automation_id}: {e}"));
                        }
                    }
                    let payload = output.map(|output| automation_check::payload(&command, &output));
                    starting.push((automation_id, payload));
                }
                Checked::Skip => send_diag(
                    "info",
                    format!("[automation] {automation_id}: its check found nothing to do"),
                ),
                Checked::Failed(reason) => {
                    let opened = automations::get(&conn, &automation_id).and_then(|automation| {
                        let automation = automation.ok_or("the automation is gone")?;
                        automations::start_run(&conn, &automation, RunTrigger::Schedule)
                    });
                    match opened {
                        Ok(run) => failed_checks.push((run, reason)),
                        Err(e) => send_diag("warn", format!("[automation] {automation_id}: {e}")),
                    }
                }
            }
        }

        let due = due_now(&conn, floor, now);
        for automation_id in &due {
            if let Err(e) = automations::mark_fired(&conn, automation_id, now) {
                send_diag("warn", format!("[automation] {e}"));
            }
        }
        for automation_id in due {
            // A tidy-up with nothing new to tidy is passed over, its occurrence spent all the same.
            if automation_id.starts_with(crate::memory_tidy::ID_PREFIX)
                && !crate::memory_tidy::home_of(&conn, &automation_id)
                    .is_some_and(|home| crate::memory_tidy::worth_running(&home))
            {
                continue;
            }
            // One with a check runs it first, and starts on the tick after it finishes.
            let check = automations::get(&conn, &automation_id)
                .ok()
                .flatten()
                .and_then(|automation| Some((automation.project_path, automation.check?)));
            match check {
                Some((dir, command)) => automation_check::spawn(&automation_id, &dir, &command),
                None => starting.push((automation_id, None)),
            }
        }
    }

    let Spawner {
        agents_with_spawn,
        agent_connections,
        stdout,
        spawn_result_tx,
        project_store,
    } = spawner;
    for (run, reason) in failed_checks {
        announce(stdout, &run).await;
        fail(store, stdout, &run.id, reason).await;
    }
    for (automation_id, payload) in starting {
        send_diag(
            "info",
            format!("[automation] {automation_id} is due, starting it"),
        );
        if let Err(e) = start(
            store,
            &automation_id,
            RunTrigger::Schedule,
            payload,
            Spawner {
                agents_with_spawn,
                agent_connections,
                stdout,
                spawn_result_tx,
                project_store,
            },
        )
        .await
        {
            send_diag("warn", format!("[automation] {automation_id}: {e}"));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn automation(workspace: AutomationWorkspace) -> maestro_protocol::Automation {
        maestro_protocol::Automation {
            id: "a".to_string(),
            project_path: "/project".to_string(),
            name: "Audit".to_string(),
            prompt: "look".to_string(),
            agent_id: "claude".to_string(),
            cron: None,
            timezone: "UTC".to_string(),
            enabled: true,
            model: None,
            permission_mode: None,
            effort: None,
            workspace,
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
    fn a_read_only_run_never_opens_in_the_automations_own_mode() {
        use maestro_protocol::AutomationKind;
        let opening = |kind| {
            opening_settings(&Automation {
                model: Some("opus".to_string()),
                permission_mode: Some("bypassPermissions".to_string()),
                kind,
                ..automation(AutomationWorkspace::Repository)
            })
        };
        let model = ("model", "opus".to_string());
        assert_eq!(
            opening(AutomationKind::LookAround),
            std::slice::from_ref(&model)
        );
        assert_eq!(
            opening(AutomationKind::MemoryTidy),
            std::slice::from_ref(&model)
        );
        assert_eq!(
            opening(AutomationKind::default()),
            [model, ("mode", "bypassPermissions".to_string())]
        );
    }

    fn empty_store() -> Store {
        let conn = rusqlite::Connection::open_in_memory().expect("in-memory database");
        Arc::new(tokio::sync::Mutex::new(conn))
    }

    #[tokio::test]
    async fn a_missing_workspace_stops_the_run_rather_than_moving_it() {
        let store = empty_store();
        let stdout = crate::client_sink::ClientSink::detached();
        let error = resolve_cwd(
            &store,
            &stdout,
            &automation(AutomationWorkspace::Path {
                path: "/nowhere/at/all".to_string(),
            }),
            "run-1",
            1,
        )
        .await
        .expect_err("a workspace that is gone");
        assert!(error.contains("not there"));

        assert_eq!(
            resolve_cwd(
                &store,
                &stdout,
                &automation(AutomationWorkspace::Repository),
                "run-1",
                1
            )
            .await
            .expect("the project itself"),
            "/project"
        );
    }
}
