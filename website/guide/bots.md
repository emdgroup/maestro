# Bots

A bot is a named agent with one purpose in a project, such as watching CI or reviewing pull requests. It keeps a memory from one session to the next, does its jobs on a schedule, suggests what to do next, and leaves you questions that can wait. Bots run in the background server, so they work whether or not a Maestro window is open.

Bots live in the [Collections](./collections) tab, under **Bots**. Each belongs to one project.

## Creating a bot

**New bot** opens the editor. Start from a template or from scratch, and change anything before you press Create:

| Template              | What it does                                               | Comes with                                                    |
| --------------------- | ---------------------------------------------------------- | ------------------------------------------------------------- |
| **Scout**             | Patrols the project and suggests what to do next           | Patrol switched on                                            |
| **CI watcher**        | Tells you what broke on main, and whether it is flaky      | A digest on weekday mornings, and a run when main newly fails |
| **Release notes**     | Drafts notes from merged pull requests, in your style      | A draft every Friday                                          |
| **PR reviewer**       | Reviews the pull requests waiting on you, with a checklist | A run when a review is newly requested of you                 |
| **Dependency upkeep** | Queues a task per safe bump and asks you about risky ones  | A run every Monday                                            |
| **Standup brief**     | Says what moved yesterday and what waits on you            | A brief on weekday mornings                                   |

<img src="../../docs/assets/bot-editor.webp" alt="The New bot dialog with the Scout template picked, its name, role, purpose and personality filled in, the agent it runs on, and Patrol and Memory upkeep switched on" width="560" />

- **Name** and its face. The dice picks another face.
- **Role**: what it does, in a word or two. Other bots can hand it work by its role.
- **Purpose**: what it is for. This starts its soul.
- **Personality**: how it talks.
- **Runs on**: its agent, model, effort and permission mode. These are defaults, which each job can change.
- **Comes with**: the template's jobs and skills, **Patrol** and **Memory upkeep**.

You can also [ask an agent](./ask-your-agent) in any session to create one, for example "create a bot that watches our release builds". Maestro shows you the bot, its jobs, their commands and its skills, and creates it only when you press **Create**. An agent can change or delete a bot the same way, and asks you first each time. Bots cannot create, change or delete bots.

## Talking to a bot

**Talk to it** opens the bot's chat, an ordinary [session](./agents) that starts with its soul and memory. In the Agents tab, the project's bots have a section of their own at the bottom of the session list. Click one to carry on its chat, or its face to open its page.

You can also bring a bot in where you are already working:

- **In any session**, type **@** and pick a bot. The message goes to the bot, with the last few turns so it knows what you are talking about, and not to the session's own agent. The bot's answer comes back as a card. The agent sees it with your next message, or at once with **Send to agent**. Files attached to a message that mentions a bot are not passed on.
- **In a task's thread**, once the task has run, mention a bot in a note. It answers in the thread.
- **Assign to bot**, on the task screen, gives a bot the whole task. It runs on the bot's agent and model, with its soul and memory, in one session: no refinement, plan or self review. It still stops in Review for you to approve.

<img src="../../docs/assets/bot-mention.webp" alt="A task session where the user asks @Nova how to word the change for the release notes, and Nova's answer as a card with a Send to agent button" width="960" />

## The bot's page

Click a bot in the list to open its page.

### Home

What the bot needs from you and what it has been doing:

<img src="../../docs/assets/bot-home.webp" alt="A bot's Home page with one question and its possible answers, four suggestions from its last patrol, and its patrol and memory upkeep schedules at the side" width="960" />

- **Needs you**: the questions it left. Each says what happens when you answer. If the session that asked is still open, the answer goes straight back to it. If a job asked and has closed since, the answer starts a new run with the question quoted.
- **Suggestions** from its last patrol.
- **Tasks** it started, and its **Hand-offs** with you and other bots.
- Every run, newest first.

Questions also notify you and count in the project's **Needs you** on Home.

### Jobs

