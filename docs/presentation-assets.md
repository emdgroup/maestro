# README presentation assets

This guide describes the product captures used by the README. There are no mock screenshots here: every published image is captured from a working Maestro build.

## Asset layout

```text
docs/assets/
├── workflow.webp   # animated product demo
├── board.webp
├── agent-tools.webp
├── automation-editor.webp
├── session.webp
├── review.webp
├── side-panel-files.webp
├── side-panel-canvas.webp
├── rendering.webp
├── workspaces.webp
├── connections.webp
├── integrations.webp
├── settings-agents.webp
├── issue-import.webp
├── bot-editor.webp
├── bot-mention.webp
├── bot-home.webp
├── bot-memory.webp
└── bots-dashboard.webp
```

Assets live under `docs/` rather than `public/`, because `public/` is Vite's
`publicDir` — anything placed there is copied into the app bundle and ships
inside every installer.

`issue-import.webp` needs a configured GitHub or Jira integration, and the
project's issue tracking pointed at a public repository. Mask account names and
host names in the DOM before capturing anything that shows them.

## Capture fixture

Use a disposable public repository with small, realistic tasks. Seed it with enough activity to demonstrate the product without exposing internal source code, credentials, usernames, hostnames, issue URLs, or model account details.

Most of the current set (September 2026, v0.25.1) was captured from `acme-notes`, a throwaway TypeScript CLI at
`C:\Users\Public\maestro-demo` — a path with no user name in it, since the
project name and branch names are visible in most views. Real agents ran real
tasks against it, so every diff and activity line in the images is genuine.
`workflow.webp`, `board.webp`, `agent-tools.webp` and `automation-editor.webp` were taken again in December 2026 (v1.3.0),
from a fresh `acme-notes` next to two small projects, `acme-api` and `acme-site`, under `C:\Users\Public\acme`.

Keep the same fixture, window size, theme, and zoom level across all captures:

- Capture the app window at 1600 x 1000 or a similar 16:10 ratio.
- Use the default app zoom and a single theme throughout the set.
- Keep text large enough to read when the README renders the image at 960 px wide.
- Prefer WebP for static images; crop to the app window without decorative device frames.
- Show realistic content, but keep task titles and diffs short enough to scan.
- Hide notifications, system panels, mouse tooltips, and unrelated applications.
- Keep the update banner out of frame. The one Settings capture is the exception to the old rule of
  keeping Settings out: it shows the pipeline roles and is worth refreshing when that page changes.
- Collapse the session list (the icon at the top left of the Agents view) for side-panel captures,
  and keep the session list short in any capture that shows it: every finished task leaves a session
  behind, and a wall of them reads as noise.

## How the current set was captured

The webview is Chromium, so it can be driven and captured over the DevTools
protocol without a screen recorder, and without the mouse pointer or window
chrome landing in the frame. Launch the app with a debugging port:

```bash
# Windows (WebView2). A dev build shares the installed app's WebView2 profile, and a second
# app attaching to an already-running browser process silently drops the flag, so give it a
# folder of its own.
WEBVIEW2_USER_DATA_FOLDER="$TEMP/maestro-capture" \
WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=9222" bun run tauri:dev
```

Then drive `Runtime.evaluate`, `Input.dispatchMouseEvent` and
`Page.captureScreenshot` against the page target at
`http://127.0.0.1:9222/json/list`. `Emulation.setDeviceMetricsOverride` fixes
the capture size independently of the real window.

For the demo animation, record `Page.startScreencast` frames as PNG with their timestamps. Three
things decide whether it looks clean:

- **Record at 1920 x 1200, as real pixels.** The screencast ignores the device scale factor, so set
  the viewport to 1920 x 1200 at scale 1 and the webview zoom to 1.5
  (`invoke("plugin:webview|set_webview_zoom", { value: 1.5 })`). The layout stays that of a
  1280 x 800 window.
- **Stop the drifting background bubbles** by adding the `window-hidden` class to `<html>`, with a
  style that keeps the other animations running (`animation-play-state: running !important`). The app
  sets that class itself when its window is covered, and every animation then stops, so without the
  style a dialog can stay invisible in the capture. Movement behind translucent panels changes every
  pixel of every frame, which compression turns into smears.
- **Encode at quality 90 or more.** Below that, WebP leaves traces of the previous frame around text.

Write the kept frames and their durations to a concat list, shorten the waits there, and encode with
a build of `ffmpeg` that has `libwebp_anim`:

```bash
ffmpeg -f concat -safe 0 -i list.txt -fps_mode vfr -c:v libwebp_anim -q:v 92 \
  -compression_level 4 -pix_fmt yuv420p -loop 0 workflow.webp
```

