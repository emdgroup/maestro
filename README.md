<p align="center">
  <img src="public/maestro-logo.png" alt="Maestro" width="180" />
</p>

<h3 align="center">Conduct your coding agents. All of them, in concert.</h3>

<p align="center">
  <a href="https://github.com/emdgroup/maestro/releases/latest"><img src="https://img.shields.io/github/v/release/emdgroup/maestro?label=latest" alt="Latest release" /></a>
  <a href="#install"><img src="https://img.shields.io/badge/platform-macOS%20%7C%20Linux%20%7C%20Windows-lightgrey" alt="Platform" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License" /></a>
</p>

---

<p align="center"><img src="docs/assets/workflow.webp" alt="A tour of Maestro: Home, an agent planning tasks and creating a bot on request, two tasks running on the board, a loop with its checks, the diff review, a canvas dashboard and a bot with a question and suggestions" width="960" /></p>

---

Maestro is a desktop app for running coding agents against your repositories, many at a time. Put work on a Kanban board, and each task moves through refinement, planning, implementation and review, with a different agent for each stage if you like. Give an agent a list of checks, and it loops until they pass. Hand recurring work to bots, which remember what they learn, work on a schedule, and come back with questions and suggestions.

Every task gets its own git worktree, so agents never touch each other's files. You watch each session live, comment on the diff, and decide how the work lands: merge it, push it, or open a pull request.

