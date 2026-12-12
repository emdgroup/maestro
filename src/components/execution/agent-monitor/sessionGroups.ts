import type { MonitorSession } from "@/store/fileSessionStore";
import type { SessionActivityStatus } from "@/store/sessionActivityStore";

/** Lower sorts first: a session waiting on the user, then one at work, then the rest. */
export function activityRank(status: SessionActivityStatus | undefined): number {
  if (status === "awaiting_input") return 0;
  if (status === "idle" || status === undefined) return 2;
  return 1;
}

export interface AutomationOrigin {
  id: string;
  name: string;
}

export interface BotOrigin {
  id: string;
  name: string;
  color: string;
}

export interface SessionGroup {
  /** `automation:<id>`, `bot:<id>`, or the session id for a group of one. */
  key: string;
  sessions: MonitorSession[];
  /** The bot every session in the group runs as. A bot's group shows its header even for one. */
  bot?: BotOrigin;
}

export type SectionKey = "tasks" | "bots" | "automations" | "yours";

export interface SessionSection {
  key: SectionKey;
  label: string;
  groups: SessionGroup[];
}

/** Yours comes first and has no header: the sessions the user started sit at the list's root. */
const SECTIONS: { key: SectionKey; label: string }[] = [
  { key: "yours", label: "Yours" },
  { key: "tasks", label: "Tasks" },
  { key: "bots", label: "Bots" },
  { key: "automations", label: "Automations" },
];

/**
 * Sort the sessions into Yours, Tasks, Bots and Automations, an automation's live runs gathered
 * under it and a bot's sessions under the bot. A bot's automation runs are the bot's, so they
 * leave Automations. A task's sessions are not gathered: starting a stage closes the one before it
 * (`finish_spawn`), so a task never has two. Inside a group, and between groups, a session waiting
 * on the user comes first, then one at work, then the newest. Empty sections are left out.
 */
export function groupSessions(
  sessions: MonitorSession[],
  automationOf: (session: MonitorSession) => AutomationOrigin | undefined,
  rankOf: (session: MonitorSession) => number,
  botOf: (session: MonitorSession) => BotOrigin | undefined = () => undefined,
): SessionSection[] {
  const started = (s: MonitorSession) => Date.parse(s.started_at) || 0;
  const bySession = (a: MonitorSession, b: MonitorSession) =>
    rankOf(a) - rankOf(b) || started(b) - started(a);
  const groups = new Map<
    string,
    { section: SectionKey; sessions: MonitorSession[]; bot?: BotOrigin }
  >();
  for (const session of sessions) {
    const bot = session.task_id == null ? botOf(session) : undefined;
    const automation = session.task_id == null && !bot ? automationOf(session) : undefined;
    const [section, key]: [SectionKey, string] =
      session.task_id != null
        ? ["tasks", session.session_id]
        : bot
          ? ["bots", `bot:${bot.id}`]
          : automation
            ? ["automations", `automation:${automation.id}`]
            : ["yours", session.session_id];
    const group = groups.get(key) ?? { section, sessions: [], bot };
    group.sessions.push(session);
    groups.set(key, group);
  }
  return SECTIONS.flatMap(({ key, label }) => {
    const sectionGroups = [...groups]
      .filter(([, g]) => g.section === key)
      .map(([groupKey, g]) => ({
        key: groupKey,
        sessions: g.sessions.sort(bySession),
        ...(g.bot && { bot: g.bot }),
      }))
      .sort((a, b) => bySession(a.sessions[0], b.sessions[0]));
    return sectionGroups.length > 0 ? [{ key, label, groups: sectionGroups }] : [];
  });
}