Two things to know before repeating this. Input events are dispatched at
viewport coordinates, so scroll the target into view and recompute its
rectangle immediately before clicking — a stale rectangle silently clicks
whatever moved into that spot. And a task only runs if it resolves an agent:
either set the project default agent and restart, or set `agent_id` on the
task itself. Give the fixture a local git identity (`git config user.name` and `user.email`)
before approving anything: without one the commit fails and the approve dialog shows nothing.
Seeding is quickest through IPC, `window.__TAURI_INTERNALS__.invoke("create_task", …)` from
`Runtime.evaluate`. Static images were encoded with `sharp`.

## Demo sequence

`workflow.webp` is a tour of under a minute, one short scene per thing a user can do. Each scene has a caption in a band above the picture, with a dot per scene, so no caption covers the interface:

| Caption                                           | Scene                                                                                      |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Every project, and what needs you, on one page    | Home, with one project waiting on an answer                                                |
| Ask an agent, and it runs Maestro for you         | A prompt that asks for tasks on the board and for a bot                                    |
| It fills the board and drafts a bot. You approve  | The question before the bot is created, then the agent's summary                           |
| Each task gets its own agent and its own worktree | The board, with the tasks from that prompt running                                         |
| Loops try again until your checks pass            | A loop's stages, and the manual check being ticked                                         |
| Read the diff, then decide how it lands           | The review modal, scrolled, then Approve and the merge. A person approves, never the agent |
| Agents answer with live dashboards                | A canvas, maximized, with one of its buttons clicked                                       |
| Bots watch your project, ask and suggest          | A bot's question answered, and its suggestions                                             |

Record each scene on its own and join them, so one can be taken again without the others. Leave the waits for the agent out of the recording. Keep the final animation under 6 MB, target 8-15 frames per second, and make the first frame useful as a static preview. If it comes out larger, publish a shorter recording rather than reducing the resolution or the quality.

## Screenshot shot list

| File                     | Required scene                                                                                     | What the image should prove                                                               |
| ------------------------ | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `board.webp`             | A board with tasks in several columns and at least two active tasks                                | Multiple tasks can progress independently and the overall workload remains understandable |
| `agent-tools.webp`       | A session where the agent asks to create a bot, with the tasks it queued running in the list       | An agent can run Maestro, and what matters waits for approval                             |
| `automation-editor.webp` | The whole automation editor with a schedule, cropped to the dialog                                 | What an automation is made of                                                             |
| `session.webp`           | An active task with structured activity, tool calls, and changed files visible                     | Agent work is observable while it runs                                                    |
| `review.webp`            | A concise source diff in the review modal with the Approve action visible                          | Users inspect an agent's change before deciding how it lands                              |
| `side-panel-files.webp`  | A session with the Files tab open on a source file in the editor                                   | The side panel is a workspace, not just a log                                             |
| `side-panel-canvas.webp` | A session whose Canvas tab shows a dashboard the agent rendered                                    | Agents can answer with live UI                                                            |
| `rendering.webp`         | One reply with a Mermaid diagram, an SVG, an image, KaTeX and a SMILES fence, cropped to the reply | The stream renders rich output inline                                                     |
| `workspaces.webp`        | The Workspaces view with a handful of worktrees and the prune action visible                       | Worktrees are first-class and cleaned up from the app                                     |
| `connections.webp`       | Home with project tiles on This computer and two connections not connected yet                     | Agents can run somewhere other than the laptop                                            |
| `integrations.webp`      | Home's Integrations panel with a provider's account card pinned open                               | Which trackers and forges Maestro talks to                                                |
| `settings-agents.webp`   | Settings → Agents with the four pipeline roles                                                     | Each stage of a task can run on its own agent                                             |
| `issue-import.webp`      | A populated GitHub Issues or Jira import view with one issue selected                              | Existing tracker work can become a Maestro task                                           |
| `bot-editor.webp`        | The whole New bot dialog with a template picked                                                    | What a bot is made of                                                                     |
| `bot-mention.webp`       | A task session with a bot mentioned and its answer card                                            | A bot can be brought into any session                                                     |
| `bot-home.webp`          | A bot's Home with an open question and suggestions from a patrol                                   | A bot leaves questions and suggestions that can wait                                      |
| `bot-memory.webp`        | A bot's Memory tab with a few lines                                                                | What a bot remembers is visible and editable                                              |
| `bots-dashboard.webp`    | The Bots dashboard with Suggestions selected                                                       | Every bot on a connection is in one place                                                 |

Avoid capturing empty states, setup dialogs, loading indicators, error banners, or controls hidden by open menus unless one is the subject of the image.

## Publication checklist

Before enabling any README image:

1. Open the exported file and verify that text is legible at 960 px width.
2. Check every visible path, branch, remote, issue, terminal line, and diff for sensitive data.
3. Confirm the capture matches the current released interface and the adjacent README claim.
4. Optimize the file without scaling it below the documented capture size.
5. Add the asset under `docs/assets/` and point the README or the website page in `website/` at it.
6. Preview it (`bun run dev` in `website/` for the site) and verify the image has useful alt text and no broken link.

Refresh a capture when the surrounding interface changes materially. A smaller honest set is preferable to stale screenshots.
