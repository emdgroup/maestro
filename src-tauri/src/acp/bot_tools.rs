//! The tools an agent manages the project's bots with: `create_bot`, `get_bot`, `update_bot` and
//! `delete_bot`. `list_bots` is the server's own.
//!
//! The user is asked before anything changes, since a bot runs unattended, on a schedule, with
//! shell commands of its own, and deleting one takes its memory. Everything that can be wrong with
//! a call is found before they are asked. A bot that cannot be finished is deleted again rather
//! than left half made.

use std::sync::Arc;

use maestro_protocol::mcp_args::required_text;
use maestro_protocol::skill_names::{is_library_name, validate_skill_name};
use maestro_protocol::{
    AutomationKind, Bot, DeleteBotRequest, HostToolCall, ListBotsRequest, PreviewScheduleRequest,
    SaveBotRequest, ServerRequest, ServerResponse,
};
use serde::{Deserialize, Deserializer};
use serde_json::{json, Value};

use crate::acp::automation_tools::{
    automation_json, default_agent, project, project_automations, Project,
};
use crate::acp::connection_server::{query_save_automation_via_server, query_via_server, reply};
use crate::acp::host_tools::{ask_first, Question};
use crate::connectivity::{files, GitConnection};
use crate::core::AppState;
use crate::project::automations::{Automation, AutomationWorkspace, WebhookOverlap};

/// Every 4 hours from 08:00 to 20:00 on weekdays, `LOOK_AROUND_CRON` in `useLookAroundNow.ts`.
const PATROL_CRON: &str = "0 8-20/4 * * 1-5";

/// What `create_bot` takes. An unknown field is refused, so a misspelt one is not silently dropped.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NewBot {
    name: String,
    role: String,
    purpose: String,
    personality: Option<String>,
    agent_id: Option<String>,
    model: Option<String>,
    effort: Option<String>,
    permission_mode: Option<String>,
    #[serde(default)]
    skills: Vec<NewSkill>,
    #[serde(default)]
    jobs: Vec<NewJob>,
    /// Turns the patrol on, looking at this.
    patrol_focus: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NewSkill {
    name: String,
    description: String,
    instructions: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NewJob {
    name: String,
    prompt: String,
    cron: String,
    timezone: Option<String>,
    check: Option<String>,
    #[serde(default = "on")]
    enabled: bool,
}

fn on() -> bool {
    true
}

/// What `update_bot` takes. A field left out stays as it is; `null` clears one that may be empty.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Changes {
    bot: String,
    role: Option<String>,
    purpose: Option<String>,
    agent_id: Option<String>,
    #[serde(default, deserialize_with = "given")]
    model: Option<Option<String>>,
    #[serde(default, deserialize_with = "given")]
    effort: Option<Option<String>>,
    #[serde(default, deserialize_with = "given")]
    permission_mode: Option<Option<String>>,
    takes_handoffs: Option<bool>,
    soul: Option<String>,
    #[serde(default)]
    skills: Vec<NewSkill>,
    #[serde(default)]
    remove_skills: Vec<String>,
    #[serde(default)]
    add_jobs: Vec<NewJob>,
    #[serde(default, deserialize_with = "given")]
    patrol_focus: Option<Option<String>>,
}

/// Tells a field given as `null` (`Some(None)`) from one left out (`None`).
fn given<'de, D: Deserializer<'de>>(value: D) -> Result<Option<Option<String>>, D::Error> {
    Option::deserialize(value).map(Some)
}

/// A bot ready to be saved, with what goes into its home and the automations it owns.
#[derive(Debug)]
struct Draft {
    bot: Bot,
    /// Goes under `## Personality` in its SOUL.md.
    personality: Option<String>,
    /// Each skill's name and its `SKILL.md`.
    skills: Vec<(String, String)>,
    /// Its jobs, then its patrol if it has one.
    automations: Vec<Automation>,
}

