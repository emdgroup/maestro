import { useEffect, useState } from "react";
import type { AgentRole, Task } from "@/types/bindings";
import { Button } from "@/ui/button";
import { cn } from "@/lib/utils";
import { LoopFooter, type LoopFooterActions } from "@/components/kanban/loop/LoopFooter";
import { gateLine } from "@/components/kanban/loop/loop-state";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/ui/tooltip";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  Play,
  Square,
  GitPullRequest,
  ScanEye,
  Archive,
  MessageSquare,
  BotMessageSquare,
  LockKeyhole,
  RefreshCw,
  Sparkles,
  SlidersHorizontal,
  ListChecks,
} from "lucide-react";

/**
 * What each control on the card does. One object rather than twelve props: the card supplies all
 * of them together and none is meaningful on its own.
 */
export interface FooterActions {
  onExecute: () => void;
  onRefine: () => void;
  onOpenProposal: () => void;
  onOpenPlan: () => void;
  onOpenProfiles: () => void;
  onStop: () => void;
  onJoin: () => void;
  onReview: () => void;
  onEndSelfReview: () => void;
  onArchive: () => void;
  onLogin: () => void;
  onRecover: () => void;
  onSendToReview: () => void;
  /** Start the stage a failed hand-off start was handing to, see `failedStartRole`. */
  onRetry: (role: AgentRole) => void;
  /** Open the agent's usage-limit gate, for a task it holds. */
  onTryNow: () => void;
  /** A loop in progress has its own controls. */
  loop: LoopFooterActions;
}

/**
 * The stage to start again when a hand-off failed to start: the daemon keeps `claimed_from` equal
 * to the phase it put the task back in. Nothing retries it on its own, so the card has to. A stage
 * that failed at its work, and a pull request somebody closed, are not this.
 */
export function failedStartRole(task: Task): AgentRole | null {
  if (task.phase_status !== "Failed" || task.claimed_from !== task.phase) return null;
  if (task.phase === "SelfReview") return "Reviewer";
  if (task.phase === "Rework" || task.phase === "AwaitingMerge") return "Coder";
  return null;
}

/**
 * Whether the daemon's queue starts the task on its own once it can: a queued task marked to start,
 * or a stage waiting on its agent. A sign-in that a refused start was waiting on then needs no
 * second start from the card, which would only race the drain's.
 */
export function startsOnItsOwn(task: Task) {
  return (
    (task.status === "Queue" && task.phase == null && task.execute_requested_at != null) ||
    (task.phase_status === "Waiting" && task.ball === "Agent")
  );
}

/**
 * Whether there is work to send on. Two conditions, and both matter:
 *
 * The pipeline has to have stopped for a reason the user can act on — waiting, blocked or failed.
 * While it is genuinely working there is no finished work to move.
 *
 * And the phase it stopped in has to be one that writes code — `Implementing` or `Rework`. A
 * stopped `Drafting` or `Refining` agent has produced prose, not a diff, so "send it to review"
 * would open a review of nothing. A null phase is not one of those two, so it is out as well.
 *
 * Shared with the abandon confirmation, which offers the same escape hatch.
 */
export function canSendToReview(task: Task) {
  return (
    task.status === "InProgress" &&
    (task.phase === "Implementing" || task.phase === "Rework") &&
    (task.phase_status === "Waiting" ||
      task.phase_status === "Blocked" ||
      task.phase_status === "Failed")
  );
}

interface FooterCTAsProps {
  task: Task;
  /** Only ever read for its truthiness — the footer offers Join, it does not address the session. */
  hasActiveSession: boolean;
  /** The board's, not the task's: whether *this* task is the one mid-spawn. */
  isExecuting: boolean;
  /** Whether any role on the project can run a refinement at all. */
  canRefine: boolean;
  isAuthRequired: boolean;
  isRecovering: boolean;
  isSendingToReview: boolean;
  isEndingSelfReview: boolean;
  /** A queued loop the waiting cap holds back: Execute starts it regardless. */
  startAnyway?: boolean;
}

