# Bots working together: mentions, hand-offs and sync

**Status: phases A and B decided on 2026-12-17, A built and reviewed, B built.** The plan (`docs/bots-plan.md`)
left this open after phase 6: "Bots talking to each other is for a later discussion." The answers
are under "Decisions" at the end; phases C and D stay proposals.

## What exists to build on

Every piece below reuses something the bots already have. Nothing here is a new runtime.

| Have                                                                                                  | Where                       |
| ----------------------------------------------------------------------------------------------------- | --------------------------- |
| A hidden `wake` automation per bot, started with a note as its payload, running as the bot            | phase 5, `bot_wake.rs`      |
| A run carries a payload fenced as data, and its final text as `runs.result`                           | automations                 |
| A task records its bot (`tasks.bot_id`) and runs on the bot's agent and model; a finish wakes the bot | phase 5                     |
| `leave_question`: a durable question to the user, answered into the same session or a new run         | phase 2, `asks.rs`          |
| `comment_task`: an agent writes into a task's thread                                                  | MCP task tools              |
| The composer's `@` popup, which today lists the session's files                                       | `useMentionAutocomplete.ts` |
| The bot's preamble, built again on every spawn and load from its soul and memory                      | `bot_memory::preamble`      |
| The usage-limit gate on every run, and the run row as the one record of what happened                 | phase 5                     |

## One primitive: a hand-off

The three asks (a user mentions a bot, a bot delegates to a bot, bots stay in sync) are cheapest as
one primitive with several entry points, rather than three features.

A **hand-off** is a brief given to a bot by someone (the user or another bot), from somewhere (a
session, a task, a bot's run). It starts one run of the receiving bot, through its existing `wake`
automation with a new trigger `handoff`. The brief and where it came from are the payload. The
run's result is the reply, delivered back to where the hand-off came from.

```mermaid
sequenceDiagram
    participant U as User or bot A
    participant D as Daemon
    participant B as Bot B (run)
    participant S as Source (session, task or bot A)
    U->>D: hand off "brief" to B (from source)
    D->>D: handoffs row: open
    D->>B: run of B's wake automation, trigger handoff, payload = brief + source
    B->>B: works: reads, remembers, asks, create_task...
    B-->>D: turn ends, runs.result
    D->>D: handoffs row: replied, reply = result
    D->>S: deliver reply (task comment, session note, or wake A)
```

### The `handoffs` table

In `automations.db`, beside `bots` and `runs`, one migration:

| Column                      | What                                                                    |
| --------------------------- | ----------------------------------------------------------------------- |
| `id`                        | integer                                                                 |
| `project_path`              | as every row                                                            |
| `to_bot_id`                 | the bot given the work                                                  |
| `from_bot_id`               | the bot that handed it off, null for the user                           |
| `source_kind`               | `session`, `task` or `run`                                              |
| `source_ref`                | the session's `agent_id` + `acp_session_id`, the task id, or the run id |
| `brief`                     | what was asked, capped like a payload                                   |
| `status`                    | `open`, `working`, `replied`, `failed`, `canceled`                      |
| `run_id`                    | the receiving bot's run                                                 |
| `reply`                     | the run's result when it ends, or why it failed                         |
| `depth`                     | 0 from the user, the sender's depth + 1 from a bot (see guardrails)     |
| `created_at`, `finished_at` |                                                                         |

A hand-off is a row before its run starts, as a run is before its session: one that fails to start
is still one that happened, and the sender is told.

## 1. The user mentions a bot

Three entry points, one for each place a user already writes.

### In a task's thread: `@Scout what broke here?`

The most natural one, because a task is already the unit of work and its thread is already where
agents and the user write to each other.

- The thread's comment box gets the `@` popup, listing the project's bots.
- Posting a comment that mentions a bot hands the comment off to it, `source_kind = task`. The
  payload carries the task's title, description, stage, branch and the last few thread entries.
- The reply is written into the task's thread as a comment from the bot (avatar and name), through
  the same path as `comment_task`. The bot can also update the task, queue it, or `create_task` a
  follow-up, as it can today.
- Mentioning two bots hands off to each, in parallel.

### Assigning a task to a bot

A bot picker on the task card's menu and in the task's detail: **Assign to Scout**. That sets
`tasks.bot_id`, so the task already runs on Scout's agent and model and wakes Scout when it ends
(phase 5). Proposed: assigning also hands off to Scout with "You were assigned this task", so the bot
can read it first, sharpen the description, ask a question or queue it, instead of the task simply
running under its name. Dropped after review (see Decisions): the bot waits for the run. Unassigning
clears `bot_id` and puts the project's agent and model back.

### In any session's composer: `@Scout check if CI agrees`

- The composer's existing `@` popup gets a **Bots** section above the files: avatar, name, purpose.
  Picking one puts a bot chip in the message.
- On send, a message with a bot chip is handed off to the bot, `source_kind = session`, and the
  session's agent never sees it. (First proposed: the text left after the chip also went to the
  agent. Changed 2026-12-22 after trying it: "Hi @George" sent "Hi" to the agent, which answered
  as if asked.)