/// What an update changes, worked out before the user is asked.
#[derive(Debug)]
struct Update {
    /// The bot's row, when that changes.
    bot: Option<Bot>,
    soul: Option<String>,
    skills: Vec<(String, String)>,
    remove_skills: Vec<String>,
    /// New jobs, and its patrol when that changes.
    automations: Vec<Automation>,
    /// The changes in words, for the user.
    summary: String,
}

fn filled(value: &str, what: &str) -> Result<String, String> {
    match value.trim() {
        "" => Err(format!("{what} is required")),
        text => Ok(text.to_string()),
    }
}

fn optional(value: Option<String>) -> Option<String> {
    value.filter(|text| !text.trim().is_empty())
}

fn parse<T: serde::de::DeserializeOwned>(arguments: &Value) -> Result<T, String> {
    serde_json::from_value(arguments.clone()).map_err(|e| format!("invalid arguments: {e}"))
}

/// Each skill's name and its `SKILL.md`.
fn skill_files(new: Vec<NewSkill>) -> Result<Vec<(String, String)>, String> {
    let mut skills: Vec<(String, String)> = Vec::new();
    for skill in new {
        // The name becomes a folder, so this is also what keeps it inside the bot's home.
        validate_skill_name(&skill.name)?;
        if skills.iter().any(|(name, _)| *name == skill.name) {
            return Err(format!("two skills are named {}", skill.name));
        }
        let of = |field: &str| format!("the {field} of skill {}", skill.name);
        // One line: the bot's preamble reads the description off its line of the frontmatter.
        let description = filled(&skill.description, &of("description"))?
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        let instructions = filled(&skill.instructions, &of("instructions"))?;
        let contents = format!(
            "---\nname: {}\ndescription: {description}\n---\n\n{instructions}\n",
            skill.name
        );
        skills.push((skill.name, contents));
    }
    Ok(skills)
}

/// An automation of the bot's, on its agent, in the project's directory.
fn automation(bot: &Bot, name: String, prompt: String, cron: String, timezone: &str) -> Automation {
    Automation {
        id: format!("automation-{}", uuid::Uuid::new_v4().simple()),
        project_path: bot.project_path.clone(),
        name,
        prompt,
        agent_id: bot.agent_id.clone(),
        cron: Some(cron),
        timezone: timezone.to_string(),
        enabled: true,
        model: bot.model.clone(),
        permission_mode: bot.permission_mode.clone(),
        effort: bot.effort.clone(),
        workspace: AutomationWorkspace::Repository,
        webhook_enabled: false,
        webhook_overlap: WebhookOverlap::Refuse,
        webhook_secret: None,
        bot_id: Some(bot.id.clone()),
        kind: AutomationKind::Plain,
        check: None,
        next_due_at: None,
    }
}

fn job(bot: &Bot, new: NewJob, server_timezone: &str) -> Result<Automation, String> {
    let name = filled(&new.name, "the name of a job")?;
    let prompt = filled(&new.prompt, &format!("the prompt of job {name}"))?;
    let cron = filled(&new.cron, &format!("the cron of job {name}"))?;
    let timezone = optional(new.timezone).unwrap_or_else(|| server_timezone.to_string());
    Ok(Automation {
        enabled: new.enabled,
        check: optional(new.check),
        ..automation(bot, name, prompt, cron, &timezone)
    })
}

/// The id and name are those `newLookAround` in `useLookAroundNow.ts` gives it, which the bot's
/// page looks for.
fn patrol(bot: &Bot, focus: String, server_timezone: &str) -> Automation {
    let name = format!("{} patrols", bot.name);
    Automation {
        id: format!("look-around-{}", bot.id),
        kind: AutomationKind::LookAround,
        permission_mode: None,
        ..automation(bot, name, focus, PATROL_CRON.to_string(), server_timezone)
    }
}

