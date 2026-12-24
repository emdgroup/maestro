/**
 * What a run is, read off the row plus whatever the session it names is doing now.
 *
 * The database knows Running, Waiting (the turn ended on a `leave_question`), Succeeded and
 * Failed. Whether a running run is stuck on a live question is session state, held beside the
 * request in the daemon and handed back on attach, so for those "awaiting" is a join rather than a
 * column. A waiting run reads as awaiting too.
 */

import type { ActiveSessionInfo, AutomationRun, RunTrigger } from "@/types/bindings";
import type { SessionActivityInfo } from "@/store/sessionActivityStore";

export type RunState = "running" | "awaiting" | "gated" | "succeeded" | "failed";

export interface RunEntry {
  run: AutomationRun;
  state: RunState;
  /** The live session this run is happening in, when there still is one. */
  live: ActiveSessionInfo | undefined;
  /** How to get to it, or why there is no way. */
  action: "open" | "load" | "none";
  /** When the run started waiting on the user, while it is. Its own clock, since the run's
   *  duration counts from when it started and says nothing about how long the question has sat. */
  awaitingSince: number | undefined;
}

export function runState(run: AutomationRun, activity: SessionActivityInfo | undefined): RunState {
  // A run that left a question for the user waits on them like one stuck on a live question.
  if (run.status === "waiting") return "awaiting";
  if (run.status !== "running") return run.status;
  return activity?.status === "awaiting_input" ? "awaiting" : "running";
}

/**
 * Which of the three things the button can be.
 *
 * `load` is not a lesser version of `open`: it ends in the same place, a live session with its
 * transcript, and only takes longer. `none` is for the run that cannot get there at all, either
 * because it never had a session or because its agent cannot reload one, and it draws no button
 * rather than one that fails.
 */
export function runAction(
  run: AutomationRun,
  live: ActiveSessionInfo | undefined,
): RunEntry["action"] {
  if (live) return "open";
  // `can_reload` is the agent's answer, recorded by the daemon when the session was made: whether
  // an agent answers `session/load` cannot be asked once its session is gone, and discovery does
  // not carry it. A run from before that was recorded has it absent and gets no button.
  if (run.agent_session_id && run.agent_id && run.cwd && run.can_reload) return "load";
  return "none";
}

export function entriesOf(
  runs: AutomationRun[],
  sessions: ActiveSessionInfo[],
  activity: Record<string, SessionActivityInfo>,
): RunEntry[] {
  return runs.map((run) => {
    const live = sessions.find((session) => session.session_id === run.session_id);
    const info = run.session_id ? activity[run.session_id] : undefined;
    const state = runState(run, info);
    return {
      run,
      state,
      awaitingSince: state === "awaiting" ? info?.stateChangedAt : undefined,
      live,
      action: runAction(run, live),
    };
  });
}

/**
 * The workspace this run left behind, when it left one.
 *
 * `worktree_path` is cleared by the daemon the moment it removes the directory, so a value here
 * means there is something on disk. `worktree_kept` is why it could not be removed, and it only
 * arrives once the run's session has closed — until then a run that will be cleaned up and one
 * that will not look the same, which is correct: neither has been decided.
 */
export function keptWorkspace(run: AutomationRun): { path: string; reason: string } | null {
  if (!run.worktree_path || !run.worktree_kept) return null;
  return { path: run.worktree_path, reason: run.worktree_kept };
}

/** How many of one automation's runs are still holding a workspace. */
export function keptCount(entries: RunEntry[]): number {
  return entries.filter((entry) => keptWorkspace(entry.run) !== null).length;
}

/** How long a waiting run has been waiting, falling back to its whole duration if that is unknown. */
export function waitDuration(entry: RunEntry, now: number): string {
  if (entry.awaitingSince === undefined) return runDuration(entry.run, now);
  return formatSeconds((now - entry.awaitingSince) / 1000);
}

/** How long a run took, or has been going. */
export function runDuration(run: AutomationRun, now: number): string {
  const started = new Date(run.started_at).getTime();
  const ended = run.finished_at ? new Date(run.finished_at).getTime() : now;
  return formatSeconds((ended - started) / 1000);
}

function formatSeconds(elapsed: number): string {
  const seconds = Math.max(0, Math.round(elapsed));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** The heading a run is filed under. Today, Yesterday, then the date. */
export function dayOf(run: AutomationRun, now: Date): string {
  const started = new Date(run.started_at);
  const days = Math.round(
    (new Date(now).setHours(0, 0, 0, 0) - new Date(started).setHours(0, 0, 0, 0)) / 86_400_000,
  );
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return started.toLocaleDateString([], { day: "numeric", month: "long" });
}

/** Runs grouped into days, newest first, keeping the order they came in. */
export function byDay(entries: RunEntry[], now: Date): Array<[string, RunEntry[]]> {
  const days = new Map<string, RunEntry[]>();
  for (const entry of entries) {
    const day = dayOf(entry.run, now);
    const existing = days.get(day);
    if (existing) existing.push(entry);
    else days.set(day, [entry]);
  }
  return [...days.entries()];
}

export const TRIGGER_LABEL: Record<RunTrigger, string> = {
  schedule: "Started by its schedule",
  manual: "Started with Run now",
  webhook: "Started by a webhook",
  answer: "Started by your answer to an earlier run's question",
  wake: "Started when a task its bot started finished",
  handoff: "Started by a hand-off: work given to its bot",
  reply: "Started when a bot its bot handed work to replied",
};