- The payload carries the brief and the last few turns of the session as text, fenced as data:
  the bot cannot read another agent's transcript otherwise.
- The reply comes back as a **note** in the origin session's transcript: a bot card ("Scout
  replied") that is the app's own block. The reply never prompts the session's agent on its own:
  it goes, fenced as data, with the user's next prompt there, or at once with **Send to agent**.
  (First proposed: only Send to agent passed it on. Changed 2026-12-22: the agent has to see the
  reply for the mention to be of use in its session.)
- While the bot works, the note shows as a working chip in the transcript, as a subagent does.

Mentioning in a bot's own Home chat is just talking to it, as today.

## 2. A bot hands work to another bot

### Tools

Two MCP tools, listed only in a bot's session (as `remember` is):

- `list_bots`: the project's other bots, name, slug, purpose, and whether each takes hand-offs.
  The preamble already lists them in one line each (see sync below); the tool is for the full
  purpose and status.
- `hand_off(bot, brief, task_id?)`: makes the row, starts the run, returns the hand-off id at once.
  It does not wait: a turn cannot hold open while another bot works, and the gateway's 90-second
  call limit would cut it off.

### The reply

When the receiving run ends, the sender is **woken** with the reply, exactly as a task finish wakes
it today: a run of the sender's `wake` automation with a note "Release notes replied to your
hand-off: …". The sender then remembers it, carries on, or tells the user. If the sender's Home
chat that made the hand-off is still open, the reply goes into that session instead (as an answered
`leave_question` does), so a conversation the user is watching carries on in place.

### Code work goes through tasks

A bot asking another bot to change code hands off a brief, and the receiving bot makes the task
(`create_task`, with its own `bot_id`). `create_task` itself does not take a different bot: the
receiving bot decides how to do the work, which keeps one owner per task and one bot woken when it
ends.

### Guardrails

Bots calling bots is where loops and runaway spend come from. Each rule is cheap and enforced by
the daemon, not the prompt:

- **Depth.** A hand-off from a bot carries depth sender + 1. Depth 3 is refused with a message
  telling the bot to ask the user instead.
- **No cycles.** A bot cannot hand off to itself, nor to a bot that has an open hand-off back to
  it in the same chain.
- **Rate.** At most N open hand-offs from one bot at a time (proposed 3), and at most M hand-offs
  between the same two bots per hour (proposed 6). Over that, refused with the reason.
- **Opt-in per bot.** Settings: **Takes work from other bots**, on by default. Off, `hand_off`
  to it is refused and `list_bots` says so. The user's own mentions always reach it.
- **No escalation.** The receiving run uses the receiving bot's own agent, model, mode and
  permissions. A look-around run (read-only) is refused `hand_off`, as it is refused every tool but
  `suggest` and the read-only ones.
- **Usage gate.** A hand-off run is a run, so it waits behind the usage-limit gate like any other.
- **Visible.** Every hand-off is a row the user sees (next section). Cancel on an open one cancels
  its run.

## 3. Bots stay in sync

Sync is cheapest as context, not as extra runs. Three layers, from free to paid:

### Each bot's preamble gets a short "your colleagues" section

Built on every spawn and load, like the rest of the preamble, so it is never stale:

- One line per other bot: name, purpose, and whether it takes hand-offs.
- What each did in the last 24 hours, capped (proposed 5 lines per bot, 20 in all): the first line
  of each run's result, the tasks it started and how they ended, its open hand-offs.
- Open hand-offs addressed to this bot that are still waiting.

That covers "who does what" and "don't redo what Scout did this morning" with no new runs and a few
hundred tokens.

### Team notes: `.maestro/bots/TEAM.md`

A file every bot reads in its preamble and writes with `remember` given `scope: "team"`. The same
rules as `MEMORY.md`: dated lines, never instructions, `forget` with the same scope. It is where a
bot writes "the release branch is frozen until Friday" so every bot knows. It shows as a **Team
notes** entry on the Bots dashboard, editable like a bot's memory.

Upkeep: the nightly memory tidy-up of one bot would be the wrong owner. Proposed: a project-level
hidden automation `team_tidy`, made with the first bot and deleted with the last, running the same
no-tools `rewrite_memory` pass, with Undo on the dashboard.