fn draft(
    arguments: &Value,
    project_path: &str,
    default_agent: String,
    server_timezone: &str,
) -> Result<Draft, String> {
    let new: NewBot = parse(arguments)?;
    let seed = uuid::Uuid::new_v4().simple().to_string();
    let bot = Bot {
        id: format!("bot-{seed}"),
        project_path: project_path.to_string(),
        slug: String::new(),
        name: filled(&new.name, "name")?,
        title: filled(&new.role, "role")?,
        purpose: filled(&new.purpose, "purpose")?,
        mascot: seed,
        agent_id: filled(
            &optional(new.agent_id).unwrap_or(default_agent),
            "agent_id, with no default agent in this project,",
        )?,
        model: optional(new.model),
        permission_mode: optional(new.permission_mode),
        effort: optional(new.effort),
        created_at: String::new(),
        refuses_handoffs: false,
    };
    let mut automations = new
        .jobs
        .into_iter()
        .map(|new| job(&bot, new, server_timezone))
        .collect::<Result<Vec<_>, _>>()?;
    if let Some(focus) = optional(new.patrol_focus) {
        automations.push(patrol(&bot, focus, server_timezone));
    }
    Ok(Draft {
        personality: optional(new.personality),
        skills: skill_files(new.skills)?,
        automations,
        bot,
    })
}

/// Work out what `changes` does to `bot`, whose patrol is `patrol_now` if it has had one.
fn update(
    changes: Changes,
    bot: &Bot,
    patrol_now: Option<&Automation>,
    server_timezone: &str,
) -> Result<Update, String> {
    let mut next = bot.clone();
    if let Some(role) = &changes.role {
        next.title = filled(role, "role")?;
    }
    if let Some(purpose) = &changes.purpose {
        next.purpose = filled(purpose, "purpose")?;
    }
    if let Some(agent_id) = &changes.agent_id {
        next.agent_id = filled(agent_id, "agent_id")?;
    }
    if let Some(model) = changes.model {
        next.model = optional(model);
    }
    if let Some(effort) = changes.effort {
        next.effort = optional(effort);
    }
    if let Some(mode) = changes.permission_mode {
        next.permission_mode = optional(mode);
    }
    if let Some(takes) = changes.takes_handoffs {
        next.refuses_handoffs = !takes;
    }

    let mut parts = Vec::new();
    let default = || "the agent's default".to_string();
    let takes = |bot: &Bot| if bot.refuses_handoffs { "no" } else { "yes" }.to_string();
    for (what, was, is) in [
        ("Role", bot.title.clone(), next.title.clone()),
        ("Purpose", bot.purpose.clone(), next.purpose.clone()),
        ("Agent", bot.agent_id.clone(), next.agent_id.clone()),
        (
            "Model",
            bot.model.clone().unwrap_or_else(default),
            next.model.clone().unwrap_or_else(default),
        ),
        (
            "Effort",
            bot.effort.clone().unwrap_or_else(default),
            next.effort.clone().unwrap_or_else(default),
        ),
        (
            "Permission mode",
            bot.permission_mode.clone().unwrap_or_else(default),
            next.permission_mode.clone().unwrap_or_else(default),
        ),
        ("Takes work from other bots", takes(bot), takes(&next)),
    ] {
        if was != is {
            parts.push(format!("{what}\nfrom: {was}\nto: {is}"));
        }
    }

    let soul = match &changes.soul {
        Some(soul) => Some(format!("{}\n", filled(soul, "soul")?)),
        None => None,
    };
    if let Some(soul) = &soul {
        parts.push(format!("Its whole SOUL.md becomes\n{}", soul.trim_end()));
    }

    let mut automations = changes
        .add_jobs
        .into_iter()
        .map(|new| job(&next, new, server_timezone))
        .collect::<Result<Vec<_>, _>>()?;
    match changes.patrol_focus.map(optional) {
        None => {}
        Some(Some(focus)) => automations.push(match patrol_now {
            Some(now) => Automation {
                prompt: focus,
                enabled: true,
                ..now.clone()
            },
            None => patrol(&next, focus, server_timezone),
        }),
        Some(None) => {
            if let Some(now) = patrol_now.filter(|now| now.enabled) {
                automations.push(Automation {
                    enabled: false,
                    ..now.clone()
                });
            }
        }
    }
    parts.extend(automations.iter().map(describe_automation));

    let skills = skill_files(changes.skills)?;
    parts.extend(skills.iter().map(describe_skill));
    for name in &changes.remove_skills {
        // Looser than the rule for a new one: a skill made before that rule can still be removed.
        if !is_library_name(name) {
            return Err(format!("{name} is not a skill's name"));
        }
        if skills.iter().any(|(kept, _)| kept == name) {
            return Err(format!("{name} is both written and removed"));
        }
        parts.push(format!("Removes the skill {name}"));
    }

    if parts.is_empty() {
        return Err("nothing to update".to_string());
    }
    Ok(Update {
        bot: (next != *bot).then_some(next),
        soul,
        skills,
        remove_skills: changes.remove_skills,
        automations,
        summary: parts.join("\n\n"),
    })
}

