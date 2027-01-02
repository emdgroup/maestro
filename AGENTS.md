# AGENTS.md

This file provides guidance to harness such as Claude Code (claude.ai/code) when working with code in this repository.

1. Don’t assume. Don’t hide confusion. Surface tradeoffs.

2. Minimum code that solves the problem. Nothing speculative.

3. Touch only what you must. Clean up only your own mess.

4. Define success criteria. Loop until verified.

## Project Overview

**Maestro** - Tauri desktop app orchestrating autonomous AI coding agents. Users manage tasks on Kanban board, agents execute in isolated git worktrees with real-time monitoring. React + TypeScript frontend, Rust backend.

`docs/automations-plan.md` is the working plan for the Automations feature and the resident
`maestro-server` it runs on. It is phased, and each phase records the decisions already locked, so
read it before touching the daemon, session lifetime, or automation storage.

`docs/loops-plan.md` is the working plan for the Loop run mode, in which a task iterates in fresh
sessions until its checks pass. It covers loop engineering concept by concept, so read it before
touching the task pipeline for loops.

## Development Commands

### Frontend Development

```bash
bun run dev           # Start Vite dev server (port 5173)
bun run build         # TypeScript check + Vite production build
bun run test          # Run Vitest unit tests
bun run test <pattern>   # Run single test file (e.g. bun run test usePathNavigation)
bun run test:e2e      # Build the real binary and run the WebdriverIO E2E suite (needs a display)
bun run lint          # Run oxlint
bun run lint:fix      # Auto-fix lint issues
bun run format        # Check formatting with oxfmt
bun run format:fix    # Fix formatting with oxfmt
```

### Tauri Development

```bash
bun run tauri:dev     # Start Tauri dev mode (frontend + Rust backend)
bun run tauri build   # Build production Tauri app
bun run tauri build --debug --runner cargo-xwin --target x86_64-pc-windows-msvc      # Cross-compile for Windows
bun run tauri:gen     # Regenerate TypeScript bindings from Rust models
```

### Rust Backend

```bash
cd src-tauri
cargo build           # Build Rust backend
cargo test            # Run Rust tests
cargo check           # Check compilation without building
```

Formatting is a workspace-level concern, so it runs from the repo root rather than `src-tauri/`,
and has scripts alongside the frontend's `format`/`format:fix` so both halves are driven the same
way:

```bash
bun run format:rust       # Check formatting with rustfmt
bun run format:rust:fix   # Fix formatting with rustfmt
```

There is no `rustfmt.toml`: the settings are stock rustfmt, and the absence of a config file is
what keeps them that way. The tree was reformatted wholesale once, in `613fcabf`, after having
drifted to 1349 unformatted hunks across 148 of 161 files — run `format:rust` before pushing so
that does not have to happen twice. CI runs both scripts, so neither half can drift again.

**`.oxfmtrc.json` ignores what release-please writes.** `CHANGELOG.md`,
`.release-please-manifest.json` and `src-tauri/tauri.conf.json` are machine-written on every
release and cannot be kept formatted. The config file lists only `$.version` as an extra-file
path for `tauri.conf.json`, which reads like a targeted edit, but release-please's JSON updater
parses the whole document and re-serializes it with `JSON.stringify(data, null, 2)` — the 0.24.0
release expanded two single-line arrays that way. Formatting any of the three lasts until the next
release and then turns the release pull request red, which is why they are ignored rather than
fixed. `src/types/bindings.ts` is on that list for the same reason: a generator owns it.

## Architecture

### Tech Stack

- **Frontend**: React 19 + TypeScript, Vite build, Tailwind CSS 4.1
- **Backend**: Tauri 2 (Rust), SQLite for persistence
- **State Management**: Zustand with Immer middleware
- **UI Components**: shadcn/ui components
- **Data Fetching**: TanStack Query for all IPC operations (100+ hooks co-located in service files)
- **Type Safety**: specta + tauri-specta for Rust → TypeScript type generation

### Code Structure

**Frontend (`src/`):**

