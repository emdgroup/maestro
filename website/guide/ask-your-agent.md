# Ask your agent

Every agent you run in Maestro gets tools for Maestro itself. So most of what you set up by clicking you can also just ask for, in the words you would use with a colleague, in any [session](./agents).

There is nothing to install or switch on. The tools come from Maestro's own **maestro** MCP server, which every session starts with.

## What you can ask for

| Ask, for example                                                        | What you get                                                                                |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| "Split this plan into tasks"                                            | Cards in Planning on your [board](./tasks), with descriptions, labels and priorities        |
| "Which tasks are waiting on me, and what is each one about?"            | A summary read from the board and each task's thread                                        |
| "Queue the two bug fixes and leave the rest"                            | The cards move, exactly as if you had dragged them                                          |
| "Make this a loop that runs until `bun test` passes"                    | A [loop](./loops) with its checks, limits and hidden files, waiting in Planning for you     |
| "Every Monday at 9, list the dependencies that are safe to bump"        | A scheduled [automation](./collections#automations)                                         |
| "Run the changelog automation now" or "What did last night's run find?" | A run you approve first, or the result of an earlier one                                    |
| "Create a bot that watches CI on main and tells me what broke"          | A [bot](./bots) with a purpose, jobs and skills, which you see in full before it is created |
| "Save this as my review prompt" or "Use my review prompt on this diff"  | A saved [prompt](./collections#prompts), or the work done with one you already have         |
| "Show me the test coverage as a dashboard"                              | A [canvas](./agents#canvas) in the side panel, with controls you can click                  |

You can combine them. "Read `docs/roadmap.md`, put the next milestone on the board, and create a bot that tells me every Friday how far we are" is one message.

An agent working on a task can also read that task and its thread, and add notes to it. What it learned stays with the task after the session is gone.

## What asks you first

Maestro shows you the details and waits for your answer before an agent:

- runs an automation;
- creates, changes or deletes a bot. The question lists every prompt, command and skill, because approving the bot approves them all.

The rest happens at once and shows up in the app straight away: a new task waits in Planning, and a new automation is live as soon as it is created. On top of that, the agent's own permission mode decides whether it asks you before using a tool.

## What an agent cannot do

- It works in the project of its session, and cannot see another project's board, bots or automations. Shared prompts and your automation templates are the exception, since every project has them.
- It can move a task, but not cancel, archive or delete it.
- Bots cannot create, change or delete bots. Only you decide what a bot is.
- Maestro gives it no tools for your settings, connections, integrations, skills or MCP servers.

Tasks, loops and the project's prompts work with every Maestro window closed. The other tools need a window open.

## Questions that can wait

An agent working while you are away can leave a question instead of stopping. It waits under **Needs you** on [Home](./home), and your answer goes back to the session that asked. If that session has closed, a new one starts with the question and your answer.

## Adding an agent Maestro does not list

Type `/maestro-custom-agents` in a session and describe the agent you want, such as a local model behind Ollama. The agent writes the configuration for you. See [Custom agents](./custom-agents).