fn describe_automation(automation: &Automation) -> String {
    let what = match automation.kind {
        AutomationKind::LookAround => "Patrol, read-only".to_string(),
        _ => format!("Job: {}", automation.name),
    };
    let paused = if automation.enabled { "" } else { ", paused" };
    let check = match &automation.check {
        Some(check) => format!("\nOnly when this command succeeds: {check}"),
        None => String::new(),
    };
    format!(
        "{what}\n{} ({}){paused}{check}\n{}",
        automation.cron.as_deref().unwrap_or_default(),
        automation.timezone,
        automation.prompt
    )
}

fn describe_skill((name, contents): &(String, String)) -> String {
    format!("Skill: {name}\n{}", contents.trim_end())
}

/// What the confirmation shows: who the bot runs as and all that will run unattended. Prompts,
/// checks and skills are whole, because approving this approves each of them.
fn summary(draft: &Draft) -> String {
    let bot = &draft.bot;
    let runs_on = [
        Some(&bot.agent_id),
        bot.model.as_ref(),
        bot.effort.as_ref(),
        bot.permission_mode.as_ref(),
    ]
    .into_iter()
    .flatten()
    .map(String::as_str)
    .collect::<Vec<_>>()
    .join(" · ");
    let mut parts = vec![
        format!("Role     {}\nRuns on  {runs_on}", bot.title),
        bot.purpose.clone(),
    ];
    if let Some(personality) = &draft.personality {
        parts.push(format!("Personality\n{personality}"));
    }
    parts.extend(draft.automations.iter().map(describe_automation));
    parts.extend(draft.skills.iter().map(describe_skill));
    parts.join("\n\n")
}

async fn project_bots(app_state: &Arc<AppState>, project: &Project) -> Result<Vec<Bot>, String> {
    query_via_server(
        project.key,
        app_state,
        ServerRequest::ListBots(ListBotsRequest {
            project_path: project.path.clone(),
        }),
        reply!(ServerResponse::ListBotsOk(response) => response.bots),
    )
    .await
}

/// The project's bot called `wanted`: its slug, or its name in any case, as `hand_off` takes it.
fn named<'a>(bots: &'a [Bot], wanted: &str) -> Result<&'a Bot, String> {
    bots.iter()
        .find(|bot| bot.slug == wanted)
        .or_else(|| {
            bots.iter()
                .find(|bot| bot.name.to_lowercase() == wanted.to_lowercase())
        })
        .ok_or_else(|| format!("no bot {wanted} in this project; list_bots names them"))
}

/// The bot `arguments.bot` names, and its automations, hidden ones included.
async fn find_bot(
    app_state: &Arc<AppState>,
    project: &Project,
    arguments: &Value,
) -> Result<(Bot, Vec<Automation>, String), String> {
    let wanted = required_text(arguments, "bot")?;
    let bot = named(&project_bots(app_state, project).await?, &wanted)?.clone();
    let (automations, server_timezone) = project_automations(app_state, project).await?;
    let own = automations
        .into_iter()
        .filter(|automation| automation.bot_id.as_deref() == Some(bot.id.as_str()))
        .collect();
    Ok((bot, own, server_timezone))
}