- `views/` — top-level route views (KanbanView, AgentsView, WorktreesView, CollectionsView, HomeView, UsageView, and SettingsDialog)
- `components/` — reusable UI components organized by domain (kanban/, execution/, common/, layout/, settings/, ui/)
- `services/` — IPC service layer with co-located TanStack Query hooks (task.service, worktree.service, execution.service, project.service, connection.service, settings.service, integration.service, integration-lookup.service, acp-auth.service, canvas.service)
- `store/` — Zustand stores (boardStore, configStore, navigationStore, projectStore, reviewStore, sessionActivityStore, shortcutStore)
- `contexts/` — React contexts (KanbanContext, BoardActionsContext)
- `providers/` — Provider components (QueryProvider, ThemeProvider)
- `utils/` — hooks/ (useExecuteTask, useKeyboardNavigation, usePathNavigation, etc.; not TanStack Query — those live in services/), helpers/, constants/

**Rust backend (`src-tauri/src/`):**

Code is organized by **domain**, not by layer. Each domain module owns its own
handlers (`handlers.rs` or `*_handlers.rs`), models (`models.rs` or `*_models.rs`),
and logic, so a feature touches one directory rather than three.

- `core/` — cross-cutting foundations: `schema.rs` (SQLite schema + migration), `connection.rs` (incl. `get_project_with_git_conn()`), `project_storage.rs`, `AppState`
- `project/` — project CRUD, handlers, models, `git_ops.rs`, `lock.rs` (asks the connection's daemon for the project lock, and for takeovers), `prime.rs`, `import.rs` (moves what earlier builds stored in the app into the daemon)
- `task/` — task commands, each one round trip to the daemon that stores the task (see "Tasks live in the daemon" in `maestro-server/AGENTS.md`), the app's models converted from the protocol rows, `attachments.rs`, `ops.rs`
- `git/` — worktree lifecycle/query/staging, `merge.rs`, `review.rs`, worktree, diff and review models, `remote.rs` (remotes and branches). The git work runs here; the worktree and review rows are the daemon's
- `acp/` — ACP session management: `manager.rs`, `registry.rs`, `transport*.rs`, `reader_task.rs`, `deploy.rs`, `replay.rs`, `host_tools.rs`, and session/prompt/discovery/file/meta/auth handlers
- `execution/` — PTY spawning (local + remote), `queue.rs` and `capacity.rs` (the app's view of the daemon's capacity), handlers, models
- `connectivity/` — SSH (`ssh/`), WSL, Docker, SFTP, filesystem handlers, `files.rs` (file operations and copies onto any connection), `exec_channel.rs` (remote commands, `shell_quote`), connection models
- `integration/` — issue-tracking providers (`providers/`), `lookup/`, `keychain.rs`, `pull_request/` (forges), `pull_request_sweep.rs` (what became of the pull requests tasks wait on)
- `settings/` — app settings handlers and models, `store.rs` (reading and writing the settings table)

**maestro-server (`maestro-server/src/`):**

Separate binary, run as a resident daemon and downloaded by `acp/deploy.rs`. Acts as ACP intermediary between Tauri and AI agents. Communicates with Tauri via JSON-framed messages on stdin/stdout. Key files: `main.rs` (entry), `dispatch.rs` (message routing), `session/` (`handlers.rs` ACP session lifecycle, `connection.rs`, `command_loop.rs`, and `v2/` for agents that speak ACP v2), `sessions.rs` (session types), `agent/` (`spawn.rs` subprocess spawn, `detection.rs` agent discovery, `registry.rs` agent registry), `agent_restart.rs`, `terminal.rs` (terminal I/O), `file_ops.rs` (file operations), `mcp_gateway.rs` + `mcp_stdio.rs` (Maestro's own MCP server, see
`maestro-server/AGENTS.md`), `tool_check.rs`, and the task pipeline: `scheduler.rs`, `task_runner.rs`, `task_turn.rs`, `session/task_gate.rs`, `task_restart.rs`, `pipeline_settings.rs` (see "The daemon drives the task pipeline" in `maestro-server/AGENTS.md`).

**maestro-protocol (`maestro-protocol/src/`):**

Shared crate defining the JSON message types between maestro (Tauri) and maestro-server, and the
rules both sides have to apply alike. The wire types sit in private modules by domain, all
re-exported from `lib.rs` so every `maestro_protocol::X` path is flat: `messages.rs` (the
`ServerRequest` and `ServerResponse` enums, with the message tests in `messages/tests.rs`),
`framing.rs`, `session.rs`, `task.rs`, `loops.rs`, `pipeline.rs`, `project.rs`, `automation.rs`,
`bot.rs`, `collections.rs` and `usage.rs`. The shared rules are public modules, one each: `completion.rs` (the completion marker and
review cap), `worktree_names.rs`, `paths.rs` (path tidying and the home directory),
`attachments.rs`, `fs.rs` (file operations, run by the app for a local project and by the server for every other), `mcp_args.rs` (MCP tool arguments) and `skill_names.rs`. It stays light because
`maestro-server` is built on its own for remote hosts: anything heavier sits behind an optional
feature, `image` for scaling attachments and `process` for `command_ext::NoConsoleWindow`.

**Cargo workspace:** Root `Cargo.toml` defines three members: `src-tauri`, `maestro-server`, `maestro-protocol`. Build from repo root with `cargo build` or from `src-tauri/` for the Tauri app only.

### Domain notes live beside the code

Each part of the tree carries its own `AGENTS.md`, loaded when an agent works in that directory.
Read the one for the area you are about to change. Do not add a `CLAUDE.md` anywhere in the tree:
Claude Code (v2.1.277+) reads `AGENTS.md` itself, and only while no `CLAUDE.md` or
`CLAUDE.local.md` sits on the path, so one stray file silently drops every note below.

| File                       | Covers                                                                                                                                                                                                            |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/AGENTS.md`            | View rendering, stores, contexts, the base-ui pitfall, reading cron expressions, canvas surfaces                                                                                                                  |
| `src-tauri/AGENTS.md`      | Database schema and migrations, `MAESTRO_DATA_DIR`, Rust logging, the `wdio` feature, `.maestro/` project storage                                                                                                 |
| `maestro-server/AGENTS.md` | The resident daemon, project locks, tasks and the task pipeline, automations and their worktrees, webhooks, the Maestro MCP server, Collections (skills and MCP servers), the bundled and custom agent registries |
| `website/AGENTS.md`        | The home page video                                                                                                                                                                                               |

Two rules from those files apply everywhere: log through the `log` crate (never `eprintln!`, and
raw ACP frames only at `trace`), and never ship a binary built with `--features wdio`.

### IPC Communication

All IPC uses TanStack Query — components never call `invoke()` directly. The pattern is:

```
Component → TanStack Query hook → service function (invoke()) → Rust #[tauri::command]
```

Service functions in `src/services/` wrap `invoke()` and export TanStack Query hooks directly (useQuery/useMutation co-located with the invoke call). `src/utils/hooks/` contains non-query custom hooks (keyboard nav, path nav, etc.). Rust handlers marked `#[tauri::command]` live in the file of their owning domain module (e.g. `task/crud.rs`, `git/review.rs`, `acp/session_handlers.rs`), and `lib.rs` registers each by its full path (`crate::task::crud::create_task`) via `tauri-specta`'s `collect_commands![]`. Name the defining module there, not a re-export: the macro resolves hidden items `#[tauri::command]` generates beside the function, and a named re-export leaves them behind. Import models from their owning domain module too; there is no `crate::models` shim.

`src/types/bindings.ts` is fully generated — do not edit manually. It exports both TypeScript types (all Rust model structs/enums that derive `specta::Type`) and a `commands` const object (typed wrappers for every registered IPC command). Import types with `import type { Task } from "@/types/bindings"`.

## Key Patterns

### State Management

- Zustand with Immer middleware for state updates (see `boardStore.ts`)
- Immer allows direct mutations in reducers (proxied to immutable updates)
- Store exposes action methods (loadTasks, updateTaskStatus, addTask) and selectors (getTasks, getTasksByStatus)

### Error Handling

- Rust functions return `Result<T, String>` for IPC commands (there is no shared error type)
- DB errors mapped to strings for Tauri serialization
- Frontend shows errors to the user as `sonner` toasts (`toast.error`)

### Type Generation Workflow

When modifying Rust models:

1. Run `bun run tauri:gen` (runs `cargo test generate_typescript_bindings`)
2. TS types appear in `src/types/bindings.ts`
3. Import in React components

Note: `generate_typescript_bindings` also runs as part of `cargo test -p maestro --lib`, so any Rust
test run rewrites `src/types/bindings.ts`. `.oxfmtrc.json` lists the file under `ignorePatterns`, so
the committed copy is the generator's own output and a test run leaves it alone unless the bindings
genuinely changed — a diff there means a model changed and should be committed.

**A wire type the frontend sees is the protocol's own, not a copy.** `maestro-protocol` has an
optional `specta` feature, turned on only by `src-tauri`, and a type the app hands its frontend
derives `#[cfg_attr(feature = "specta", derive(specta::Type))]` where it is defined. Re-export it
from the app's domain module rather than writing a twin. The feature must stay off in
`maestro-server`, which is deployed to every remote host: `cargo tree -p maestro-server -e normal |
grep -c specta` is 0. Three specta habits to know. Bindings are exported in unified serde mode
(`disable_serde_phases`), so any field deserialization may omit comes out optional (`?:`): every
`Option` and every `#[serde(default)]` field, though the app always sends them. Compare with
`== null`, not `=== null`, and coalesce with `?? null` where a `T | null` is wanted. A float comes out
`number | null` because serde writes NaN as `null`; a field that is never NaN takes
`#[specta(type = specta_typescript::Number)]`. And a doc comment is copied into a TypeScript block
comment, so it must never contain a star followed by a slash. The app keeps its own struct only where the
shape differs: `Task` and `Worktree` carry `project_id` for the wire's `project_path`, `Prompt` adds
`shared`, `McpServerConfig` types the `oauth` the wire carries as opaque JSON, and `UsageTurn`
flattens the wire's nested token counts.

## Project Conventions

### File Organization

- React components in `src/components/` (PascalCase filenames)
- Rust modules snake_case filenames
- Stores in `src/store/` (camelCase + "Store" suffix)
- Generated types in `src/types/`

### Import Conventions

- Direct imports; barrel `index.ts` files removed from all domain dirs
- Path aliases: `@/*` → `src/*`, `@/hooks/*` → `src/utils/hooks/*`, `@/lib/*` → `src/utils/helpers/*` (e.g. `@/lib/utils`), `@/ui/*` → `src/components/ui/*`
- **Write the short form.** The three targeted aliases all sit under `src/`, so the long spelling
  (`@/utils/helpers/…`, `@/components/ui/…`, `@/utils/hooks/…`) resolves too — and two spellings
  for one path means every search for a module's importers needs two patterns. Omit the file
  extension as well: `@/lib/utils`, not `@/lib/utils.ts`. `no-restricted-imports` in
  `.oxlintrc.json` enforces both.

### Naming

- Rust: snake_case functions/variables, PascalCase types/enums
- TypeScript/React: camelCase functions/variables, PascalCase components/types
- Database: snake_case tables and columns

### Status Enums

- TaskStatus: Planning, Queue, InProgress, Review, Done
- Serialized PascalCase in JSON (`#[serde(rename_all = "PascalCase")]`)
- Used for Kanban column organization

## Configuration Files

- `tauri.conf.json` - Tauri config (window size, bundle, build commands)
- `vite.config.ts` - Vite config (port 5173, HMR port 5174 for remote dev)
- `tsconfig.json` - TypeScript strict mode
- `Cargo.toml` - Rust deps

## Experimental channel

`experimental.yml`, run by hand on the `experimental` branch, publishes a prerelease that installs
beside the stable app as `Maestro Experimental` (`com.maestro.experimental`). GitHub never serves a
prerelease as `releases/latest`, so stable users are not offered it; the experimental app updates from
`latest.json` on the rolling `experimental-channel` release.

- **The version is the switch.** `1.5.0-12` is experimental, `1.5.0` is not. It names the stable
  release the build is based on and the build number, not a release it leads to.
  `stamp-experimental.cjs` writes it to a commit only the tag points to; never commit it to a branch.
- **A name both apps would use on one machine goes through `maestro_protocol::channel_name!`**: the
  server binary, the remote daemon directory, the autostart entry, the keychain services.
- **`~/.maestro` skills, MCP servers and custom agents stay shared**, so an experimental build must
  not change their file formats.
- **The two apps must not open the same checkout.** Each has its own daemon and database, so the
  project lock does not span them, and loop sandboxes are named by task id, which both number from 1:
  one app would force-remove the other's.
- Channel plumbing lands on `main`, where it changes nothing for a stable build, and is merged into
  `experimental` from there.

## Important Notes

- SQLite DB location managed by Tauri app data directory, overridable with `MAESTRO_DATA_DIR` (see `src-tauri/AGENTS.md`)
- Schema version: 34 (`SCHEMA_VERSION` in `core/schema.rs`). Databases at v22 or later migrate in place and keep their data; only pre-v22 databases are dropped and recreated
- `maestro-protocol` crate shared between maestro and maestro-server; `PROTOCOL_VERSION` is 26.
  Bumping it redeploys `maestro-server` on every connection at first use, because `deploy.rs`
  compares `--app-version`, which embeds it
- Two-phase startup: settings load → project selection → main UI
- Foreign keys ensure referential integrity (CASCADE on delete)
- All IPC commands use `Arc<AppState>` for thread-safe DB access
- ACP sessions require the `maestro-server` binary. `acp/deploy.rs` downloads it, to `bin/` in the app data directory for a local connection and `~/.local/bin/` for the others; absence surfaces as "maestro-server not found" in UI
- Projects have four connection types: local, SSH (via `ssh_connections`), WSL (via `wsl_connections`), Docker (via `docker_connections`)
- Handlers needing both a `Project` and `GitConnection` use `get_project_with_git_conn()` from `core/connection.rs`
- `AcpState` manages: active sessions, discovery cache, connection servers, agent cache, session pool, deploy locks, restorable sessions

# Pull request hygiene

When an agent opens or updates a pull request, it must:

- Use a clear, correctly capitalized, imperative PR title (for example, `Fix crash in project panel`).
- Avoid conventional commit prefixes in PR titles (`fix:`, `feat:`, `docs:`, etc.).
- Avoid trailing punctuation in PR titles.
- Optionally prefix the title with a crate name when one crate is the clear scope (for example, `git_ui: Add history view`).
- Include a `Release Notes:` section as the final section in the PR body.
- Use one bullet under `Release Notes:`:
  - `- Added ...`, `- Fixed ...`, or `- Improved ...` for user-facing changes, or
  - `- N/A` for docs-only and other non-user-facing changes.
- Format release notes exactly with a blank line after the heading, for example:

```
Release Notes:

- N/A
```

## MCP Tools: codegraph

**This project has a pre-indexed knowledge graph. Call `codegraph_explore`
BEFORE Grep/Glob/Read when exploring the codebase.** It returns the verbatim
source of the relevant symbols plus the call paths between them in one capped
call, which is cheaper and more structurally aware than a search/Read loop.

The index covers the whole workspace from the repo root — frontend (`src/`) and
all three Rust crates (`src-tauri`, `maestro-server`, `maestro-protocol`) are in
one graph, so no `projectPath` argument is needed.

### The only exposed tool

`codegraph_explore` is the entire MCP surface — there is no separate search,
callers, or impact tool registered. Do not invent tool names; anything else
must be done with Grep/Glob/Read.

| Param         | Use                                                                                                                                          |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `query`       | Required. Symbol/file names (`"AcpState session_handlers deploy"`) or a natural-language question. For a flow, name the symbols spanning it. |
| `maxFiles`    | Optional, default 12. Raise when surveying a broad area.                                                                                     |
| `projectPath` | Optional. Only for querying a codebase outside this repo.                                                                                    |

### Rules

- **Treat returned source as already Read.** Do not re-open those files — that
  discards the whole point of the call.
- Reach for it when asking how something works, where something lives, what a
  change will affect, or what you are about to edit.
- Fall back to Grep/Glob/Read when the graph misses — non-code assets, config,
  markdown, generated files, and anything the parser did not resolve.
- Rust extraction is the weaker half of this graph (its cross-file resolution
  trails TS/TSX). Verify with Grep before relying on a negative result — "no
  callers found" in Rust is not proof there are none.

### Freshness

A file watcher syncs the graph automatically; there is no update hook and
nothing to run by hand. Two caveats:

- If a response carries a **staleness banner** naming files with pending edits,
  read those files directly rather than trusting the shown source.
- On Windows, NTFS access-time updates can make plain reads look like edits, so
  those banners may appear spuriously (upstream issue #1451). The following
  sync is a harmless no-op.

Run `codegraph sync` only if auto-sync reports itself disabled; `codegraph
status` shows index state.
