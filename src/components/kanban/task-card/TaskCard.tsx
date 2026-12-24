import { InlineCode } from "@/components/common/InlineCode";
import { memo, useRef, useEffect, useState } from "react";
import { Task, TaskStatus, type Value, type WorktreeWithStatus } from "@/types/bindings";
import { useKanban } from "@/contexts/KanbanContext";
import { relativeWorktreePath } from "@/components/execution/worktree-card/worktree-usage";
import {
  useBoardActionsContext,
  useTaskSession,
  useTaskWorktree,
  useTaskWorkspace,
} from "@/contexts/BoardActionsContext";
import { useTaskHold } from "@/hooks/useTaskHold";
import { BotAvatar } from "@/components/common/BotAvatar";
import { useBotsQuery } from "@/services/bot.service";
import { ProposalGate } from "./ProposalGate";
import { PlanGate } from "./PlanGate";
import { TaskProfilesDialog } from "./TaskProfilesDialog";
import { FooterCTAs, startsOnItsOwn } from "./FooterCTAs";
import { TaskCardDialogs, type CardDialog } from "./TaskCardDialogs";
import {
  PHASE_LABELS,
  USER_GATE_LABELS,
  PHASE_STATUS_RING,
  COMPLETION_LABELS,
  CI_LABELS,
  CI_TONES,
  CI_UNREPORTED,
} from "./phase-labels";
import {
  useInterruptTaskMutation,
  useArchiveTaskMutation,
  useSendTaskToReviewMutation,
  useEndSelfReviewMutation,
} from "@/services/task.service";
import {
  useRecoverTaskSessionMutation,
  useCancelActiveSessionMutation,
  discardFailedSpawn,
  sendAcpPromptStructured,
} from "@/services/execution.service";
import { useDeleteWorktreeMutation } from "@/services/worktree.service";
import { useNavigationActions, useNavigate } from "@/store/navigationStore";
import { useBoardStore, useBoardActions, useAuthRequiredTask } from "@/store/boardStore";
import { Flame, ArrowUp, Minus, ArrowDown, GitBranch, ExternalLink } from "lucide-react";
import { useSortable } from "@dnd-kit/react/sortable";
import { zoomCardToDialog } from "@/components/kanban/taskZoom";
import { pointerIntersection } from "@dnd-kit/collision";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/ui/tooltip";
import { useSessionActivity, type SessionActivityInfo } from "@/store/sessionActivityStore";
import { BrandIcon, hasBrandIcon } from "@/components/common/brand-icon/BrandIcon";
import { ACTIVITY_DOT, ACTIVITY_TEXT } from "@/components/execution/shared/activityStatus";
import { ElapsedTime } from "@/components/execution/shared/ElapsedTime";
import { openUrl } from "@tauri-apps/plugin-opener";
import { shortBranchName } from "@/lib/generateSessionName";
import { Repeat } from "lucide-react";
import {
  CHECK_SEGMENT,
  draftLine,
  gateLine,
  loopLine,
  queuedLine,
  showsCheckBar,
  type StateLine,
} from "@/components/kanban/loop/loop-state";
import {
  useOpenAgentGateMutation,
  useRerunLoopChecksMutation,
  useResumeLoopMutation,
} from "@/services/loop.service";
import { HaltLoopDialog } from "@/components/kanban/loop/HaltLoopDialog";

interface TaskCardProps {
  task: Task;
  index: number;
  dndGroup?: TaskStatus;
}

/**
 * The issue this card was imported from, on the tracker it came from. `openUrl` rather than an
 * anchor because the card itself is clickable — the click has to be stopped before it opens the
 * task detail screen underneath.
 */
function ExternalIdLink({ externalId, url }: { externalId?: string | null; url: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={`Open ${externalId ?? "this issue"} in the issue tracker`}
            onClick={(e) => {
              e.stopPropagation();
              void openUrl(url);
            }}
            className="text-muted-foreground hover:text-foreground"
          />
        }
      >
        <ExternalLink className="size-4" />
      </TooltipTrigger>
      <TooltipContent>Open in the issue tracker</TooltipContent>
    </Tooltip>
  );
}