/// Refuse a schedule the server would refuse, before the user is asked about it.
async fn check_schedules(
    app_state: &Arc<AppState>,
    project: &Project,
    automations: &[Automation],
) -> Result<(), String> {
    for automation in automations {
        query_via_server(
            project.key,
            app_state,
            ServerRequest::PreviewSchedule(PreviewScheduleRequest {
                cron: automation.cron.clone().unwrap_or_default(),
                timezone: automation.timezone.clone(),
            }),
            reply!(ServerResponse::PreviewScheduleOk(_) => ()),
        )
        .await
        .map_err(|e| format!("{}: {e}", automation.name))?;
    }
    Ok(())
}

async fn save_bot(app_state: &Arc<AppState>, project: &Project, bot: &Bot) -> Result<Bot, String> {
    query_via_server(
        project.key,
        app_state,
        ServerRequest::SaveBot(SaveBotRequest {
            project_path: project.path.clone(),
            bot: bot.clone(),
        }),
        reply!(ServerResponse::SaveBotOk(bot) => bot),
    )
    .await
}

async fn remove(app_state: &Arc<AppState>, project: &Project, bot: &Bot) -> Result<(), String> {
    query_via_server(
        project.key,
        app_state,
        ServerRequest::DeleteBot(DeleteBotRequest {
            bot_id: bot.id.clone(),
        }),
        reply!(ServerResponse::DeleteBotOk => ()),
    )
    .await
}

async fn save_automations(
    app_state: &Arc<AppState>,
    project: &Project,
    automations: &[Automation],
) -> Result<Vec<Value>, String> {
    let mut saved = Vec::new();
    for automation in automations {
        let automation = query_save_automation_via_server(
            project.key,
            project.path.clone(),
            automation.clone(),
            app_state,
        )
        .await?;
        saved.push(automation_json(&automation));
    }
    Ok(saved)
}

fn changed(app_state: &Arc<AppState>) {
    crate::core::emit_or_log(&app_state.app_handle, "bots-changed", ());
    crate::core::emit_or_log(&app_state.app_handle, "automations-changed", ());
}

/// The bot's folder in the project, and how to reach it.
async fn home(
    app_state: &Arc<AppState>,
    project: &Project,
    bot: &Bot,
) -> Result<(String, GitConnection), String> {
    let home = format!(
        "{}/.maestro/bots/{}",
        project.path.trim_end_matches(['/', '\\']),
        bot.slug
    );
    let conn = crate::core::git_connection_for(app_state, home.clone(), project.key).await?;
    Ok((home, conn))
}

async fn write_skills(
    conn: &GitConnection,
    home: &str,
    skills: &[(String, String)],
) -> Result<(), String> {
    for (name, contents) in skills {
        let dir = format!("{home}/skills/{name}");
        files::create_dir_all(conn, &dir).await?;
        files::write_text(conn, &format!("{dir}/SKILL.md"), contents).await?;
    }
    Ok(())
}

/// Write the bot's personality and skills into its home, and save its automations.
async fn furnish(
    app_state: &Arc<AppState>,
    project: &Project,
    saved: &Bot,
    draft: &Draft,
) -> Result<Vec<Value>, String> {
    let (home, conn) = home(app_state, project, saved).await?;
    if let Some(personality) = &draft.personality {
        // The server seeds SOUL.md from the name and purpose; the personality goes under them.
        let path = format!("{home}/SOUL.md");
        let soul = files::read_text(&conn, &path).await?;
        let soul = format!(
            "{}\n\n## Personality\n\n{}\n",
            soul.trim_end(),
            personality.trim()
        );
        files::write_text(&conn, &path, &soul).await?;
    }
    write_skills(&conn, &home, &draft.skills).await?;
    save_automations(app_state, project, &draft.automations).await
}

