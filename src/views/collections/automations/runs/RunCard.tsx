import {
  AtSign,
  BellRing,
  CalendarClock,
  CornerDownRight,
  FolderGit2,
  MessageCircleQuestion,
  Play,
  Reply,
  Trash2,
  Webhook,
} from "lucide-react";
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import { Button } from "@/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/ui/tooltip";
import { cn } from "@/lib/utils";
import { formatTimeOfDay, relativeAge } from "@/lib/format-utils";
import { useOpenAgentGateMutation } from "@/services/loop.service";
import { useSelectedProject } from "@/store/projectStore";
import { TRIGGER_LABEL, keptWorkspace, runDuration, waitDuration, type RunEntry } from "./runs";
import type { RunTrigger, WebhookDelivery } from "@/types/bindings";
import { OUTCOME } from "./deliveries";

function Hint({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="flex shrink-0 items-center" />}>
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** How the run was started, as an icon: in the spot where the time goes, words read as a time. */
const TRIGGER_ICON: Record<RunTrigger, typeof Play> = {
  schedule: CalendarClock,
  manual: Play,
  webhook: Webhook,
  answer: MessageCircleQuestion,
  wake: BellRing,
  handoff: AtSign,
  reply: Reply,
};

/** Open the agent's usage-limit gate now, so this run and every other waiting on it start. */
export function TryNow({ agentId }: { agentId: string | null | undefined }) {
  const projectId = useSelectedProject()?.id;
  const open = useOpenAgentGateMutation();
  if (projectId == null || !agentId) return null;
  return (
    <Button
      variant="ghost"
      size="xs"
      disabled={open.isPending}
      onClick={(event: MouseEvent) => {
        event.stopPropagation();
        open.mutate({ projectId, agentId });
      }}
      className="h-5 shrink-0 border border-accent px-1.5 text-[10px] text-accent hover:bg-accent/10 hover:text-accent"
    >
      Try now
    </Button>
  );
}

export function TriggerIcon({ trigger }: { trigger: RunTrigger }) {
  const Icon = TRIGGER_ICON[trigger];
  return (
    <Hint label={TRIGGER_LABEL[trigger]}>
      <Icon className="size-3" />
    </Hint>
  );
}

function StartedAgo({ iso, now }: { iso: string; now: number }) {
  return (
    <Hint label={new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}>
      {relativeAge(iso, now)} ago
    </Hint>
  );
}

/** What happened, in one line: the wait, the time it took, or why it failed. */
function Outcome({ entry, now }: { entry: RunEntry; now: number }) {
  const { run, state } = entry;
  if (state === "awaiting") {
    return (
      <span className="min-w-0 flex-1 truncate text-amber-600">
        waiting on you for {waitDuration(entry, now)}
      </span>
    );
  }
  if (state === "gated") {
    return (
      <span
        className="min-w-0 flex-1 truncate text-accent"
        title="Its agent's usage limit is spent. The run starts when it resets."
      >
        {run.gated_until
          ? `waits until ${formatTimeOfDay(run.gated_until)}`
          : "waits for its agent"}
      </span>
    );
  }
  if (state === "running") {
    return (
      <span className="min-w-0 flex-1 truncate text-emerald-600">
        {entry.live ? `running for ${runDuration(run, now)}` : "starting"}
      </span>
    );
  }
  if (state === "failed") {
    return (
      <span className="min-w-0 flex-1 truncate text-destructive">{run.error ?? "Failed"}</span>
    );
  }
  return (
    <span className="min-w-0 flex-1 truncate text-muted-foreground">
      took {runDuration(run, now)}
    </span>
  );
}

/**
 * One firing of an automation.
 *
 * A finished run is read, not joined: clicking it opens its result, and the session is one more
 * click away in there. A run still going is the opposite, since what it needs is somebody in the
 * session, so its card carries Join, or Answer when it is blocked on a question.
 *
 * `row` is the automation's own list, where the name is already known and there is width to lay
 * the details out as columns. `card` is Recent runs, narrow, where the name is the headline.
 */
export function RunCard({
  entry,
  layout,
  now,
  onJoin,
  onShow,
  onDelete,
}: {
  entry: RunEntry;
  layout: "row" | "card";
  now: number;
  /** Go into the live session this run is happening in. */
  onJoin: () => void;
  /** Open the finished run's result. */
  onShow: () => void;
  /** Forget this run, and remove its worktree and branch if they are still there. */
  onDelete: () => void;
}) {
  const { run, state } = entry;
  const live = state === "running" || state === "awaiting";
  const gated = state === "gated";
  const kept = keptWorkspace(run);

  const action = gated ? (
    <TryNow agentId={run.agent_id} />
  ) : live ? (
    entry.live && (
      <Button
        variant="ghost"
        size="xs"
        onClick={onJoin}
        className={cn(
          "h-5 shrink-0 gap-1 border px-1.5 text-[10px]",
          state === "awaiting"
            ? "border-amber-500 text-amber-600 hover:bg-amber-500/10 hover:text-amber-600"
            : "border-accent text-accent hover:bg-accent/10 hover:text-accent",
        )}
      >
        {state === "awaiting" ? (
          <MessageCircleQuestion className="size-2.5" />
        ) : (
          <CornerDownRight className="size-2.5" />
        )}
        {state === "awaiting" ? "Answer" : "Join"}
      </Button>
    )
  ) : (
    <>
      {kept && (
        <Hint label="This run's workspace was kept. Open the run for details.">
          <FolderGit2 className="size-3 text-warning" />
        </Hint>
      )}
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              onClick={(event: MouseEvent) => {
                event.stopPropagation();
                onDelete();
              }}
              aria-label="Delete this run"
              className="size-4 shrink-0 text-muted-foreground hover:text-destructive"
            />
          }
        >
          <Trash2 className="size-2.5" />
        </TooltipTrigger>
        <TooltipContent>
          {run.worktree_path ? "Delete this run, its worktree and its branch" : "Delete this run"}
        </TooltipContent>
      </Tooltip>
    </>
  );

  // Only a finished run opens anything; a live one's way in is its button.
  const showable = !live && !gated;
  const interactive = showable
    ? {
        role: "button" as const,
        tabIndex: 0,
        onClick: onShow,
        onKeyDown: (event: KeyboardEvent) => {
          if (
            event.target === event.currentTarget &&
            (event.key === "Enter" || event.key === " ")
          ) {
            event.preventDefault();
            onShow();
          }
        },
      }
    : {};

  if (layout === "row") {
    return (
      <div
        {...interactive}
        className={cn(
          "flex h-7 items-center gap-2 px-2 text-[11px]",
          state === "awaiting" && "bg-amber-500/5",
          state === "failed" && "bg-destructive/5",
          showable && "cursor-pointer hover:bg-foreground/7",
        )}
      >
        <span className="w-8 shrink-0 font-mono text-muted-foreground/70">
          {run.ordinal != null ? `#${run.ordinal}` : ""}
        </span>
        <span className="w-16 shrink-0 text-muted-foreground">
          <StartedAgo iso={run.started_at} now={now} />
        </span>
        <span className="text-muted-foreground">
          <TriggerIcon trigger={run.trigger} />
        </span>
        <Outcome entry={entry} now={now} />
        {action}
      </div>
    );
  }

  return (
    <div
      {...interactive}
      className={cn(
        "glass-tile rounded-[14px] px-3 py-2",
        state === "awaiting" && "border-amber-500/40!",
        state === "failed" && "border-destructive/30!",
        showable && "cursor-pointer",
      )}
    >
      <div className="flex items-center gap-1.5 text-[11px]">
        <span className="min-w-0 flex-1 truncate font-medium">{run.automation_name}</span>
        {run.ordinal != null && (
          <span className="shrink-0 font-mono text-muted-foreground/60">#{run.ordinal}</span>
        )}
      </div>
      <div className="mt-0.5 flex min-h-5 items-center gap-1.5 text-[10px]">
        <span className="text-muted-foreground">
          <TriggerIcon trigger={run.trigger} />
        </span>
        {!live && (
          <span className="shrink-0 text-muted-foreground">
            <StartedAgo iso={run.started_at} now={now} />
          </span>
        )}
        <Outcome entry={entry} now={now} />
        {action}
      </div>
    </div>
  );
}

/**
 * A webhook delivery that started no run, in an automation's own history.
 *
 * Laid out on the run row's columns so the two read as one list, with the number column left
 * empty: there is no run to number. Kept out of the project-wide history, which is about runs.
 */
export function DeliveryRow({ delivery, now }: { delivery: WebhookDelivery; now: number }) {
  const outcome = OUTCOME[delivery.outcome];
  return (
    <div className="flex h-7 items-center gap-2 px-2 text-[11px]">
      <span className="w-8 shrink-0" />
      <span className="w-16 shrink-0 text-muted-foreground">
        <StartedAgo iso={delivery.received_at} now={now} />
      </span>
      <span className="text-muted-foreground">
        <TriggerIcon trigger="webhook" />
      </span>
      <span className={cn("shrink-0", outcome.tone)}>{outcome.label}</span>
      <span className="shrink-0 font-mono text-muted-foreground/70">{delivery.status}</span>
      {delivery.detail && (
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{delivery.detail}</span>
      )}
    </div>
  );
}