function AgentAvatar({ agentId }: { agentId: string }) {
  return hasBrandIcon(agentId) ? (
    <div className="size-6 rounded-full overflow-hidden shrink-0 flex items-center justify-center bg-muted">
      <BrandIcon slug={agentId} className="size-5" />
    </div>
  ) : (
    <span className="text-[8px] font-bold text-muted-foreground uppercase">{agentId}</span>
  );
}

function CompletionLine({ task }: { task: Task }) {
  const label = task.completion ? COMPLETION_LABELS[task.completion] : undefined;
  if (!label) return null;

  return (
    <div className="flex items-center gap-1 mb-1.5 min-w-0 text-[10px]">
      <span className="font-bold shrink-0 uppercase tracking-wide text-warning">{label}</span>
    </div>
  );
}

/**
 * What the forge last said, in the slot the phase name had.
 *
 * "Awaiting merge" only ever repeated the column the card is already sitting in. The question at
 * this card is whether the thing being waited on can land, and until now the answer was nowhere:
 * between a red build and the next three-minute sweep, a healthy pull request and a broken one
 * looked identical, which is what made a working sweep read as no sweep at all.
 *
 * The conflict is derived rather than stored. `AwaitingMerge` with `Waiting` and the ball on the
 * user is reachable only through `PullRequestConflicted` — `AwaitingUserInput` gives `Blocked` and
 * a closed pull request gives `Failed` — so a cached flag would be a second copy of a fact the
 * lifecycle fields already carry, and one a sweep that learned nothing could overwrite.
 */
function PullRequestLine({ task }: { task: Task }) {
  const conflicted = task.phase_status === "Waiting" && task.ball === "User";
  const ci = task.pull_request_ci;
  // "Nothing reported" is a claim about a pull request, so it needs one to exist. A task that
  // reached this phase without a number — the write failed — has no checks to have not reported,
  // and the footer has already given up on the pull request by then.
  const detail = conflicted
    ? { label: "conflicts", tone: "text-warning" }
    : ci
      ? { label: CI_LABELS[ci], tone: CI_TONES[ci] }
      : task.pull_request_number != null
        ? CI_UNREPORTED
        : null;

  return (
    <div className="flex items-center gap-1 mb-1.5 min-w-0 text-[10px]">
      <span
        className={cn(
          "font-bold shrink-0 uppercase tracking-wide",
          conflicted ? "text-warning" : "text-muted-foreground",
        )}
      >
        {task.pull_request_number ? `PR #${task.pull_request_number}` : PHASE_LABELS.AwaitingMerge}
      </span>
      {detail && (
        <>
          <span className="text-muted-foreground/40 shrink-0">·</span>
          <span className={cn("uppercase tracking-wide truncate", detail.tone)}>
            {detail.label}
          </span>
        </>
      )}
    </div>
  );
}

function PhaseLine({ task }: { task: Task }) {
  // A deferred task has no phase — nothing is running — but it is not idle either. The user pressed
  // Execute and was told it would start when an agent freed up, and without this the card is
  // indistinguishable from one nobody has touched.
  if (!task.phase && task.execute_requested_at) {
    return (
      <div className="flex items-center gap-1 mb-1.5 min-w-0 text-[10px]">
        <span className="font-bold shrink-0 uppercase tracking-wide text-muted-foreground">
          Waiting for a slot
        </span>
      </div>
    );
  }
  if (!task.phase) return <CompletionLine task={task} />;
  const failed = task.phase_status === "Failed";
  if (task.phase === "AwaitingMerge" && !failed) return <PullRequestLine task={task} />;
  // A pull request somebody closed did not "fail to await merge". It is still the error state
  // D28 asks for — red, ball with the user — but the words have to say what happened. The same
  // state is also a CI fix whose agent failed to start, which `claimed_from` tells apart.
  const label =
    failed && task.phase === "AwaitingMerge"
      ? task.claimed_from === "AwaitingMerge"
        ? "CI fix failed to start"
        : "Pull request closed"
      : (!failed && task.ball === "User" && USER_GATE_LABELS[task.phase]) ||
        PHASE_LABELS[task.phase] + (failed ? " · failed" : "");
  return (
    <div className="flex items-center gap-1 mb-1.5 min-w-0 text-[10px]">
      <span
        className={cn(
          "font-bold shrink-0 uppercase tracking-wide",
          failed
            ? "text-destructive"
            : task.ball === "User"
              ? "text-accent"
              : "text-muted-foreground",
        )}
      >
        {label}
      </span>
    </div>
  );
}