async fn make(app_state: &Arc<AppState>, project: Project, draft: Draft) -> Result<Value, String> {
    let saved = save_bot(app_state, &project, &draft.bot).await?;
    let outcome = match furnish(app_state, &project, &saved, &draft).await {
        Ok(automations) => Ok(json!({ "bot": saved, "automations": automations })),
        Err(e) => Err(match remove(app_state, &project, &saved).await {
            Ok(()) => format!("the bot was not created: {e}"),
            Err(undo) => format!(
                "{} is only partly set up: {e}. It could not be removed either: {undo}",
                saved.name
            ),
        }),
    };
    changed(app_state);
    outcome
}

/// Carry an update out. Its files first and its schedules last, so nothing new runs before the bot
/// holds what the run needs.
async fn apply(
    app_state: &Arc<AppState>,
    project: &Project,
    bot: &Bot,
    update: &Update,
) -> Result<Value, String> {
    let (home, conn) = home(app_state, project, bot).await?;
    if let Some(soul) = &update.soul {
        files::write_text(&conn, &format!("{home}/SOUL.md"), soul).await?;
    }
    write_skills(&conn, &home, &update.skills).await?;
    for name in &update.remove_skills {
        files::delete_path(&conn, &format!("{home}/skills/{name}"), true).await?;
    }
    let saved = match &update.bot {
        Some(next) => save_bot(app_state, project, next).await?,
        None => bot.clone(),
    };
    let automations = save_automations(app_state, project, &update.automations).await?;
    Ok(json!({ "bot": saved, "automations": automations }))
}

pub(super) async fn create_bot(
    app_state: &Arc<AppState>,
    session_id: &str,
    call: &HostToolCall,
) -> Result<Value, String> {
    let project = project(app_state, session_id).await?;
    let (_, server_timezone) = project_automations(app_state, &project).await?;
    let config = crate::project::settings::load_project_config_for(app_state, project.id)
        .await
        .unwrap_or_default();
    let draft = draft(
        &call.arguments,
        &project.path,
        default_agent(app_state, session_id, &config).await,
        &server_timezone,
    )?;
    // `hand_off`, `@` and these tools find a bot by its name.
    if named(&project_bots(app_state, &project).await?, &draft.bot.name).is_ok() {
        return Err(format!(
            "this project already has a bot named {}",
            draft.bot.name
        ));
    }
    check_schedules(app_state, &project, &draft.automations).await?;

    let question = Question {
        title: format!("Create the bot \u{201c}{}\u{201d}?", draft.bot.name),
        text: summary(&draft),
        approve: "Create",
        pending: "The user has not answered yet. The question stays on their screen, and the bot is created if they approve it. Do not call create_bot again for this.",
    };
    let state = Arc::clone(app_state);
    ask_first(app_state, session_id, call, question, async move {
        make(&state, project, draft).await
    })
    .await
}

pub(super) async fn get_bot(
    app_state: &Arc<AppState>,
    session_id: &str,
    arguments: &Value,
) -> Result<Value, String> {
    let project = project(app_state, session_id).await?;
    let (bot, automations, _) = find_bot(app_state, &project, arguments).await?;
    let (home, conn) = home(app_state, &project, &bot).await?;
    let mut skills = Vec::new();
    let dir = format!("{home}/skills");
    if files::try_dir_exists(&conn, &dir).await? {
        for name in files::directories(&conn, &dir).await? {
            let path = format!("{dir}/{name}/SKILL.md");
            if files::try_exists(&conn, &path).await? {
                let contents = files::read_text(&conn, &path).await?;
                skills.push(json!({ "name": name, "contents": contents }));
            }
        }
    }
    Ok(json!({
        "bot": bot,
        "home": home,
        "soul": files::read_text(&conn, &format!("{home}/SOUL.md")).await.unwrap_or_default(),
        "skills": skills,
        "automations": automations.iter().map(automation_json).collect::<Vec<_>>(),
    }))
}