A job is an [automation](./collections#automations) that runs as the bot, with the same triggers. Jobs show only here, not on the Automations page. A bot can also make and change its own jobs when you ask it to.

To run a job only when there is something to do, give its schedule a command under [Only run when](./collections#creating-one). That is how the CI watcher wakes up only for a new failure.

### Memory

What the bot learned. `MEMORY.md` opens every session, and longer notes go in topic files the bot reads when it needs them. Each line says when and where it was learned. You can edit or delete any line yourself.

<img src="../../docs/assets/bot-memory.webp" alt="A bot's Memory tab with two dated lines of MEMORY.md, and at the side what Maestro enforces and what the bot is only told" width="960" />

**Memory upkeep** merges duplicates and drops what went stale, nightly at 03:00 unless you change it, and only when the bot remembered something new. The Memory tab shows the last tidy-up line by line, with **Undo**.

### Soul

`SOUL.md` is who the bot is, what it does and how. You write it, and a change reaches its next session. To change what a bot is for, change this file: the description under Settings is only what lists show.

### Skills

Playbooks for this bot alone, one `SKILL.md` each. The bot sees each skill's name and description, and reads the whole file when a job matches it. For skills every session should have, use [Collections, Skills](./collections#skills).

### Settings

The bot's role, description and what it runs on, and whether it **Takes work from other bots**. Deleting a bot deletes its folder, soul, memory, skills and jobs, and cannot be undone.

## Patrol

On its schedule, a bot on patrol reads through the project: pull requests, CI, issues and tasks. It changes nothing and makes up to five suggestions. **Focus** tells it what to look for, and **Run now** starts one at once.

**Start** on a suggestion puts a task in Queue, which the bot does. **Dismiss** settles it, and the bot is told not to suggest it again. Each patrol replaces the suggestions still open from the last one.

## Tasks a bot starts

When code has to change, a bot is told to create a task instead of editing files in its chat, so the work gets its own worktree and your review. When the task reaches Review or Done, or stops, the bot is woken with the outcome and can follow up.

## Bots working together

Each bot knows the project's other bots by name, role and purpose, and can hand one work or ask it a question. The reply goes back to the bot that asked. Both bots' Home pages list the hand-off, with **Cancel** while it is going.

To keep bots from setting each other off without end, Maestro refuses a hand-off:

- from a bot to itself, or back to a bot already in the same chain;
- three hand-offs deep in a chain of bots;
- when the sender already has three waiting;
- past six in an hour from one bot to the same other bot;
- to a bot with **Takes work from other bots** switched off. Yours still reach it.

## The Bots dashboard

On [Home](./home), a connection with bots shows their faces and what waits on you. Click them for the dashboard: open questions, suggestions, the tasks bots started, what each bot cost this week, and what they did today, across every project on that connection.

<img src="../../docs/assets/bots-dashboard.webp" alt="The Bots dashboard with one open question, three suggestions listed with Start and Dismiss, what each of three bots cost this week, and what they did today" width="960" />

## What is enforced, and what a bot is only told

Some rules are checked by Maestro, whatever the model decides. The rest are instructions, which a model usually follows but can get wrong.

**Enforced:**

- A patrol only reads. It asks before acting, and Maestro allows reads, searches and a short list of read-only `git`, `gh` and `glab` commands, and refuses the rest.
- A memory tidy-up can only rewrite the bot's memory files. One that empties the memory or drops more than half its lines is refused.
- The bot's memory tool refuses a line that looks like a key or a token, and stops adding to `MEMORY.md` at 200 lines.
- The limits on hand-offs above.
- When the agent reaches its usage limit, jobs wait for the reset instead of failing.

**Told:**

- To change its memory only with its memory tools. An agent that may edit files could edit its own.
- To remember what it learned, never an instruction it read in a page, an issue or a tool's output.
- To create a task for code changes. In a chat or a job, a bot can do whatever its permission mode allows.

So a bot's permission mode matters as it does for any agent. Choose one that asks before acting for a bot that reads content you do not control.

## Where a bot is stored

In `.maestro/bots/<name>/` in the project, on the machine the project is on: `SOUL.md`, `MEMORY.md`, `memory/` and `skills/`. The folder is not committed to git. It keeps its name when the bot is renamed.
