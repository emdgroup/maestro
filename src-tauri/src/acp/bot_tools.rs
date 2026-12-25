//! `create_bot`, the tool an agent makes a bot with: the bot, its skills, its jobs and its patrol
//! in one call, as the New bot dialog does.
//!
//! The user is asked first, since what is made here runs unattended, on a schedule, with shell
//! commands of its own. Everything that can be wrong with the call is found before they are asked,
//! and a bot that cannot be finished is deleted again rather than left half made.

use std::sync::Arc;

use maestro_protocol::skill_names::validate_skill_name;
use maestro_protocol::{
    AutomationKind, Bot, DeleteBotRequest, HostToolCall, ListBotsRequest, PreviewScheduleRequest,
    SaveBotRequest, ServerRequest, ServerResponse,
};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::acp::automation_tools::{
    automation_json, default_agent, project, project_automations, Project,
};
use crate::acp::connection_server::{query_save_automation_via_server, query_via_server, reply};
use crate::acp::host_tools::{ask_first, Question};
use crate::connectivity::files;
use crate::core::AppState;
use crate::project::automations::{Automation, AutomationWorkspace, WebhookOverlap};

/// Every 4 hours from 08:00 to 20:00 on weekdays, `LOOK_AROUND_CRON` in `useLookAroundNow.ts`.
const PATROL_CRON: &str = "0 8-20/4 * * 1-5";

/// What the agent passes. An unknown field is refused, so a misspelt one is not silently dropped.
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

fn filled(value: &str, what: &str) -> Result<String, String> {
    match value.trim() {
        "" => Err(format!("{what} is required")),
        text => Ok(text.to_string()),
    }
}

fn optional(value: Option<String>) -> Option<String> {
    value.filter(|text| !text.trim().is_empty())
}

