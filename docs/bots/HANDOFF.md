# Bots branch: hand-off notes

Where `maestro/harsh-vine-324` stands on 2026-12-22, for whoever picks it up next. The plans are
the record of what was decided; this file only says where the work stopped and what to watch for.

## Read first

- `docs/bots-plan.md`: the bots feature, phases 0 to 6, all built. Its "Phase status" table and
  per-phase "built" notes are current.
- `docs/bots/collaboration.md`: bots working together (mentions, hand-offs, sync). Phases A, B and
  D are built; C is partly built. Its build lists record each change of decision with its date.
- `docs/bots-architecture.md`: how the pieces fit, daemon and app.
- `docs/bots/mock.html`: the UI mock the build followed.
- `maestro-server/AGENTS.md`: the daemon notes, including bots, hand-offs and the preamble.

## Collaboration phases

| Phase | What                                                    | State                       |
| ----- | ------------------------------------------------------- | --------------------------- |
| A     | `handoffs` table, mention in a task thread, assign task | Built                       |
| B     | Bots hand work to each other, guardrails                | Built                       |
| C     | Colleagues section in each bot's preamble               | List built, rest waiting    |
| D     | Mention a bot in any session's composer                 | Built, tried live in dev324 |

Phase C's unbuilt items (24-hour colleague activity, waiting hand-offs, suggestions not repeated)
wait for an explicit go from the user.

## How a session mention works now

Decided while trying it live on 2026-12-22, which reversed two earlier proposals:

1. A message that mentions a bot goes to the mentioned bots only. The session's agent never sees
   that message.
2. The mention shows in the session as the user's own message, then a card with the bot's face,
   name, status (Working, Could not finish or Cancelled; nothing when it replied), the reply and
   **Send to agent**.
3. The reply never prompts the session's agent by itself. The daemon puts every reply that agent
   has not seen in a `<context>` block ahead of the user's next prompt in that session
   (`handoffs::take_mentions`, called from the `Prompt` arm in `dispatch.rs`) and sets
   `delivered_at`. Send to agent sends a one-line prompt so that happens at once; the button
   disappears once the reply is delivered.

## Known limits

- After a reload, replayed transcript messages carry the time of the replay, so mention cards
  made earlier gather above the first message. Fix: record the real send time on replayed
  messages (marked with a `ponytail:` comment in `botNotes.ts`).
- Files or attachments in a message that mentions a bot are dropped: only the text is handed off.
- A card has no Cancel; cancelling a hand-off is on the bot's Home.
- No test renders the composer through `AgentBottomBar` and `AgentScrollOverlays`, which forward
  its props one by one. A prop added to `ComposeBar` has to be threaded through both by hand
  (`3fa308e9` fixed one that was not).

## Working on this branch

- `PROTOCOL_VERSION` is 24 (main shipped 23 in 1.0.1, so the branch bumps past it); `projects.db` gains `V16_BOTS`, after main's `V15_AGENT_SETTINGS`.
- Server tests: `cargo test -p maestro-server --bin maestro-server`. Bindings:
  `cargo test -p maestro --lib generate_typescript_bindings`. Frontend: `bun run test`,
  `bunx tsc --noEmit`, `bun run lint`, `bun run format`, `bun run format:rust`.
- A dev instance runs with its own data directory only (`MAESTRO_DATA_DIR` under
  `%LOCALAPPDATA%\com.maestro.dev<N>`). Never touch the installed app's stores or daemons.
