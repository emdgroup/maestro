import type { BotColor } from "@/components/common/BotAvatar";
import ciFailureTriage from "./ci-failure-triage.md?raw";
import dependencyUpgrade from "./dependency-upgrade.md?raw";
import prReviewChecklist from "./pr-review-checklist.md?raw";
import releaseNotesStyle from "./release-notes-style.md?raw";
import statusBrief from "./status-brief.md?raw";

/** One automation a template's bot comes with. */
export interface TemplateAutomation {
  name: string;
  prompt: string;
  cron: string;
  /** Phase 5b's check: the run starts only when it exits 0 with new output. */
  check?: string;
  /** When it runs, as the New bot dialog says it. */
  when: string;
}

/** A starting point for a new bot: everything is filled in and can be changed before Create. */
export interface BotTemplate {
  key: string;
  name: string;
  /** One line on the template's card. */
  summary: string;
  color: BotColor;
  /** Who it is and what it does: the start of its SOUL.md. */
  purpose: string;
  automations: TemplateAutomation[];
  /** Written to the bot's `skills/<name>/SKILL.md`, and listed in its preamble. */
  skills: Array<{ name: string; contents: string }>;
  /** What its patrol looks at, the Focus of the Patrol dialog. */
  patrolFocus: string;
  /** Whether New bot starts with the patrol switched on. */
  patrolOn?: boolean;
}

// ponytail: built in, and only these. Saving a bot as a template waits for demand (phase 6).
export const BOT_TEMPLATES: BotTemplate[] = [
  {
    key: "scout",
    name: "Scout",
    summary: "Patrols the project and suggests what to do next.",
    color: "blue",
    purpose:
      "Keeps an eye on the whole project: pull requests, CI, issues and tasks. Suggests what I could do next and changes nothing itself.",
    automations: [],
    skills: [],
    patrolFocus: "what is blocked, failing, stale or waiting on me, and what to pick up next.",
    patrolOn: true,
  },
  {
    key: "ci-watcher",
    name: "CI watcher",
    summary: "Digest of main each morning, flaky or real on every failure.",
    color: "violet",
    purpose:
      "Watches CI on main. Each morning, tells me what broke and whether it is flaky or real. Hands fixes to tasks and never merges anything.",
    automations: [
      {
        name: "Morning CI digest",
        when: "weekdays at 09:00",
        cron: "0 9 * * 1-5",
        prompt:
          "Summarize CI on main since the last working day: what failed, flaky or real, and what is still red. Follow the ci-failure-triage skill for each failure. Queue a task for each real failure with a clear fix. End with one line per failure.",
      },
      {
        name: "Failure watch",
        when: "every 10 min, when main has a new failed run",
        cron: "*/10 * * * *",
        check:
          "gh run list --branch main --status failure --limit 5 --json databaseId,displayTitle,url",
        prompt:
          "Main has a failed CI run you have not seen. Triage the newest failures in the check output with the ci-failure-triage skill. Skip any you already reported. Queue a task for a real failure with a clear fix, and remember a flaky one's signature.",
      },
    ],
    skills: [{ name: "ci-failure-triage", contents: ciFailureTriage }],
    patrolFocus: "CI on main: what is red, flaky or newly failing, and fixes nobody has picked up.",
  },
  {
    key: "release-notes",
    name: "Release notes",
    summary: "Drafts notes from merged PRs in your style.",
    color: "amber",
    purpose:
      "Drafts release notes from the pull requests merged since the last release, in the style this project already uses. Never tags or publishes a release.",
    automations: [
      {
        name: "Weekly release notes draft",
        when: "Fridays at 16:00",
        cron: "0 16 * * 5",
        prompt:
          "Draft the release notes for everything merged since the last release, with the release-notes-style skill. Reply with the draft only, ready to paste.",
      },
    ],
    skills: [{ name: "release-notes-style", contents: releaseNotesStyle }],
    patrolFocus: "merged pull requests not yet in a release, and anything blocking the next one.",
  },
  {
    key: "pr-reviewer",
    name: "PR reviewer",
    summary: "Reviews a pull request with a checklist.",
    color: "pink",
    purpose:
      "Reviews the pull requests waiting on my review before I do, against a checklist, and tells me what blocks and what is a nit. Never approves, comments on the forge or merges unless I ask.",
    automations: [
      {
        name: "Review watch",
        when: "every 15 min, when a review is newly requested of you",
        cron: "*/15 * * * *",
        check: 'gh pr list --search "review-requested:@me" --json number,title,url,headRefOid',
        prompt:
          "These pull requests wait on the user's review. Review each one that is new or has new commits since you last reviewed it, with the pr-review-checklist skill. Report the findings per pull request, blocking first.",
      },
    ],
    skills: [{ name: "pr-review-checklist", contents: prReviewChecklist }],
    patrolFocus: "pull requests waiting on my review, and ones gone stale or blocked.",
  },
  {
    key: "dependency-upkeep",
    name: "Dependency upkeep",
    summary: "Weekly bumps, a task per safe one.",
    color: "green",
    purpose:
      "Keeps dependencies current. Each week, finds what is outdated, queues a task per safe bump, and asks me about the risky ones. Never edits manifests itself.",
    automations: [
      {
        name: "Weekly dependency upkeep",
        when: "Mondays at 09:00",
        cron: "0 9 * * 1",
        prompt:
          "Check the project's dependencies with the dependency-upgrade skill. Queue a task per safe bump, ask about each risky one, and end with the table.",
      },
    ],
    skills: [{ name: "dependency-upgrade", contents: dependencyUpgrade }],
    patrolFocus: "outdated or vulnerable dependencies, and bump pull requests left open.",
  },
  {
    key: "standup-brief",
    name: "Standup brief",
    summary: "What moved yesterday, what waits on you.",
    color: "coral",
    purpose:
      "Writes my morning brief: what moved since yesterday, what is red, and what waits on me. Short enough to read in a minute.",
    automations: [
      {
        name: "Standup brief",
        when: "weekdays at 08:45",
        cron: "45 8 * * 1-5",
        prompt: "Write this morning's brief with the status-brief skill.",
      },
    ],
    skills: [{ name: "status-brief", contents: statusBrief }],
    patrolFocus: "what moved since yesterday, what is red, and what waits on me.",
  },
];
