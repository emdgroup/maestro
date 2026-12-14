import type { Task, TaskPhase, PhaseStatus } from "@/types/bindings";

export const PHASE_LABELS: Record<TaskPhase, string> = {
  Spawning: "Starting",
  Refining: "Refining",
  Drafting: "Planning",
  PlanReview: "Plan review",
  Implementing: "Implementing",
  Rework: "Rework",
  SelfReview: "Self review",
  Approval: "Approval",
  AwaitingMerge: "Awaiting merge",
  Iterating: "Iterating",
  Checking: "Checking",
  Judging: "Judging",
};

/**
 * What the card says instead once the ball is with the user.
 *
 * A phase name answers "which stage is this", which is the wrong question the moment the task is
 * waiting on a person — then the only question is what is being asked of them. `Approval` is the
 * worst of them: it reads as a verdict already delivered, and it appears directly after a reviewer
 * whose message says `APPROVED`.
 *
 * Deliberately not exhaustive. A phase absent here has no user gate — or, like a `Blocked` agent,
 * already says so through the pulsing border it is the only phase status to get.
 */
export const USER_GATE_LABELS: Partial<Record<TaskPhase, string>> = {
  Refining: "Proposal for you",
  PlanReview: "Plan for you",
  Approval: "Needs your approval",
};

/**
 * Three intensities, keyed on `phase_status`. Only `Blocked` tints the whole card amber, Home's
 * "needs you": it is the one case where an agent is stopped dead waiting on the user. Spreading
 * the tint across every card the user owns, including a review gate untouched for days, is what
 * would turn it into wallpaper.
 *
 * These read apart only because the card's own border is neutral; they each take over the border
 * rather than sitting outside a coloured one. The card is a `home-pane`, whose border is plain
 * CSS outside Tailwind's layers, so a border colour here needs `!` to win.
 */
export const PHASE_STATUS_RING: Partial<Record<PhaseStatus, string>> = {
  Blocked: "needs-you",
  Waiting: "border-accent! ring-1 ring-accent/40",
  Failed: "border-destructive! ring-1 ring-destructive/40",
};

/**
 * Only shown when it says something the column does not. A merged task is finished and Done
 * already conveys that; `LocalOnly` means the changes are still sitting in a worktree, and
 * `NoChanges` means the agent finished empty-handed — both are things the user has to be told.
 */
export const COMPLETION_LABELS: Partial<Record<NonNullable<Task["completion"]>, string>> = {
  LocalOnly: "not merged",
  NoChanges: "no changes",
};

/**
 * What each CI state means for the user, rather than what the forge called it. "CI failing" and
 * "checks running" describe machinery; what the user needs from this line is whether anything is
 * being asked of them.
 *
 * `Passing` stays a statement about the checks and not about the merge. Branch protection —
 * required approvals, required linear history, a branch behind its base — blocks a merge with
 * every check green, and a card reading "ready to merge" over a button the forge will refuse is
 * worse than a dull label. Same reasoning as `CI_UNREPORTED` below.
 */
export const CI_LABELS: Record<NonNullable<Task["pull_request_ci"]>, string> = {
  Passing: "checks passed",
  Failing: "needs fixing",
  Pending: "waiting for CI",
};

export const CI_TONES: Record<NonNullable<Task["pull_request_ci"]>, string> = {
  Passing: "text-success",
  Failing: "text-destructive",
  Pending: "text-muted-foreground",
};

/**
 * `NULL` — nothing has been reported. Not a key above, because `pull_request_ci` cannot hold it.
 *
 * It used to render as no label at all, which read the same as no sweep running. It means three
 * things at once — not swept yet, no CI in the repository, and a forge that cannot report CI at
 * all — and none of them is on the bindings, so the label can only say that nothing is known.
 *
 * Deliberately not green: a queued build that has not registered yet is indistinguishable from a
 * repository with no CI, and the burst in `usePullRequestPoll` only buys 30s of cover. A verdict
 * here would be one nobody has run. Muted, like the Worktrees panel's `unknown`
 * (`@/components/execution/worktree-card/pullRequestCi`).
 */
export const CI_UNREPORTED = { label: "no checks reported", tone: "text-muted-foreground" };

/**
 * One chip for where a task stands, for the lists of tasks bots started: the stage it is in, its
 * pull request's checks, or how it ended. `null` when the column already says it all.
 */
export function liveChip(task: {
  status: Task["status"];
  phase?: TaskPhase | null;
  phase_status?: PhaseStatus | null;
  ball?: Task["ball"] | null;
  pull_request_number?: number | null;
  pull_request_ci?: Task["pull_request_ci"];
  completion?: Task["completion"];
}): { label: string; tone: string } | null {
  const pr = task.pull_request_number;
  if (task.status === "Done") {
    if (task.completion && COMPLETION_LABELS[task.completion]) {
      return { label: COMPLETION_LABELS[task.completion]!, tone: "text-muted-foreground" };
    }
    return pr != null ? { label: `merged #${pr}`, tone: "text-muted-foreground" } : null;
  }
  if (pr != null && (task.phase === "AwaitingMerge" || task.status === "Review")) {
    const ci = task.pull_request_ci;
    return ci
      ? { label: `PR #${pr} · ${CI_LABELS[ci]}`, tone: CI_TONES[ci] }
      : { label: `PR #${pr} · ${CI_UNREPORTED.label}`, tone: CI_UNREPORTED.tone };
  }
  if (!task.phase) return null;
  const stage = PHASE_LABELS[task.phase];
  if (task.phase_status === "Failed") return { label: `${stage} failed`, tone: "text-destructive" };
  if (task.phase_status === "Blocked" || task.ball === "User") {
    return { label: USER_GATE_LABELS[task.phase] ?? "needs you", tone: "text-warning" };
  }
  if (task.phase_status === "Waiting") return { label: "waiting", tone: "text-muted-foreground" };
  return { label: `● ${stage}`, tone: "text-accent" };
}