pub(super) async fn update_bot(
    app_state: &Arc<AppState>,
    session_id: &str,
    call: &HostToolCall,
) -> Result<Value, String> {
    let changes: Changes = parse(&call.arguments)?;
    let project = project(app_state, session_id).await?;
    let (bot, automations, server_timezone) =
        find_bot(app_state, &project, &json!({ "bot": changes.bot })).await?;
    let patrol_now = automations
        .iter()
        .find(|automation| automation.kind == AutomationKind::LookAround);
    let update = update(changes, &bot, patrol_now, &server_timezone)?;
    check_schedules(app_state, &project, &update.automations).await?;
    if !update.remove_skills.is_empty() {
        let (home, conn) = home(app_state, &project, &bot).await?;
        for name in &update.remove_skills {
            if !files::try_dir_exists(&conn, &format!("{home}/skills/{name}")).await? {
                return Err(format!("{} has no skill {name}", bot.name));
            }
        }
    }

    let question = Question {
        title: format!("Change the bot \u{201c}{}\u{201d}?", bot.name),
        text: update.summary.clone(),
        approve: "Change",
        pending: "The user has not answered yet. The question stays on their screen, and the bot is changed if they approve it. Do not call update_bot again for this.",
    };
    let state = Arc::clone(app_state);
    ask_first(app_state, session_id, call, question, async move {
        let outcome = apply(&state, &project, &bot, &update).await;
        changed(&state);
        outcome.map_err(|e| format!("some of the change may be missing, see get_bot: {e}"))
    })
    .await
}