const STATE_TONES: Record<StateLine["tone"], string> = {
  brand: "text-accent",
  warning: "text-warning",
  muted: "text-muted-foreground",
  success: "text-success",
  destructive: "text-destructive",
  amber: "text-amber-600",
};

/** A loop's own phase line, or the line of a task its agent's usage limit holds. */
function StateLineView({ line }: { line: StateLine }) {
  return (
    <div className="flex items-center gap-1 mb-1.5 min-w-0 text-[10px]">
      <span className={cn("font-bold shrink-0 uppercase tracking-wide", STATE_TONES[line.tone])}>
        {line.label}
      </span>
      {line.detail && (
        <>
          <span className="text-muted-foreground/40 shrink-0">·</span>
          <span className="text-muted-foreground truncate">{line.detail}</span>
        </>
      )}
    </div>
  );
}

/** One segment per check, in list order, with how many pass. */
function CheckBar({ task }: { task: Task }) {
  const checks = task.loop_summary?.checks ?? [];
  const passing = checks.filter((c) => c === "Pass").length;
  return (
    <div className="flex items-center gap-1.5 mb-1.5 text-[9.5px] text-muted-foreground">
      <span
        className="flex flex-1 gap-0.5"
        aria-label={`${passing} of ${checks.length} checks pass`}
      >
        {checks.map((state, i) => (
          <span key={i} className={cn("h-1 flex-1 rounded-full", CHECK_SEGMENT[state])} />
        ))}
      </span>
      <span className="tabular-nums">
        {passing}/{checks.length}
      </span>
    </div>
  );
}

function ActivityLine({ activityInfo }: { activityInfo: SessionActivityInfo | undefined }) {
  if (!activityInfo) {
    return (
      <div className="flex items-center gap-1 mb-1.5 text-[10px]">
        <span className="font-bold text-muted-foreground shrink-0">Starting</span>
      </div>
    );
  }
  const { status, label, stateChangedAt } = activityInfo;
  return (
    <div className="flex items-center gap-1 mb-1.5 min-w-0 text-[10px]">
      <span className={cn("size-1.5 rounded-full shrink-0", ACTIVITY_DOT[status])} />
      <span className={cn("font-bold shrink-0 min-w-16", ACTIVITY_TEXT[status])}>
        {status.toUpperCase()}
      </span>
      <ElapsedTime status={status} stateChangedAt={stateChangedAt} />
      {label && (
        <>
          <span className="text-muted-foreground/40 shrink-0">·</span>
          <span className="text-muted-foreground truncate flex-1">{label}</span>
        </>
      )}
    </div>
  );
}

function PriorityOpt({ priority }: { priority: string }) {
  if (priority === "Urgent")
    return (
      <span className="flex items-center gap-0.5 text-[9.5px] text-[oklch(68%_0.2_25)]">
        <Flame className="w-2.5 h-2.5 fill-current" />
        Urgent
      </span>
    );
  if (priority === "High")
    return (
      <span className="flex items-center gap-0.5 text-[9.5px] text-[oklch(72%_0.18_55)]">
        <ArrowUp className="w-2.5 h-2.5" />
        High
      </span>
    );
  if (priority === "Medium")
    return (
      <span className="flex items-center gap-0.5 text-[9.5px] text-muted-foreground">
        <Minus className="w-2.5 h-2.5" />
        Medium
      </span>
    );
  if (priority === "Low")
    return (
      <span className="flex items-center gap-0.5 text-[9.5px] text-success">
        <ArrowDown className="w-2.5 h-2.5" />
        Low
      </span>
    );
  return null;
}