Or just ask. Every agent can [run Maestro for you](#ask-your-agent): fill the board, set up a loop, schedule an automation, create a bot.

Maestro brings no agent of its own. It drives the one you already use (Claude Code, Codex, Gemini CLI, GitHub Copilot, Cursor, OpenCode, goose, Cline and many others that support the [Agent Client Protocol](https://agentclientprotocol.com/)) on your laptop, on a server over SSH, in WSL, or in a container.

---

## Install

| Platform                            | Download                                                                                                                                        |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| macOS — Apple Silicon (M1/M2/M3/M4) | [Maestro_macos_aarch64.dmg](https://github.com/emdgroup/maestro/releases/latest/download/Maestro_macos_aarch64.dmg)                             |
| Linux — x86_64                      | [Maestro_linux_x86_64.AppImage](https://github.com/emdgroup/maestro/releases/latest/download/Maestro_linux_x86_64.AppImage) ✓ recommended       |
| Linux — x86_64 (no auto-update)     | [Maestro_linux_x86_64.deb](https://github.com/emdgroup/maestro/releases/latest/download/Maestro_linux_x86_64.deb)                               |
| Linux — arm64                       | [Maestro_linux_aarch64.AppImage](https://github.com/emdgroup/maestro/releases/latest/download/Maestro_linux_aarch64.AppImage) ✓ recommended     |
| Windows — x86_64                    | [Maestro_windows_x86_64-setup.exe](https://github.com/emdgroup/maestro/releases/latest/download/Maestro_windows_x86_64-setup.exe) ✓ recommended |
| Windows — x86_64 (no auto-update)   | [Maestro_windows_x86_64.msi](https://github.com/emdgroup/maestro/releases/latest/download/Maestro_windows_x86_64.msi)                           |

The `.dmg`, `.AppImage` and `-setup.exe` builds update themselves in-app. The `.deb` and `.msi` do not: Maestro tells you when a new version exists and you download it.

**No Maestro account is required.** There is no Maestro service to register for or sign in to.

---

## Features

| Feature             | What it gives you                                                                              |
| ------------------- | ---------------------------------------------------------------------------------------------- |
| Kanban pipeline     | Tasks move through refine, plan, code and review, with a different agent for each stage        |
| Loops               | Agents iterate in fresh sessions until your tests and checks pass                              |
| Bots                | Named agents with a purpose and a memory, that do their jobs and suggest what to do next       |
| Automations         | Agents run on a schedule, from a webhook or on demand, even with no window open                |
| Agent-run setup     | Ask any agent to create tasks, loops, automations and bots, and it does it in Maestro          |
| Parallel worktrees  | Every task works on its own branch, so several agents run at once without conflicts            |
| Live sessions       | Every tool call, permission prompt and question as it happens, with files, diff and terminals  |
| Diff review         | Comment on lines, send the work back, then merge, push or open a pull request                  |
| Canvas              | Agents answer with dashboards, charts and UI mockups you can click and annotate, not just text |
| Collections         | Bots, automations, prompts, skills and MCP servers, managed in one place for every agent       |
| Home                | Every machine and project on one board, with what is working and what needs you                |
| Usage               | What your agents cost and the tokens they used, by project, model and day                      |
| Any ACP agent       | Claude Code, Codex, Gemini CLI, Copilot, Cursor, OpenCode and more, or your own                |
| Remote connections  | Run agents locally, over SSH, in WSL or in a container                                         |
| Integrations        | Import issues from GitHub, GitLab, Jira, Linear and others; open pull requests on your forge   |
| Persistent sessions | Agents and queued tasks keep going when you close the window, and are there when you return    |

The full guide, from setting up an agent to how a task moves across the board, is on the [Maestro website](https://emdgroup.github.io/maestro). Release notes are in the [changelog](https://emdgroup.github.io/maestro/changelog).

### Ask your agent

Every session comes with tools for Maestro itself, so you can ask for what you would otherwise click together:

| Say this to any agent                                            | What happens                                                               |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------- |
| "Split this plan into tasks"                                     | The cards appear on your board, in Planning                                |
| "Make this a loop that runs until `bun test` passes"             | A loop with its checks and limits, ready for you to start                  |
| "Every Monday at 9, list the dependencies that are safe to bump" | A scheduled automation                                                     |
| "Create a bot that watches CI on main and tells me what broke"   | A bot with its purpose, jobs and skills, created once you have approved it |
| "Which tasks are waiting on me?"                                 | An answer read from the board                                              |
| "Show me the test coverage as a dashboard"                       | A canvas beside the conversation, with controls that work                  |

Running an automation and creating, changing or deleting a bot always ask you first. [What an agent can and cannot do](https://emdgroup.github.io/maestro/guide/ask-your-agent) is in the guide.

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, branch conventions and PR guidelines, and [`AGENTS.md`](AGENTS.md) for the architecture walkthrough. README and website screenshots are captured from a real build; see the [presentation asset guide](docs/presentation-assets.md).

### Tech stack

| Layer    | Technology                                                |
| -------- | --------------------------------------------------------- |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, shadcn/ui     |
| State    | Zustand + Immer, TanStack Query                           |
| Terminal | xterm.js                                                  |
| Desktop  | Tauri 2 (Rust)                                            |
| Database | SQLite (rusqlite)                                         |
| SSH      | russh                                                     |
| Protocol | ACP (Agent Client Protocol) via resident `maestro-server` |
| Type gen | specta + tauri-specta                                     |

### Development commands

```bash
bun run tauri:dev            # Full dev mode (Tauri + Vite), data in .maestro/dev-data
bun run dev                  # Vite dev server only (localhost:5173)
bun run build                # TypeScript check + production build
bun run test                 # Vitest unit tests (bun run test <pattern> for one file)
bun run test:e2e             # Build the real binary and drive it with WebdriverIO (needs a display)
bun run lint                 # oxlint
bun run format               # oxfmt check; format:fix to apply
bun run format:rust          # rustfmt check; format:rust:fix to apply
bun run tauri:gen            # Regenerate TypeScript bindings from Rust models
bun run tauri build          # Production bundle

cd src-tauri && cargo test   # Rust tests
```

Use `bun run <script>`, not `bun <script>`: `bun test` and `bun build` are Bun's own commands, not this project's.

### Architecture

Three Rust crates in a Cargo workspace:

- **`src-tauri`** — Tauri backend: IPC command handlers, SQLite, SSH, PTY management, ACP session coordination. Organised by domain, not by layer.
- **`maestro-server`** — Resident agent runtime, deployed to each connection at runtime. It also runs automations.
- **`maestro-protocol`** — Shared message types between the two.

---

## Special thanks

Maestro talks to every agent it supports over the [Agent Client Protocol (ACP)](https://agentclientprotocol.com/), an open standard from [Zed Industries](https://zed.dev/) ([agentclientprotocol](https://github.com/zed-industries/agent-client-protocol)).

This one protocol is the sole reason that Maestro can exist !

Thanks to the ACP maintainers and to the agent authors who ship ACP support.

---

## License

Apache-2.0
