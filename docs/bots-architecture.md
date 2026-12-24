# Bots: architecture

A bot is a named agent that belongs to one project. It has a soul and a memory on disk, owns
automations, leaves questions that can wait, looks around and suggests work, hands code changes to
tasks, and is woken when those tasks finish. This document describes how that is built as of phase 6. The phased plan, with every decision and why it was taken, is
[`bots-plan.md`](bots-plan.md); the mock is [`bots/mock.html`](bots/mock.html).

## Principles

- **The daemon owns bots.** `maestro-server` stores the records, composes the prompts, gates the
  tools and drives every run. The app asks it on each read and keeps no mirror.
- **Bot runs are automation runs.** Everything a bot does on its own is a run of an automation,
  either one the user made or one of the bot's three hidden ones. Scheduling, run history,
  retention, overlap and the Agents tab grouping are reused, not rebuilt.
- **Tasks are the work items.** A bot that wants code changed creates a task. The pipeline, or a
  loop, does the work in a worktree.
- **The model is told, the daemon enforces.** What must hold (read-only look-arounds, a tidy-up's
  single tool, memory line format, no secrets in memory) is checked in the daemon's permission
  settling and MCP gateway. Everything else is a rule in the preamble.

## Components

```mermaid
flowchart LR
  subgraph App["Tauri app"]
    UI["React views<br/>Bots list, bot page, dashboard,<br/>Agents bot cards, side-panel Bot tab"]
    Cmd["project/bots.rs, home.rs<br/>Tauri commands"]
  end
  subgraph Daemon["maestro-server"]
    Dispatch["dispatch.rs"]
    Runner["automation_runner.rs<br/>clock tick, start, launch, gate"]
    Gateway["mcp_gateway.rs<br/>tool gating"]
    Perm["session/handlers.rs<br/>permission settling"]
    Bots["bots.rs, bot_memory.rs"]
    Hidden["look_around.rs<br/>memory_tidy.rs<br/>bot_wake.rs"]
    Asks["asks.rs"]
    Summary["bots_summary.rs"]
  end
  subgraph Stores
    ADB[("automations.db<br/>bots, automations, runs,<br/>suggestions")]
    PDB[("projects.db<br/>tasks.bot_id, asks, sessions,<br/>agent_gates, usage_turns")]
    Home[["project/.maestro/bots/&lt;slug&gt;/<br/>SOUL.md, MEMORY.md, memory/,<br/>.history/"]]
  end
  Agent["Agent process (ACP)"]

  UI --> Cmd --> Dispatch
  Dispatch --> Bots & Asks & Summary & Runner
  Runner --> Hidden
  Runner --> Agent
  Agent -- "MCP tools" --> Gateway
  Agent -- "permission requests" --> Perm
  Gateway --> Bots & Asks & Hidden
  Bots --> ADB & Home
  Hidden --> ADB & Home & PDB
  Asks --> PDB
  Summary --> ADB & PDB & Home
```

| Layer            | Where                                                                                                            | What it holds                                                                                                  |
| ---------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Wire types       | `maestro-protocol/src/bot.rs`, `automation.rs`                                                                   | `Bot`, `Suggestion`, `BotsSummary`, `MemoryTidy`, `AutomationKind`, `RunTrigger`, `AutomationRunStatus::Gated` |
| Bot records      | `maestro-server/src/bots.rs`                                                                                     | CRUD, slug, home folder, hidden automations made on create, `V2_BOTS`                                          |
| Memory           | `bot_memory.rs`                                                                                                  | Preamble, `remember` and `forget`, the 200-line cap, secret check                                              |
| Questions        | `asks.rs`                                                                                                        | `leave_question`, the `asks` table, waiting runs, answer delivery                                              |
| Look-around      | `look_around.rs`                                                                                                 | Prompt, read-only permission branch, `suggest`, Start and Dismiss                                              |
| Tidy-up          | `memory_tidy.rs`                                                                                                 | Prompt, `rewrite_memory`, guard, `.history/`, Undo                                                             |
| Wake             | `bot_wake.rs`                                                                                                    | Finish detection, wake note, wake runs                                                                         |
| Usage-limit gate | `agent_gate.rs`, `automations.rs`, `automation_runner.rs`                                                        | Gated runs, `V3_GATED_RUNS`                                                                                    |
| Dashboard        | `bots_summary.rs`                                                                                                | One `BotsSummary` per connection                                                                               |
| App commands     | `src-tauri/src/project/bots.rs`                                                                                  | Thin wrappers, path to project id                                                                              |
| UI               | `src/views/collections/bots/`, `src/views/bots/BotsDashboard.tsx`, `AgentMonitor.tsx`, `side-panel/BotPanel.tsx` | Pages, cards, chips                                                                                            |