/**
 * Which branch this task is working on, in the slot that used to say "worktree".
 *
 * That label was the same on every card of a board whose tasks all use worktrees, which is a row
 * of pixels spent saying nothing. The branch is what actually distinguishes one card from the
 * next, and it is already in hand — no query of its own.
 *
 * Three states, in the order they occur: no branch decided yet (the mode is all there is to say),
 * a branch chosen but not created (shown muted, because nothing is checked out there yet), and a
 * live worktree (clickable, because there is now somewhere to go).
 */
function WorkspaceOpt({ task, worktree }: { task: Task; worktree: WorktreeWithStatus | null }) {
  const navigate = useNavigate();
  const { projectPath } = useKanban();
  if (task.workspace_mode === "RepositoryDirectory") return null;

  // The branch name is kept in the database for branch operations even while detached, so showing
  // it would claim a checkout that is not there — the same call `WorktreeCard` makes.
  const branch = worktree?.detached_at
    ? `detached at ${worktree.detached_at}`
    : (worktree?.branch_name ?? task.workspace_branch ?? null);
  const label = branch
    ? shortBranchName(branch)
    : task.workspace_mode === "ReuseWorkspace"
      ? "workspace"
      : "worktree";

  const content = (
    <>
      <GitBranch className="w-2.5 h-2.5 shrink-0" />
      <span className="truncate">{label}</span>
    </>
  );
  const className = cn(
    "flex items-center gap-0.5 text-[9.5px] min-w-0 max-w-full",
    // Pending rather than present: the name is decided, the checkout is not.
    worktree ? "text-secondary" : "text-muted-foreground",
  );

  // Only a worktree the Worktrees view can find is worth a click — it deep-links by database id,
  // which a worktree not yet written there does not have. The card itself opens the task
  // underneath, so the click has to be stopped before it does.
  const worktreeId = worktree?.id;
  const trigger =
    worktreeId != null ? (
      <button
        type="button"
        aria-label={`Open the worktree on ${branch}`}
        className={cn(className, "hover:text-foreground hover:underline")}
        onClick={(e) => {
          e.stopPropagation();
          navigate({ worktreeId: String(worktreeId) });
        }}
      >
        {content}
      </button>
    ) : (
      <span className={className}>{content}</span>
    );

  // Nothing to add when the label is the mode name: the tooltip would repeat the badge.
  if (!branch) return trigger;

  return (
    <Tooltip>
      <TooltipTrigger render={trigger} />
      <TooltipContent className="flex-col items-start gap-0.5 break-all">
        <div className="font-mono">{branch}</div>
        {worktree ? (
          <div className="font-mono opacity-70">
            {relativeWorktreePath(worktree.path, projectPath)}
          </div>
        ) : (
          <div className="opacity-70">Not created yet</div>
        )}
      </TooltipContent>
    </Tooltip>
  );
}