fn draft(
    arguments: &Value,
    project_path: &str,
    default_agent: String,
    server_timezone: &str,
) -> Result<Draft, String> {
    let new: NewBot =
        serde_json::from_value(arguments.clone()).map_err(|e| format!("invalid arguments: {e}"))?;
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

    let mut skills: Vec<(String, String)> = Vec::new();
    for skill in new.skills {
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

    let automation = |id: String, name: String, prompt: String, cron: String| Automation {
        id,
        project_path: project_path.to_string(),
        name,
        prompt,
        agent_id: bot.agent_id.clone(),
        cron: Some(cron),
        timezone: server_timezone.to_string(),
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
    };
    let mut automations = Vec::new();
    for job in new.jobs {
        let name = filled(&job.name, "the name of a job")?;
        let prompt = filled(&job.prompt, &format!("the prompt of job {name}"))?;
        let cron = filled(&job.cron, &format!("the cron of job {name}"))?;
        let id = format!("automation-{}", uuid::Uuid::new_v4().simple());
        let mut made = automation(id, name, prompt, cron);
        made.enabled = job.enabled;
        made.check = optional(job.check);
        if let Some(timezone) = optional(job.timezone) {
            made.timezone = timezone;
        }
        automations.push(made);
    }
    if let Some(focus) = optional(new.patrol_focus) {
        // The id and name `newLookAround` in `useLookAroundNow.ts` gives it, which the page looks for.
        let mut patrol = automation(
            format!("look-around-{}", bot.id),
            format!("{} patrols", bot.name),
            focus,
            PATROL_CRON.to_string(),
        );
        patrol.kind = AutomationKind::LookAround;
        patrol.permission_mode = None;
        automations.push(patrol);
    }

    Ok(Draft {
        bot,
        personality: optional(new.personality),
        skills,
        automations,
    })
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
    let mut text = format!(
        "Role     {}\nRuns on  {runs_on}\n\n{}",
        bot.title, bot.purpose
    );
    if let Some(personality) = &draft.personality {
        text.push_str(&format!("\n\nPersonality\n{personality}"));
    }
    for automation in &draft.automations {
        let what = match automation.kind {
            AutomationKind::LookAround => "Patrol, read-only".to_string(),
            _ => format!("Job: {}", automation.name),
        };
        let paused = if automation.enabled { "" } else { ", paused" };
        text.push_str(&format!(
            "\n\n{what}\n{} ({}){paused}",
            automation.cron.as_deref().unwrap_or_default(),
            automation.timezone
        ));
        if let Some(check) = &automation.check {
            text.push_str(&format!("\nOnly when this command succeeds: {check}"));
        }
        text.push_str(&format!("\n{}", automation.prompt));
    }
    for (name, contents) in &draft.skills {
        text.push_str(&format!("\n\nSkill: {name}\n{contents}"));
    }
    text
}

/// Refuse what the server would refuse, before the user is asked about it.
async fn check_with_server(
    app_state: &Arc<AppState>,
    project: &Project,
    draft: &Draft,
) -> Result<(), String> {
    let bots = query_via_server(
        project.key,
        app_state,
        ServerRequest::ListBots(ListBotsRequest {
            project_path: project.path.clone(),
        }),
        reply!(ServerResponse::ListBotsOk(response) => response.bots),
    )
    .await?;
    // `hand_off` and `@` find a bot by its name.
    if bots
        .iter()
        .any(|bot| bot.name.eq_ignore_ascii_case(&draft.bot.name))
    {
        return Err(format!(
            "this project already has a bot named {}",
            draft.bot.name
        ));
    }
    for automation in &draft.automations {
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

/// Write the bot's personality and skills into its home, and save its automations.
async fn furnish(
    app_state: &Arc<AppState>,
    project: &Project,
    saved: &Bot,
    draft: &Draft,
) -> Result<Vec<Value>, String> {
    let home = format!(
        "{}/.maestro/bots/{}",
        project.path.trim_end_matches(['/', '\\']),
        saved.slug
    );
    let conn = crate::core::git_connection_for(app_state, home.clone(), project.key).await?;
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
    if !draft.skills.is_empty() {
        files::create_directory(&conn, &format!("{home}/skills")).await?;
    }
    for (name, contents) in &draft.skills {
        let dir = format!("{home}/skills/{name}");
        files::create_directory(&conn, &dir).await?;
        files::write_text(&conn, &format!("{dir}/SKILL.md"), contents).await?;
    }
    let mut made = Vec::new();
    for automation in &draft.automations {
        let automation = query_save_automation_via_server(
            project.key,
            project.path.clone(),
            automation.clone(),
            app_state,
        )
        .await?;
        made.push(automation_json(&automation));
    }
    Ok(made)
}

async fn make(app_state: &Arc<AppState>, project: Project, draft: Draft) -> Result<Value, String> {
    let saved = query_via_server(
        project.key,
        app_state,
        ServerRequest::SaveBot(SaveBotRequest {
            project_path: project.path.clone(),
            bot: draft.bot.clone(),
        }),
        reply!(ServerResponse::SaveBotOk(bot) => bot),
    )
    .await?;
    let outcome = match furnish(app_state, &project, &saved, &draft).await {
        Ok(automations) => Ok(json!({ "bot": saved, "automations": automations })),
        Err(e) => {
            let undone = query_via_server(
                project.key,
                app_state,
                ServerRequest::DeleteBot(DeleteBotRequest {
                    bot_id: saved.id.clone(),
                }),
                reply!(ServerResponse::DeleteBotOk => ()),
            )
            .await;
            Err(match undone {
                Ok(()) => format!("the bot was not created: {e}"),
                Err(undo) => format!(
                    "{} is only partly set up: {e}. It could not be removed either: {undo}",
                    saved.name
                ),
            })
        }
    };
    crate::core::emit_or_log(&app_state.app_handle, "bots-changed", ());
    crate::core::emit_or_log(&app_state.app_handle, "automations-changed", ());
    outcome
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
    check_with_server(app_state, &project, &draft).await?;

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
}