## Storage

- **`automations.db`** holds `bots`, the `automations` rows (with `bot_id` and `kind`), `runs`
  (with `payload` and `gated_until`) and `suggestions`. Migrations: `V2_BOTS` (bots, kind,
  suggestions), `V3_GATED_RUNS`, `V4_RUN_CHECKS` (`check_command`, `check_last`) and `V5_RUN_BOTS`
  (`runs.bot_id`).
- **`projects.db`** holds the `asks`, `tasks.bot_id`, the session rows (whose meta carries
  `bot_id`), `agent_gates` and `usage_turns`. Migration: `V17_BOTS`.
- **The bot's home** is `.maestro/bots/<slug>/` in the project, on whatever host the project lives
  on: `SOUL.md` (who it is, written by the user), `MEMORY.md` (what it learned, opened every
  session), `memory/<topic>.md` (details, read when needed), `skills/<name>/SKILL.md` (playbooks
  from a template) and `.history/` (tidy-up records). The
  slug is fixed at creation, so a rename never moves the folder.

## Features

### Bots and the bot page

A bot is a row in `bots`: name, purpose, avatar, colour, and default agent, model, effort and
permission mode. Saving a new bot creates its home, seeds `SOUL.md`, and creates its hidden
look-around, tidy-up and wake automations. Deleting it removes its folder and hidden automations,
and keeps or deletes its own automations as the user chooses. The bot page has Home, Jobs,
Memory, Soul and Settings tabs. The app calls a bot's own automations its jobs, next to its soul and memory; the Automations page, the MCP tools and the code keep "automation". Jobs show only on the bot's page: one card each on the Jobs tab, and every run of the bot under Runs on Home. The Automations page leaves out a bot's jobs, and any run whose `bot_id` is set. "Talk to <bot>" opens the bot's Home chat: its newest open session carrying `bot_id` that no run
and no task started, or a new one. Bot sessions leave the Agents tab's session list for a dock of
bots at its bottom, and the Home chat's Bot tab lists the bot's runs.

### Soul, memory and the preamble

Every session of a bot starts with a preamble built by `bot_memory::preamble`: who the bot is,
`SOUL.md`, `MEMORY.md` quoted as data, and the rules. It is the system prompt where the agent takes
one, otherwise it goes ahead of the first prompt and folds in the transcript. The MCP tools
`remember` and `forget` are listed only in bot sessions. `remember` writes
`- <date> · <text> · <where>`, so each line says where it was learned. It refuses a line that looks
like a secret, and refuses past 200 lines of `MEMORY.md` unless given a topic.

### Questions that can wait

`leave_question` stores an ask (up to 5 questions, 8 options each) and tells the agent to end its
turn. A run that asked is `waiting`, takes no capacity slot, and is kept out of the idle sweep. The
ask counts in Home's need-you number, shows on the bot's Home and in the session as an elicitation
card, and notifies. The answer goes back as the next prompt if the session is open. Otherwise the
automation starts again under the `answer` trigger with the question and answer quoted, followed by
what the first run was started with, or a task's stage restarts with them as a note.

### Look-around and suggestions

The app calls it a patrol; the code and the agent keep "look-around".

A hidden automation per bot, `look-around-<bot>`, kind `look_around`, off by default, on a cron
the user picks, with an optional focus. It runs in the strongest read-only mode the agent offers.
`look_around::decide` allows reads and an allowlist of read-only `git`, `gh` and `glab` commands,
and the gateway allows only `suggest` and read-only Maestro tools. Each run replaces the open
suggestions. Start makes a task in Queue that carries the bot; Dismiss is remembered, so the bot is
told never to suggest it again.

### Memory upkeep

A hidden automation per bot, `memory-tidy-<bot>`, nightly at 03:00 by default (weekly or off). It
fires only when a memory file changed since `.history/checked`, and a missed night is caught up at
the next daemon start. The prompt holds every memory file. The session's only allowed tool is
`rewrite_memory`, which `memory_tidy::rewrite` checks before writing. It refuses:

- paths outside the memory files
- an empty `MEMORY.md`
- secrets
- a rewrite keeping less than half the lines