### Suggestions do not repeat across bots

A look-around's prompt already lists the bot's own open and dismissed suggestions. It also gets the
other bots' open suggestion titles, so two patrolling bots do not both suggest "fix the flaky
test".

A scheduled stand-up (all bots meet once a day) is not proposed: the preamble section gives every
run the same picture without the extra runs. It can be a template later (an automation of one bot
whose prompt is "read your colleagues' day and write the digest to team notes").

## What the user sees

- **On the receiving bot's Home**, a hand-off is a card above its runs: "From Scout · check whether
  #44's failure is flaky", with the source as a link (the task, the session, the bot). Working,
  then replied, with the reply's first line.
- **On the sending bot's Home**, "Handed to Release notes · waiting", then the reply.
- **On the Bots dashboard's Today**, `Scout → Release notes: draft notes for #44 · replied`.
- **In a task's thread**, the bot's reply as its own comment. **In a session**, the bot note card
  with Send to agent.
- **Settings**, one toggle: Takes work from other bots.

## How it would be built, in phases

| Phase | What                                                                                                                        |
| ----- | --------------------------------------------------------------------------------------------------------------------------- |
| A     | `handoffs` table, `handoff` trigger on the wake automation, delivery of the reply. Mention in a task thread. Assign to bot. |
| B     | `hand_off` and `list_bots` tools, guardrails, wake on reply, Home cards, dashboard line, the Settings toggle.               |
| C     | The colleagues section in the preamble, team notes with their tidy-up, suggestions not repeated.                            |
| D     | Mention in any session's composer, with the bot note card and Send to agent.                                                |

A first, because a task thread is the cheapest place to show a mention end to end: the reply path
(`comment_task`) exists. D last, because the note card is a new kind of transcript block.

Protocol: `HandOff`, `ListHandOffs` and `CancelHandOff` requests, `HandOffsChanged` pushed like
`asks-changed`. `PROTOCOL_VERSION` is already bumped on this branch.

## Decisions (locked 2026-12-17)

- **This round is A, then B**, with a review between them. C and D wait.
- **Assigning a task to a bot means the bot owns it**: it sets `tasks.bot_id` and the bot's agent
  and model. Revised after the phase A review: assigning hands nothing off. The bot waits for the
  task to be executed and hears of it when it reaches Review or Done, as with any task it owns.
  The card shows the owning bot's face in the corner where the agent's icon was.
- **A bot's task is run by the bot, whole** (decided at the phase A review): no refinement, no plan
  and no self review. One session in the task's worktree, on the bot's agent and model, with its
  soul and memory and its tools. The task still lands in Review for the user to approve.
- **`@` in a task's thread only once the task has run** (decided at the phase A review). Before
  that the thread holds nothing to ask about, and a new task goes to a bot with Assign. "Has run"
  means the thread holds an entry not written by the user.
- **No team notes.** Sync, when it comes (C), is the colleagues section in the preamble only.
- **Guardrails as proposed**: depth 3, 3 open hand-offs per bot, 6 per pair of bots per hour, and
  Takes work from other bots on by default.
- Questions 1 and 2 belong to phase D, and were decided before it (2026-12-21) as proposed: the
  session's agent also gets the text left after the chip (reversed 2026-12-22: a mention is the
  bots' alone), and a bot's reply to a session mention
  is a note card with Send to agent, never a prompt on its own.

## Phase A: build list

Daemon:

- `RunTrigger::Handoff`, stored as `handoff`.
- `V7_HANDOFFS` in `automations.db`: the `handoffs` table above.
- `handoffs.rs`: make the row, compose the payload (for a task: its title, description, stage,
  branch, the last thread entries), start the run of the bot's wake automation, and on the run's end
  write the reply where it came from. A run the usage gate restarts, or a run that left a question
  and is followed by an answer run, carries the hand-off over to the new run.
- `bot_wake::as_run` takes the trigger: a hand-off gets its own rules, telling the bot that its final
  message is the reply.
- Requests `HandOff` and `ListHandOffs`, push `HandOffsChanged`. `SetTaskBot` on the task store sets
  or clears `tasks.bot_id`.
- A reply in a task's thread is a `note` authored `bot:<id>`, and so is `comment_task` from a bot's
  session.

App:

- Commands `hand_off`, `list_hand_offs`, `set_task_bot`, the `hand-offs-changed` event.
- The task thread's note box offers the project's bots on `@`, once the task has run; posting hands
  the note off to each bot still named in it. A bot at work on the task shows under the thread until it replies. A bot's entry
  shows its face and name.
