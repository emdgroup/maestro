# Settings

Settings open as a dialog over any tab, from the cog in the header or with **Ctrl+,**. **Search settings…** finds a control by name. Everything saves as you change it.

The top strip shows the version, which links to its release notes, **Check for updates**, and **Install** when an update is ready (installing stops running agent sessions). Its menu turns **Auto-update** on or off. A `.deb` or `.msi` install offers **Download** instead, and cannot update itself.

Pages come in three groups. **Project** pages appear only with a project open. On [Home](./home), the cog opens the **Application** pages, and **Settings** in a connection's **⋯** menu opens that connection's pages too.

<img src="../../docs/assets/settings-agents.webp" alt="The Agents settings page: installed agents with the default marked, and one profile slot per pipeline role" width="960" />

## Project

### Agents

**Agents & sign-in** lists the agents installed on the project's connection. Click one to make it the project's default, which runs new sessions and any task stage with no profile of its own. **Logout** signs you out of an agent.

**Task workflow stages** sets up the agent for each stage, on two tabs. **Pipeline** holds a [task](./tasks)'s stages, **Refine**, **Plan**, **Implement** and **Review**. **Loops** holds a loop's, **Prepare**, then **Build** and **Judge** for each iteration. Click a stage to see its profiles. **Add profile** creates one, with its own agent, model, permission mode, effort and instructions. A project opened for the first time starts with one profile per stage on the default agent. Without a profile, Refine, Plan and Review are skipped, Implement, Prepare and Build run on the default agent, and Judge runs on Build's agent. Profiles are saved in `.maestro/profiles.json`.

**Waiting on you**, on the Loops tab, sets how many [loops](./loops) may wait on you at once before **Auto-run** starts no more of them. 0 means no limit.

### Git

- **Default workspace**: where new tasks and new sessions start out.
- **Default base branch**: **Auto** uses the branch the repository is on.
- **Git remote**: the remote Maestro pushes to and lists branches from, with the code host's status and **Connect** when an [integration](./home#integrations) is missing.
- **When a task is approved**: the default choice in the Approve dialog, one of **Merge locally**, **Open a pull request** or **Push only**.

<img src="../../docs/assets/settings-git.webp" alt="The Git settings page with the default workspace, base branch, git remote and approve action" width="960" />

### Issue tracking

Pick the connected provider to import issues from, with its project fields, such as the repository for GitHub or the team for Linear. When the git remote points at a provider you have not connected, Maestro offers to connect it. **Remove** clears the setup.

### Preferences

**Project color** tints the whole app while the project is open, so you can tell projects apart. **Opens on** sets the tab it starts on: Tasks, Agents, Collections or Workspaces.

<img src="../../docs/assets/settings-project-preferences.webp" alt="The project Preferences page with the project color and the tab it opens on" width="960" />

## Connection

These pages apply to the machine the project lives on, and to every project on it.

### Running agents

How many agents **Auto-run** starts at once on this machine: estimated **From free memory**, or **A fixed number** from 0 to 64.

<img src="../../docs/assets/settings-running-agents.webp" alt="The Running agents page choosing between free memory and a fixed number" width="960" />

### Background server

The server that runs agent sessions and automations, and keeps running after Maestro closes. **Start automatically** starts it at login (on a Linux host, at boot through systemd or cron), so schedules keep firing after a restart without opening Maestro. The page counts live sessions and automation runs. **Stop server** ends them all and takes you back to [Home](./home) at once, where the connection reads **Server stopped** when the stop is done. Home's connection menu can also start, stop and restart the server.

<img src="../../docs/assets/settings-background-server.webp" alt="The Background server page with Start automatically, its uptime and Stop server" width="960" />

### Webhooks

Where [webhook automations](./collections#webhooks) listen: the address and port (default `127.0.0.1:7433`), and the **Public URL** of a tunnel or reverse proxy that webhook URLs are built from. Maestro warns before you bind to an address other machines can reach.

<img src="../../docs/assets/settings-webhooks.webp" alt="The Webhooks page with the public URL, listen address and port" width="960" />

## Application

### Appearance

- **System title bar** (not on macOS).
- **Reduce motion**: turns off the background animation and the transitions between views. It is on by default when the system asks for less motion or the machine has no graphics acceleration.
- **Terminal follows app theme**.
- **Theme**: Light, Dark or System.
- **Global Default Color**: the accent colour, or **Auto** to follow the system's. **New Projects** either get a colour of their own or use this one.
- **UI Scale**: Default, Comfortable or Large (100%, 115% or 130%).
- **Enter Key Behavior**: whether **Enter** sends a message or adds a new line.

<img src="../../docs/assets/settings-appearance.webp" alt="The application Appearance page" width="960" />

### Notifications

Desktop notifications when an agent finishes, needs you, or fails. They are only sent while Maestro is in the background.

<img src="../../docs/assets/settings-notifications.webp" alt="The Notifications page with Agent finished, Agent needs you and Agent failed" width="960" />

### Diagnostics

The log level, from **error** to **trace**, and where the log is written: open the folder, change it, or reset it. A new folder takes effect at the next launch. Leave the level at **info** unless you are chasing a problem: **trace** records prompts and agent output.

<img src="../../docs/assets/settings-diagnostics.webp" alt="The Diagnostics page with the log level and log location" width="960" />