A line written while the tidy-up ran is kept, and one removed meanwhile does not come back.

Each tidy-up is recorded in `.history/` as JSON (10 kept). Undo restores the old files and keeps
lines written since.

### Bot tasks and wakes

A task made by Start, or by `create_task` from any bot session, gets `tasks.bot_id` and runs on the
bot's agent and model as a plain task, without soul or memory. On every clock tick,
`bot_wake::due` compares each bot task's outcome (Review, Done, or halted: `InProgress` with a
`Failed` or `Blocked` stage) with the one last seen. The last seen are kept in memory and seeded at
daemon start. A changed outcome starts one run of the bot's hidden `wake-<bot>` automation, trigger
`wake`, with a note naming the task, the outcome and the pull request. The wake runs as the bot,
with every bot tool.

### Usage-limit gate for automations

Any session's refused turn closes its agent's gate in `agent_gates` (existing loop machinery).
`automation_runner::start` checks the gate after composing the run. While the gate is closed, the
run is recorded as `gated`, keeping its agent, payload and `gated_until`. On each tick,
`resume_gated` starts every gated run whose gate has opened, in place. Try now opens the gate. A run
refused mid-turn fails, and a gated copy with the same payload waits for the reset.

### A check before each run, and automations a bot makes

A scheduled automation may have a check: a shell command `automation_check` runs in the project,
off the clock's loop, within 60 seconds, when the automation comes due. On the next tick, exit 0
starts the run with what the command printed as its payload; the same output as the last run
started with, or any other exit, skips it without a trace; a check that could not run is a failed
run. A frequent schedule with a `gh` query thereby acts as an event trigger, with no relay and no
tunnel. `create_automation` from a bot's session makes an automation of the bot, on its agent:
the gateway writes the session's bot into the call, and the app lets a bot's session change or
delete only that bot's own plain automations.

### Templates and skills

The New bot dialog starts from a built-in template (CI watcher, Release notes, PR reviewer,
Dependency upkeep, Standup brief) or from scratch. A template fills in the name, colour and soul,
and brings its automations, on by default, and a skill. The app writes the skill into the bot's
home and saves the automations as the bot's own. The preamble lists the bot's skills by their
description and tells it to read one when a job matches, so only that bot sees them, on any
agent. Templates live in `src/views/collections/bots/templates/`.

### Where bots show

- **Agents tab:** a Bots section, one card per bot holding its runs and sessions, labelled
  Look-around, Memory tidy-up or Wake.
- **Session side panel:** a Bot tab with what started the session and the lines it remembered.
- **Collections:** the Bots list, with a look-around chip and a memory chip per row.
- **Bot page Home:** every run of the bot, jobs and upkeep, newest first.
- **Bots dashboard, per connection:** need-you, suggestions and tasks cards, bots with a week of
  cost, and Today (runs, look-arounds, wakes, questions, remembered lines, tidy-ups with Undo).
  Reached from one line on the connection's Home panel.
- **Bot tasks:** a live chip per task on the bot's Home and the dashboard.

## The hidden automations

| Automation          | Kind          | Trigger                               | Agent session                  | Tools beyond the agent's own       |
| ------------------- | ------------- | ------------------------------------- | ------------------------------ | ---------------------------------- |
| `look-around-<bot>` | `look_around` | cron, off by default                  | read-only mode, read allowlist | `suggest`, read-only Maestro tools |
| `memory-tidy-<bot>` | `memory_tidy` | `0 3 * * *`, skipped with nothing new | read-only mode                 | `rewrite_memory` only              |
| `wake-<bot>`        | `wake`        | a bot task's finish                   | the bot's own mode             | every bot tool                     |

All three are left out of the Automations page and the bot's automation counts. `start` composes
each run through `prepare`, which gives it the bot's agent, model and effort, the repository as its
workspace, and a prompt built at run time.

## A bot task's lifecycle

```mermaid
sequenceDiagram
  participant LA as Look-around run
  participant U as User
  participant D as Daemon
  participant P as Task pipeline
  participant W as Wake run
  LA->>D: suggest(title, why, ask)
  U->>D: Start
  D->>P: create task (bot_id, bot's agent and model), Queue
  P->>P: implement, review, open PR
  P-->>D: task reaches Review
  D->>D: tick: bot_wake::due sees new outcome
  D->>D: agent gate closed? then gated run, else start
  D->>W: wake-bot run, note as payload, bot preamble
  W->>D: remember / leave_question / create_task, or nothing
```