- The task's detail gets an Assign to bot picker.
- A run started by a hand-off is labelled Hand-off on the bot's page.

## Phase B: build list

Daemon:

- `V8_HANDOFF_GUARDS`: `bots.refuses_handoffs` (the toggle, off by default so a bot takes work),
  and on `handoffs` the `parent_id` the chain is walked by, the sender's `from_session` and
  `delivered_at`. A `canceled` status.
- `list_bots` and `hand_off` in the MCP manifest, listed only in a bot's session. `hand_off` is
  answered on the daemon's loop, which can start the receiving run.
- The guardrails above, refused with a reason that tells the bot to ask the user instead.
- The reply to a bot: into the chat it handed off from while that is open, otherwise a run of its
  wake with a new trigger, `reply`. Told once, also after a restart.
- `CancelHandOff`, which stops the run. The dashboard's Today gets a line per hand-off: on the
  sender's row from a bot, on the receiver's from the user.

App:

- The bot's Home lists its hand-offs above its runs, sent and received, with where each stands,
  the reply's first line, its task, and Cancel while working.
- Settings: **Takes work from other bots**.
- Runs started by a reply are labelled Reply.

## Phase C: build list

Built:

- **Your colleagues** in the preamble: the project's other bots, one line each, the same lines
  `list_bots` answers (name, title, slug, whether it takes work from other bots, purpose), with a
  nudge to use `hand_off`. Left out when the bot is alone. `bots::for_session` reads the bot and
  the project's bots under one lock and builds the preamble, so every start and reload sees the
  bots as they are.

Not built yet, waiting for a go:

- What each colleague did in the last 24 hours (results, tasks, open hand-offs), capped.
- Open hand-offs addressed to this bot that are still waiting.
- Suggestions not repeated.

## Phase D: build list

Daemon:

- `HandOffRequest` takes the session the bot was mentioned in and that session's last turns. The
  turns go into the payload, inside the fence, as data. The session is kept in `from_session` and
  exposed on `Handoff`. A user's hand-off has no sending bot, so its reply never prompts a
  session on its own.
- The replies the session's agent has not seen go with the user's next prompt there:
  `handoffs::take_mentions` puts them in a `<context>` block (the user's message, then the reply,
  fenced as data) after any bot preamble, sets `delivered_at`, and tells the windows. The user's
  bubble hides `<context>` blocks, as it does every other. Changed 2026-12-22 after trying the
  card alone: the agent could not see the reply, which is the point of mentioning a bot in its
  session.

App:

- The composer's `@` popup lists the project's bots above the files (face, name, title), matched
  on name or title. In a bot's own chat that bot is left out: talking to it is not a mention.
- On send, each mentioned bot gets the whole message and the session's last six turns. A message
  that mentions a bot is the bots' alone; the session's agent never sees it.
- Each mention shows in the transcript as the user's message, then a card, both made from the
  hand-off rows, so they survive a reload. The card has the bot's face and name, Working, Could
  not finish or Cancelled while that is how it stands, the reply, and **Send to agent** until the
  agent has seen the reply, which sends "Scout replied to ..." (the daemon attaches the reply).
  Both stand before the first message sent after the mention. A replayed transcript stamps its messages with
  the replay's time, so after a reload older cards gather above the first message.

## Known limits

- After a reload, mention cards made earlier gather above the first message, as said above. The fix
  is to record the real send time on replayed messages (see the `ponytail:` comment in
  `botNotes.ts`).
- Files attached to a message that mentions a bot are dropped: only the text is handed off.
- A mention card has no Cancel; cancelling a hand-off is on the bot's Home.
- No test renders the composer through `AgentBottomBar` and `AgentScrollOverlays`, which forward its
  props one by one, so a prop added to `ComposeBar` has to be threaded through both by hand.
- Phase C's 24-hour colleague activity, waiting hand-offs and suggestions not repeated are not built.

## Open questions

1. **Mention in a session: does the session's agent also get the message?** Proposed: yes, the
   text left after the chip. Alternative: a mention always goes to the bot alone.
2. **A bot's reply to a session mention: note card with Send to agent, or straight into the
   session's prompt?** Proposed: the card, for the injection reason above.
3. **Assign to bot: does assigning hand off ("read it first"), or only set the bot the task runs
   as?** Proposed: hand off, so assignment means the bot owns it.
4. **Team notes: in, or only the colleagues section?** Team notes add a file and a tidy-up.
5. **Guardrail numbers**: depth 3, 3 open hand-offs per bot, 6 per pair per hour.
6. **Takes work from other bots: on or off by default?** Proposed on.
7. **Which phase first?** Proposed A (task thread and assignment).