function TaskCardImpl({ task, index, dndGroup }: TaskCardProps) {
  const { projectId } = useKanban();
  const { setActiveTaskId } = useNavigationActions();
  const navigate = useNavigate();
  const { openReview, clearAuthRequired, clearPendingAuthRetry } = useBoardActions();
  const pendingAuthRetry = useBoardStore((s) => s.pendingAuthRetry);
  const authRequired = useAuthRequiredTask(String(task.id));
  // One value rather than four booleans: only one confirmation can be up, and independent flags
  // could describe a state the card has no rendering for. `abandon` guards deleting the worktree
  // and its branch; `archive` guards putting unmerged work out of sight (D36).
  const [dialog, setDialog] = useState<CardDialog>(null);
  const closeDialog = () => setDialog(null);
  const [proposalOpen, setProposalOpen] = useState(false);
  const [haltOpen, setHaltOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [profilesOpen, setProfilesOpen] = useState(false);
  // The board's, not the card's: one instance of `useExecuteTask` and one of each list query serve
  // every card, and the two dialogs `execute` drives are mounted once by the provider.
  const {
    execute: handleExecute,
    executingTaskId,
    canRefine,
    canPrepare,
    loopsHeldBack,
  } = useBoardActionsContext();
  const isExecuting = executingTaskId === task.id;
  const interruptTask = useInterruptTaskMutation();
  const sendToReview = useSendTaskToReviewMutation();
  const endSelfReview = useEndSelfReviewMutation();
  const archiveTask = useArchiveTaskMutation();
  const deleteWorktree = useDeleteWorktreeMutation();
  // Only read for the unmerged-archive confirmation below.
  const taskWorktree = useTaskWorktree(task.id);
  // Wider than the above: where the task works, including a workspace it was pinned to but has not
  // claimed yet. Read by the branch badge, which is not offering to delete anything.
  const taskWorkspace = useTaskWorkspace(task);
  const recoverSession = useRecoverTaskSessionMutation();
  const cancelSession = useCancelActiveSessionMutation();
  const resumeLoop = useResumeLoopMutation();
  const rerunChecks = useRerunLoopChecksMutation();
  const openGate = useOpenAgentGateMutation();
  const { data: bots } = useBotsQuery(task.bot_id ? task.project_id : null);
  const owner = bots?.find((bot) => bot.id === task.bot_id);
  // What the card says of a loop, of a task its agent's usage limit holds, of a queued loop the
  // waiting cap holds back, or of an automation's draft, in place of the phase line, with the
  // border that goes with it.
  const queued = queuedLine(task, loopsHeldBack);
  const stateLine = gateLine(task) ?? loopLine(task) ?? queued ?? draftLine(task);
  const taskKey = { projectId: task.project_id, taskId: task.id };
  // Not gated on InProgress: a task keeps its session into Review, which is what the Join button
  // there is for — while this was gated that button could never render. Everything below that
  // should stay InProgress-only carries its own check.
  const activeSession = useTaskSession(task.id);
  const activityInfo = useSessionActivity(activeSession?.session_id);

  // Fired from the footer and from the abandon confirmation, which offers it as the other way out
  // of a stuck run. Null means the backend found no changes and declined to move it. Confirm rather
  // than force silently: an empty review is the state the pipeline exists to avoid.
  const handleSendToReview = () =>
    sendToReview.mutate(
      { projectId: task.project_id, taskId: task.id },
      { onSuccess: (moved) => moved === null && setDialog("emptyReview") },
    );

  useEffect(() => {
    if (pendingAuthRetry !== task.id) return;
    clearPendingAuthRetry();
    if (startsOnItsOwn(task)) return;
    if (activeSession) {
      void discardFailedSpawn(activeSession.session_id);
    }
    void handleExecute(task, { canPickAgent: true });
  }, [pendingAuthRetry, task.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // A drag applies `ManualMove`, which parks the task — wiping the phase and orphaning the session
  // an agent is still working in. Gated on the agent rather than on the phase so a card left at a
  // gate, or one whose spawn failed, can still be moved: those are exactly the states a user needs
  // to drag out of.
  const agentIsWorking = task.phase_status === "Running" || task.phase_status === "Blocked";
  const isDraggable = (task.status === "Planning" || task.status === "Queue") && !agentIsWorking;

  const { ref, isDragging } = useSortable({
    id: task.id,
    index,
    type: "item",
    accept: ["item"],
    group: dndGroup ?? task.status,
    disabled: !isDraggable,
    collisionDetector: pointerIntersection,
  });

  // A card dropped somewhere it can be started is a card the scheduler could claim mid-gesture,
  // which would yank it out from under the pointer.
  useTaskHold(task.project_id, task.id, isDragging);

  const dragOccurredRef = useRef(false);
  useEffect(() => {
    if (isDragging) {
      dragOccurredRef.current = true;
    } else {
      const raf = requestAnimationFrame(() => {
        dragOccurredRef.current = false;
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [isDragging]);

  const hasOptions = task.priority !== "None" || task.workspace_mode !== "RepositoryDirectory";

  return (
    <>
      <div
        ref={ref}
        data-task-card={task.id}
        className={cn(
          "home-pane glass-volume rounded-[14px] px-3 py-[11px] mb-2 flex flex-col",
          stateLine?.ring ?? (task.phase_status && PHASE_STATUS_RING[task.phase_status]),
          isDragging && "opacity-30 border-dashed!",
          isDraggable && !isDragging ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
        )}
        onClick={(e) => {
          if (dragOccurredRef.current) {
            dragOccurredRef.current = false;
            return;
          }
          zoomCardToDialog(e.currentTarget, () => setActiveTaskId(task.id));
        }}
      >
        {/* Header: title + its bot, or its agent, right */}
        <div className="flex items-center justify-between mb-1.5">
          <div className="flex items-center gap-1">
            <span className="font-mono text-[10.5px] text-muted-foreground">
              {task.is_imported ? task.external_id : `task-${task.id}`}
            </span>
            {task.is_imported && task.external_url && (
              <ExternalIdLink externalId={task.external_id} url={task.external_url} />
            )}
            {task.run_mode === "Loop" && (
              <span className="flex items-center gap-0.5 rounded bg-accent/12 px-1 py-px text-[9px] font-semibold uppercase tracking-wide text-accent">
                <Repeat className="size-2.5" />
                Loop
              </span>
            )}
          </div>
          {owner ? (
            <BotAvatar bot={owner} size="xs" />
          ) : (
            task.agent_id && <AgentAvatar agentId={task.agent_id} />
          )}
        </div>

        {/* Title */}
        <p className="text-[13.5px] leading-[1.3] font-semibold tracking-[-0.015em] text-foreground line-clamp-2 mb-1.5">
          <InlineCode text={task.title} />
        </p>

        {/* Pipeline phase — persisted, so it renders with or without a live session */}
        {stateLine ? <StateLineView line={stateLine} /> : <PhaseLine task={task} />}
        {showsCheckBar(task) && <CheckBar task={task} />}

        {/* Activity line — InProgress with active session only */}
        {task.status === "InProgress" && activeSession && (
          <ActivityLine activityInfo={activityInfo} />
        )}

        {/* Tags */}
        {task.labels.length > 0 && (
          <div className="flex flex-wrap gap-1 mb-1">
            {task.labels.slice(0, 3).map((l) => (
              <span
                key={l}
                className="text-[10px] px-2 py-px rounded-full bg-foreground/6 text-muted-foreground"
              >
                {l}
              </span>
            ))}
            {task.labels.length > 3 && (
              <span className="text-[9.5px] text-muted-foreground">+{task.labels.length - 3}</span>
            )}
          </div>
        )}

        {/* Options: priority / workspace */}
        {hasOptions && (
          <div className="flex items-center gap-3 flex-wrap pt-1 border-t border-foreground/7 mb-1.5">
            <PriorityOpt priority={task.priority} />
            <WorkspaceOpt task={task} worktree={taskWorkspace} />
          </div>
        )}

        {/* Footer CTAs */}
        <FooterCTAs
          task={task}
          hasActiveSession={!!activeSession}
          isExecuting={isExecuting}
          startAnyway={queued !== null}
          canRefine={task.run_mode === "Loop" ? canPrepare : canRefine}
          isAuthRequired={!!authRequired}
          isRecovering={recoverSession.isPending}
          isSendingToReview={sendToReview.isPending}
          isEndingSelfReview={endSelfReview.isPending}
          actions={{
            // The one Execute the user presses themselves, and so the only one that asks whether
            // the host has room. The auth retries below are continuations of a start that already
            // passed that gate.
            onExecute: () =>
              void handleExecute(task, { respectCapacity: true, canPickAgent: true }),
            // A refinement, or a loop's preparation, is a conversation the user is having, so it
            // does not compete for a slot the way an implementation does and is not deferred.
            onRefine: () =>
              void handleExecute(task, {
                role: task.run_mode === "Loop" ? "Preparer" : "Refiner",
                canPickAgent: true,
              }),
            onOpenProposal: () => setProposalOpen(true),
            onOpenPlan: () => setPlanOpen(true),
            onOpenProfiles: () => setProfilesOpen(true),
            onStop: () => setDialog("abandon"),
            onJoin: () => navigate({ agentId: String(task.id) }),
            onReview: () => openReview(task.id),
            // The session goes first: cancelling is reported as an interrupted turn, which resolves
            // to no transition at all, so it cannot land on top of the gate this then opens.
            onEndSelfReview: () => {
              if (activeSession) {
                cancelSession.mutate({
                  sessionId: activeSession.session_id,
                  executionMode: activeSession.execution_mode,
                });
              }
              endSelfReview.mutate({ projectId: task.project_id, taskId: task.id });
            },
            // Every other completion is finished business. `LocalOnly` is the one that leaves
            // something behind, so archiving it silently would put unmerged work out of sight.
            onArchive: () =>
              task.completion === "LocalOnly"
                ? setDialog("archive")
                : archiveTask.mutate({ projectId: task.project_id, taskId: task.id }),
            onLogin: () => setDialog("auth"),
            onRecover: () => recoverSession.mutate({ taskId: task.id, projectId }),
            onSendToReview: handleSendToReview,
            onRetry: (role) => void handleExecute(task, { role, canPickAgent: true }),
            onTryNow: () =>
              task.gate &&
              openGate.mutate({ projectId: task.project_id, agentId: task.gate.agent_id }),
            loop: {
              onHalt: () => setHaltOpen(true),
              onResume: () => resumeLoop.mutate({ ...taskKey, note: null }),
              onRerunChecks: () => rerunChecks.mutate(taskKey),
            },
          }}
        />
      </div>
      <ProposalGate task={task} open={proposalOpen} onOpenChange={setProposalOpen} />
      <HaltLoopDialog task={task} open={haltOpen} onOpenChange={setHaltOpen} />
      <PlanGate
        task={task}
        open={planOpen}
        onOpenChange={setPlanOpen}
        // Explicitly the coder: `execute` routes a standing start through the planner when the
        // project has one, and approving a plan is the one case that must not.
        onApprove={() => void handleExecute(task, { role: "Coder", canPickAgent: true })}
        onReplan={(feedback) =>
          void handleExecute(task, { role: "Planner", feedback, canPickAgent: true })
        }
      />
      <TaskProfilesDialog
        task={task}
        projectId={projectId}
        open={profilesOpen}
        onOpenChange={setProfilesOpen}
      />
      <TaskCardDialogs
        task={task}
        dialog={dialog}
        onClose={closeDialog}
        authRequired={authRequired ?? null}
        sessionId={activeSession?.session_id ?? null}
        taskWorktree={taskWorktree}
        projectId={projectId}
        actions={{
          onAbandon: () => interruptTask.mutate({ projectId: task.project_id, taskId: task.id }),
          onArchive: () => archiveTask.mutate({ projectId: task.project_id, taskId: task.id }),
          onArchiveAndRemoveWorktree: (worktree) =>
            deleteWorktree.mutate(
              {
                projectId: projectId!,
                worktreePath: worktree.path,
                branchName: worktree.branch_name,
                worktreeId: worktree.id ?? null,
                deleteBranch: false,
              },
              {
                onSuccess: () =>
                  archiveTask.mutate({ projectId: task.project_id, taskId: task.id }),
              },
            ),
          onForceReview: () =>
            sendToReview.mutate({ projectId: task.project_id, taskId: task.id, force: true }),
          onSendToReview: handleSendToReview,
          onAuthSuccess: () => {
            // Clearing the store unmounts the modal on its own, but the card's own dialog value
            // has to be reset too — left at "auth", the next time this task needed credentials
            // the modal would already be open before anything asked for it.
            closeDialog();
            clearAuthRequired(String(task.id));
            // The prompt the agent never got to answer, replayed on the session that is still
            // there. With no session there is nothing to replay it on, so the task starts again.
            if (authRequired?.lastPrompt && activeSession) {
              void sendAcpPromptStructured(
                activeSession.session_id,
                authRequired.lastPrompt as Value,
              );
              navigate({ agentId: String(task.id) });
            } else if (!startsOnItsOwn(task)) {
              void handleExecute(task, { canPickAgent: true });
            }
          },
        }}
      />
    </>
  );
}

/**
 * Memoized because the board renders one of these per task and `tasks` is refetched whole.
 *
 * Worth it only now that the card holds no cross-card subscription of its own: while it mounted
 * the session list itself, every ten-second poll re-rendered every card from the inside and no
 * prop comparison could have stopped it.
 */
export const TaskCard = memo(TaskCardImpl);