pub(super) async fn delete_bot(
    app_state: &Arc<AppState>,
    session_id: &str,
    call: &HostToolCall,
) -> Result<Value, String> {
    let project = project(app_state, session_id).await?;
    let (bot, automations, _) = find_bot(app_state, &project, &call.arguments).await?;
    let jobs: Vec<&str> = automations
        .iter()
        .filter(|automation| automation.kind == AutomationKind::Plain)
        .map(|automation| automation.name.as_str())
        .collect();
    let jobs = match jobs[..] {
        [] => "It has no jobs.".to_string(),
        _ => format!("Its jobs go too: {}.", jobs.join(", ")),
    };
    let question = Question {
        title: format!("Delete the bot \u{201c}{}\u{201d}?", bot.name),
        text: format!(
            "{}\n\nIts folder goes too: .maestro/bots/{}/, with its soul, memory and skills. {jobs} This cannot be undone.",
            bot.title, bot.slug
        ),
        approve: "Delete",
        pending: "The user has not answered yet. The question stays on their screen, and the bot is deleted if they approve it. Do not call delete_bot again for this.",
    };
    let state = Arc::clone(app_state);
    ask_first(app_state, session_id, call, question, async move {
        remove(&state, &project, &bot).await?;
        changed(&state);
        Ok(json!({ "deleted": bot.name }))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn made(arguments: Value) -> Result<Draft, String> {
        draft(&arguments, "/p", "claude-acp".into(), "Europe/Berlin")
    }

    fn steward() -> Value {
        json!({
            "name": "Mira", "role": "Release steward", "purpose": "Watches the changelog.",
            "personality": "Dry.", "permission_mode": "default",
            "skills": [{ "name": "notes", "description": "Draft\nnotes.", "instructions": "# Notes" }],
            "jobs": [{ "name": "Skipped commits", "prompt": "Look.", "cron": "24 * * * *",
                       "check": "git log | findstr ." }],
            "patrol_focus": "the changelog",
        })
    }

    #[test]
    fn a_draft_holds_the_bot_its_skills_its_jobs_and_its_patrol() {
        let draft = made(steward()).unwrap();
        assert_eq!(draft.bot.title, "Release steward");
        assert_eq!(draft.bot.agent_id, "claude-acp");
        assert_eq!(
            draft.skills[0].1,
            "---\nname: notes\ndescription: Draft notes.\n---\n\n# Notes\n"
        );
        let [job, patrol] = &draft.automations[..] else {
            panic!("a job and a patrol");
        };
        assert_eq!(job.bot_id.as_deref(), Some(draft.bot.id.as_str()));
        assert_eq!((job.kind, job.enabled), (AutomationKind::Plain, true));
        assert_eq!(job.timezone, "Europe/Berlin");
        assert_eq!(patrol.kind, AutomationKind::LookAround);
        assert_eq!(patrol.id, format!("look-around-{}", draft.bot.id));
        assert_eq!(patrol.prompt, "the changelog");
    }

    #[test]
    fn the_question_shows_everything_that_will_run() {
        let text = summary(&made(steward()).unwrap());
        for shown in [
            "claude-acp · default",
            "24 * * * * (Europe/Berlin)",
            "git log | findstr .",
            "Look.",
            "# Notes",
            "the changelog",
        ] {
            assert!(text.contains(shown), "{shown} is missing from:\n{text}");
        }
    }

    #[test]
    fn a_bad_call_is_refused_before_the_user_is_asked() {
        let with = |field: &str, value: Value| {
            let mut arguments = steward();
            arguments[field] = value;
            made(arguments).unwrap_err()
        };
        assert!(with("name", json!(" ")).contains("name is required"));
        assert!(with("purpos", json!("x")).contains("purpos"));
        let skill = |name: &str| json!({ "name": name, "description": "d", "instructions": "i" });
        assert!(with("skills", json!([skill("../../evil")])).contains("skill name"));
        assert!(with("skills", json!([skill("a"), skill("a")])).contains("two skills"));
        let job = json!([{ "name": "J", "prompt": "p", "cron": "" }]);
        assert!(with("jobs", job).contains("cron of job J"));
    }

    fn changed_by(arguments: Value) -> Result<Update, String> {
        let draft = made(steward()).unwrap();
        let mut bot = draft.bot.clone();
        bot.model = Some("opus".into());
        update(
            parse(&arguments).unwrap(),
            &bot,
            draft.automations.last(),
            "UTC",
        )
    }

    #[test]
    fn an_update_changes_only_what_it_names() {
        let update = changed_by(json!({ "bot": "mira", "role": "Editor", "model": null })).unwrap();
        let bot = update.bot.unwrap();
        assert_eq!((bot.title.as_str(), bot.model), ("Editor", None));
        assert_eq!(bot.permission_mode.as_deref(), Some("default"));
        assert!(update.automations.is_empty() && update.soul.is_none());
        assert_eq!(
            update.summary,
            "Role\nfrom: Release steward\nto: Editor\n\nModel\nfrom: opus\nto: the agent's default"
        );
        assert_eq!(
            changed_by(json!({ "bot": "mira", "model": "opus" })).unwrap_err(),
            "nothing to update"
        );
    }

    #[test]
    fn an_update_adds_jobs_and_changes_or_stops_the_patrol() {
        let job = json!({ "name": "J", "prompt": "Do it.", "cron": "0 9 * * *" });
        let added = changed_by(json!({ "bot": "mira", "add_jobs": [job], "model": "o5" })).unwrap();
        assert_eq!(added.automations[0].model.as_deref(), Some("o5"));
        assert!(added.summary.contains("Do it."));

        let moved = changed_by(json!({ "bot": "mira", "patrol_focus": "CI" })).unwrap();
        assert_eq!(moved.automations[0].prompt, "CI");
        assert!(moved.bot.is_none() && moved.automations[0].enabled);

        let stopped = changed_by(json!({ "bot": "mira", "patrol_focus": null })).unwrap();
        assert!(!stopped.automations[0].enabled);
    }

    #[test]
    fn an_update_removes_only_a_skill_folder() {
        for bad in ["..", "a/b", ""] {
            assert!(changed_by(json!({ "bot": "mira", "remove_skills": [bad] })).is_err());
        }
        let update = changed_by(json!({ "bot": "mira", "remove_skills": ["notes"] })).unwrap();
        assert_eq!(update.remove_skills, ["notes"]);
    }

    #[test]
    fn a_bot_is_found_by_its_slug_or_its_name_in_any_case() {
        let mut bot = made(steward()).unwrap().bot;
        bot.slug = "mira-2".into();
        let bots = [bot];
        assert!(named(&bots, "mira-2").is_ok());
        assert!(named(&bots, "MIRA").is_ok());
        assert!(named(&bots, "Release steward").is_err());
    }
}