export function FooterCTAs({
  task,
  hasActiveSession,
  isExecuting,
  startAnyway = false,
  canRefine,
  isAuthRequired,
  isRecovering,
  isSendingToReview,
  isEndingSelfReview,
  actions: {
    onExecute,
    onRefine,
    onOpenProposal,
    onOpenPlan,
    onOpenProfiles,
    onStop,
    onJoin,
    onReview,
    onEndSelfReview,
    onArchive,
    onLogin,
    onRecover,
    onSendToReview,
    onRetry,
    onTryNow,
    loop,
  },
}: FooterCTAsProps & { actions: FooterActions }) {
  /**
   * The agent is waiting on the user rather than working. Derived here rather than passed: it is
   * a reading of the task, and the card had nothing to add to it.
   */
  const isAwaiting = task.phase_status === "Blocked";

  /**
   * A claimed task keeps its column, so `Spawning` is the only thing distinguishing a task waiting
   * to start from one already starting — in Queue and in In Progress alike, since a re-start
   * (the plan gate's coder, the rework handoff) claims a task that is already `InProgress`.
   */
  const starting = task.phase === "Spawning" && task.phase_status !== "Failed";

  const base =
    "flex-1 flex items-center justify-center gap-1 text-[10.5px] font-semibold py-[7px] rounded-lg border border-foreground/12 bg-background/55 text-foreground hover:bg-background/90 disabled:opacity-50";

  /*
    A disabled button emits no pointer events, so base-ui's tooltip never fires on one and the
    trigger has to be a wrapper the pointer can reach. That wrapper then becomes the flex item in
    place of the button, so it needs `base`'s `flex-1` too — without it the span shrinks to its
    content and its sibling takes the rest of the row, which is what made Refine narrower than
    Agents. Buttons rendered as the trigger directly carry `flex-1` through `base` already.
  */
  const tooltipWrapper = "inline-flex flex-1";

  const retryRole = failedStartRole(task);
  const retryButton = retryRole && (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            onClick={(e) => {
              e.stopPropagation();
              onRetry(retryRole);
            }}
            disabled={isExecuting}
            variant="ghost"
            className={cn(base, "h-auto")}
          />
        }
      >
        <Play className="w-2.5 h-2.5 fill-current" />
        {isExecuting ? "Starting…" : "Retry"}
      </TooltipTrigger>
      <TooltipContent>
        {retryRole === "Reviewer"
          ? "Try starting the review agent again"
          : "Try starting the coding agent again"}
      </TooltipContent>
    </Tooltip>
  );

  const loginRow = (
    <div className="flex gap-1 mt-1.5">
      <Button
        onClick={(e) => {
          e.stopPropagation();
          onLogin();
        }}
        variant="ghost"
        className={cn(base, "h-auto border-warning/50 text-warning hover:bg-warning/10")}
      >
        <LockKeyhole className="w-2.5 h-2.5" />
        Login
      </Button>
      {startsOnItsOwn(task) && (
        <span className="self-center text-[10px] text-muted-foreground">Starts once signed in</span>
      )}
    </div>
  );

  // A claimed task is InProgress with no session for the whole spawn — seconds, longer on a cold
  // agent or a remote connection — so `starting` is part of the reading rather than a filter over
  // it. And debounced by 2s on top, because `sessions-changed` and `tasks-changed` do not arrive
  // together: on the way *out* of `Spawning` the row can read `Implementing` before the session
  // lands, which the phase alone does not cover. Folding `starting` in rather than `&&`-ing it
  // after the latch is what keeps that debounce running from the moment the phase changes.
  const isSessionLost = task.status === "InProgress" && !hasActiveSession && !starting;
  const [sessionLostStable, setSessionLostStable] = useState(false);
  // Only the raise is delayed: the drop is immediate, so the latch is always `false` going into a
  // raise and the grace period really does apply every time. That is what keeps a true→false→true
  // inside 2s — the gate latching while the user reads the plan, then a warm spawn landing before
  // the timer fires — from leaving the latch `true` and showing "Session lost" the instant the
  // phase leaves `Spawning`. Resetting from the effect rather than during render costs nothing,
  // because `showSessionLost` already reads `false` for that render through `isSessionLost`.
  const showSessionLost = isSessionLost && sessionLostStable;

  useEffect(() => {
    if (!isSessionLost) {
      // The cascading render the rule warns about cannot happen here: this only does anything when
      // the latch is `true` and `isSessionLost` has just gone `false`, and the extra render shows
      // nothing new because `showSessionLost` already reads `false` through `isSessionLost`.
      // oxlint-disable-next-line react/set-state-in-effect
      setSessionLostStable(false);
      return;
    }
    const t = setTimeout(() => setSessionLostStable(true), 2000);
    return () => clearTimeout(t);
  }, [isSessionLost]);

  // A task its agent's usage limit holds waits on nothing the user can do but not wait.
  if (gateLine(task)) {
    return (
      <div className="flex gap-1 mt-1.5">
        <Button
          onClick={(e) => {
            e.stopPropagation();
            onTryNow();
          }}
          variant="ghost"
          className={cn(base, "h-auto")}
        >
          <Play className="w-2.5 h-2.5 fill-current" />
          Try now
        </Button>
      </div>
    );
  }

  if (task.run_mode === "Loop" && task.status === "InProgress") {
    return (
      <LoopFooter
        task={task}
        hasActiveSession={hasActiveSession}
        className={base}
        actions={{ ...loop, onJoin }}
      />
    );
  }

  // Ahead of the Planning branch, which returns Execute unconditionally and so made every other
  // control on a Planning card unreachable — a refiner blocked on a question would have pulsed
  // amber with no way to answer it. A failed one falls through to Planning's controls: Stop would
  // stop nothing, and Refine or Prepare loop is the retry.
  if (task.phase === "Refining" && task.phase_status !== "Failed") {
    // The proposal gate. Join is offered alongside because the proposal is a message in a session
    // the user can still talk to — "nearly right, but…" is a conversation, not a rejection.
    if (task.phase_status === "Waiting") {
      return (
        <div className="flex gap-1 mt-1.5">
          <Button
            onClick={(e) => {
              e.stopPropagation();
              onOpenProposal();
            }}
            variant="ghost"
            className={cn(base, "h-auto")}
          >
            <MessageSquare className="w-2.5 h-2.5" />
            {task.run_mode === "Loop" ? "Read summary" : "Read proposal"}
          </Button>
          {hasActiveSession && (
            <Button
              onClick={(e) => {
                e.stopPropagation();
                onJoin();
              }}
              variant="ghost"
              className={cn(base, "h-auto")}
            >
              <BotMessageSquare className="w-2.5 h-2.5" />
              Join
            </Button>
          )}
        </div>
      );
    }

    return (
      <div className="flex gap-1 mt-1.5">
        <Button
          onClick={(e) => {
            e.stopPropagation();
            onStop();
          }}
          variant="ghost"
          className={cn(base, "h-auto")}
        >
          <Square className="w-2.5 h-2.5 fill-current" />
          Stop
        </Button>
        {hasActiveSession && (
          <Button
            onClick={(e) => {
              e.stopPropagation();
              onJoin();
            }}
            variant="ghost"
            className={cn(base, "h-auto")}
          >
            <BotMessageSquare className="w-2.5 h-2.5" />
            {isAwaiting ? "Respond" : "Join"}
          </Button>
        )}
      </div>
    );
  }

  // Planning shapes a task; Queue runs it. The two used to share this branch and both offered
  // Execute, which made "drag it to Queue" a step that changed nothing — and gave the board two
  // ways to start the same work, only one of which the scheduler knows about.
  //
  // Nothing here can start a task any more. That is the point: a task starts by being in Queue.
  // A bot's task has no stages to pick agents for and no refinement: its bot runs it whole.
  if (task.status === "Planning" && task.bot_id && task.run_mode === "Pipeline") return null;
  if (task.status === "Planning") {
    return (
      <div className="flex gap-1 mt-1.5">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenProfiles();
                }}
                variant="ghost"
                className={cn(base, "h-auto")}
              />
            }
          >
            <SlidersHorizontal className="w-2.5 h-2.5" />
            Agents
          </TooltipTrigger>
          <TooltipContent>Choose which agent runs each stage of this task</TooltipContent>
        </Tooltip>
        {/* Refinement needs an agent to run it, and nothing on this card can conjure one. Left
            enabled, the only thing pressing it produced was a toast about the default agent — an
            answer to a question the user had not asked, on a project whose real problem is that no
            role has a profile yet. */}
        <Tooltip>
          <TooltipTrigger render={<span className={tooltipWrapper} />}>
            <Button
              onClick={(e) => {
                e.stopPropagation();
                onRefine();
              }}
              disabled={isExecuting || !canRefine}
              variant="ghost"
              className={cn(base, "h-auto")}
            >
              <Sparkles className="w-2.5 h-2.5" />
              {task.run_mode === "Loop" ? "Prepare loop" : "Refine"}
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {!canRefine
              ? `No agent can do this. Add a ${task.run_mode === "Loop" ? "Preparation" : "Refinement"} profile in Settings.`
              : task.run_mode === "Loop"
                ? "Talk the loop through with an agent: it writes the tests in the loop's worktree and sets the checks"
                : "Ask an agent to sharpen this task's description"}
          </TooltipContent>
        </Tooltip>
      </div>
    );
  }

  if (task.status === "Queue") {
    // A refused start goes back to Queue, so the sign-in it asked for is offered here too.
    if (isAuthRequired) return loginRow;
    // Offering Execute again while `starting` would be a second click the backend refuses —
    // visible to the user only as a button that does nothing.
    //
    // A failed spawn keeps the claim so the card can show it, and this is the retry. A
    // deferred task keeps the button too, so a user who has just freed a slot can take it
    // rather than waiting for the next drain.
    const executeHint =
      task.phase_status === "Failed"
        ? "Try starting this task again"
        : task.execute_requested_at
          ? "Waiting for a free agent, press to try now"
          : startAnyway
            ? "Loops already wait on you, so this one does not start on its own"
            : null;

    const executeButton = (
      <Button
        onClick={(e) => {
          e.stopPropagation();
          onExecute();
        }}
        disabled={isExecuting || starting}
        variant="ghost"
        className={cn(base, "h-auto")}
      >
        <Play className="w-2.5 h-2.5 fill-current" />
        {isExecuting || starting
          ? "Starting…"
          : task.phase_status === "Failed"
            ? "Retry"
            : startAnyway
              ? "Start anyway"
              : "Execute"}
      </Button>
    );

    return (
      <div className="flex gap-1 mt-1.5">
        {executeHint === null ? (
          executeButton
        ) : (
          <Tooltip>
            <TooltipTrigger render={<span className={tooltipWrapper} />}>
              {executeButton}
            </TooltipTrigger>
            <TooltipContent>{executeHint}</TooltipContent>
          </Tooltip>
        )}
      </div>
    );
  }

  // The plan gate. Ahead of the In Progress branch, whose first concern is a lost session — and
  // at this gate there is *always* no session, because the planner's is closed the moment its plan
  // is taken. Falling through to that branch is what put "Session lost / Recover" on the card with
  // the finished plan unreachable behind it.
  //
  // Nothing to join here for the same reason. There was a Join button, on the theory that the user
  // might want to question the planner before deciding; the plan is in the thread and the agent
  // that wrote it is gone, so the only way to say something about a plan is to say it at the gate.
  if (task.phase === "PlanReview") {
    return (
      <div className="flex gap-1 mt-1.5">
        <Button
          onClick={(e) => {
            e.stopPropagation();
            onOpenPlan();
          }}
          variant="ghost"
          className={cn(base, "h-auto")}
        >
          <ListChecks className="w-2.5 h-2.5" />
          Read plan
        </Button>
      </div>
    );
  }

  if (task.status === "InProgress") {
    // Only offered when a code-writing phase has stopped — see `canSendToReview`. Declared before
    // the early returns below because a dead session is exactly when this is needed: the work may
    // well be finished and only the session gone.
    const sendToReview = canSendToReview(task) && (
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              onClick={(e) => {
                e.stopPropagation();
                onSendToReview();
              }}
              disabled={isSendingToReview}
              variant="ghost"
              aria-label="Send to review"
              className={cn(base, "h-auto")}
            />
          }
        >
          <ScanEye className="w-2.5 h-2.5" />
          Review
        </TooltipTrigger>
        <TooltipContent>
          Move this task to review without waiting for the agent to finish
        </TooltipContent>
      </Tooltip>
    );

    // A failed start has no session to recover: the agent never came up.
    if (retryButton) {
      return (
        <div className="flex gap-1 mt-1.5">
          {retryButton}
          {sendToReview}
        </div>
      );
    }
    if (showSessionLost) {
      return (
        <div className="flex flex-col gap-1 mt-1.5">
          {/* When the phase already says it failed, this line would just say it again. */}
          {task.phase_status !== "Failed" && (
            <p className="text-[10px] font-bold text-destructive text-center">Session lost</p>
          )}
          <div className="flex gap-1">
            <Button
              onClick={(e) => {
                e.stopPropagation();
                onRecover();
              }}
              disabled={isRecovering}
              variant="ghost"
              className={cn(base, "h-auto")}
            >
              <RefreshCw className="w-2.5 h-2.5" />
              {isRecovering ? "Recovering…" : "Recover"}
            </Button>
            {sendToReview}
          </div>
        </div>
      );
    }
    if (isAuthRequired) return loginRow;
    // After the auth check, not before it: on the `auth_required` path the claim is released an
    // IPC round-trip later, so for that moment the row is still `Spawning` and an earlier gate
    // would hide the Login button behind a disabled one.
    //
    // The same control the Queue branch renders, because that is what this card showed a moment
    // ago — the re-start is a continuation of it, not a new shape. Abandon deliberately stays off
    // the row: it deletes the worktree and its branch, and half a session is not a state anyone
    // has specified it against.
    if (starting) {
      return (
        <div className="flex gap-1 mt-1.5">
          <Button disabled variant="ghost" className={cn(base, "h-auto")}>
            <Play className="w-2.5 h-2.5 fill-current" />
            Starting…
          </Button>
        </div>
      );
    }
    if (isAwaiting) {
      return (
        <div className="flex gap-1 mt-1.5">
          {sendToReview}
          <Button
            onClick={(e) => {
              e.stopPropagation();
              onJoin();
            }}
            variant="ghost"
            className={cn(base, "h-auto")}
          >
            <MessageSquare className="w-2.5 h-2.5 fill-current" />
            Respond
          </Button>
        </div>
      );
    }
    // Two controls, never three. A stopped run with a live session has three plausible moves —
    // abandon it, send the work on, talk to the agent — and the third one lives in the abandon
    // confirmation instead, where "send it to review anyway" is the natural second thought.
    return (
      <div className="flex gap-1 mt-1.5">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                onClick={(e) => {
                  e.stopPropagation();
                  onStop();
                }}
                variant="ghost"
                className={cn(base, "h-auto bg-foreground text-background")}
              />
            }
          >
            <Square className="w-2.5 h-2.5 fill-current" />
            Abandon
          </TooltipTrigger>
          <TooltipContent>Discard this run and return the task to Planning</TooltipContent>
        </Tooltip>
        {hasActiveSession && (
          <Button
            onClick={(e) => {
              e.stopPropagation();
              onJoin();
            }}
            variant="ghost"
            className={cn(base, "h-auto")}
          >
            <BotMessageSquare className="w-2.5 h-2.5" />
            Join
          </Button>
        )}
      </div>
    );
  }

  // A task waiting on a pull request points at the one place where something can happen. Review
  // used to sit beside it unconditionally, but the panel behind that button is the approval gate —
  // Approve / Rework / Discard — so on a pull request that is simply open it means approving and
  // pushing the same work twice. The remaining decision lives on the forge.
  //
  // It only comes back when the ball is with the user, which is every `AwaitingMerge` state where
  // the forge has stopped: a closed pull request (`Failed`) and a conflicted one (`Waiting`). There
  // the gate is the point — nothing else on the card can rework or discard the work — and the card
  // says which of the two it is through its own wording. The agent-held CI-fix states keep the bare
  // link: something is working, so there is nothing to decide yet.
  if (task.phase === "AwaitingMerge" && task.pull_request_url) {
    const pullRequestUrl = task.pull_request_url;
    return (
      <div className="flex gap-1 mt-1.5">
        <Button
          onClick={(e) => {
            e.stopPropagation();
            void openUrl(pullRequestUrl);
          }}
          variant="ghost"
          className={cn(base, "h-auto")}
        >
          <GitPullRequest className="w-2.5 h-2.5" />
          Pull request
          {task.pull_request_number ? ` #${task.pull_request_number}` : ""}
        </Button>
        {retryButton}
        {task.ball === "User" && !retryButton && (
          <Button
            onClick={(e) => {
              e.stopPropagation();
              onReview();
            }}
            variant="ghost"
            className={cn(base, "h-auto")}
          >
            <ScanEye className="w-2.5 h-2.5" />
            Review
          </Button>
        )}
      </div>
    );
  }

  if (task.status === "Review") {
    // A review agent is reading the diff — queued, running or stopped to ask something. Offering
    // the human gate here would put two reviews on one diff and leave the verdict landing on top
    // of whatever the user decided, so the only thing on offer is ending the agent's pass. A
    // failed reviewer falls through: nothing is working, so the user is the review.
    const selfReviewing = task.phase === "SelfReview" && task.phase_status !== "Failed";

    return (
      <div className="flex gap-1 mt-1.5">
        {retryButton}
        {selfReviewing ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  onClick={(e) => {
                    e.stopPropagation();
                    onEndSelfReview();
                  }}
                  disabled={isEndingSelfReview}
                  variant="ghost"
                  aria-label="Stop review"
                  className={cn(base, "h-auto")}
                />
              }
            >
              <Square className="w-2.5 h-2.5 fill-current" />
              Stop review
            </TooltipTrigger>
            <TooltipContent>Stop the review agent and review this yourself</TooltipContent>
          </Tooltip>
        ) : (
          <Button
            onClick={(e) => {
              e.stopPropagation();
              onReview();
            }}
            variant="ghost"
            className={cn(base, "h-auto")}
          >
            <ScanEye className="w-2.5 h-2.5" />
            Review
          </Button>
        )}
        {hasActiveSession && (
          <Button
            onClick={(e) => {
              e.stopPropagation();
              onJoin();
            }}
            variant="ghost"
            className={cn(base, "h-auto")}
          >
            <BotMessageSquare className="w-2.5 h-2.5" />
            Join
          </Button>
        )}
      </div>
    );
  }

  if (task.status === "Done" && !task.archived_at) {
    return (
      <div className="flex gap-1 mt-1.5">
        <Button
          onClick={(e) => {
            e.stopPropagation();
            onArchive();
          }}
          variant="ghost"
          className={cn(base, "h-auto bg-foreground text-background")}
        >
          <Archive className="w-2.5 h-2.5" />
          Archive
        </Button>
      </div>
    );
  }

  return null;
}
