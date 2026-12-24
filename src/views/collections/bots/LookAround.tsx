import { InlineCode } from "@/components/common/InlineCode";
import { useState } from "react";
import { Eye, Link as LinkIcon, Pencil, Play, Sparkles } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { toast } from "sonner";
import { Button } from "@/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/ui/tooltip";
import { Switch } from "@/ui/switch";
import { Textarea } from "@/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/ui/dialog";
import { useAutomationRunsQuery, useSaveAutomationMutation } from "@/services/automation.service";
import { useDismissSuggestionMutation, useStartSuggestionMutation } from "@/services/bot.service";
import { useNavigate } from "@/store/navigationStore";
import { describeNextRun, formatElapsed, formatTimeOfDay, plural } from "@/lib/format-utils";
import { STATUS_LABELS } from "@/components/kanban/kanban-column/KanbanColumn";
import { liveChip } from "@/components/kanban/task-card/phase-labels";
import { CronEditor } from "../automations/cron/CronEditor";
import { describeSchedule } from "../automations/schedule";
import { LOOK_AROUND_CRON, newLookAround, useLookAroundNow } from "@/hooks/useLookAroundNow";
import { describeRunsOn } from "./BotEditorDialog";
import type { Automation, Bot, Suggestion, Task } from "@/types/bindings";

const BOX = "rounded-[10px] border border-foreground/7 bg-background/40";
const SECTION = "text-[11px] font-medium uppercase tracking-wide text-muted-foreground";

/** The Patrol box on the bot's Home rail: Run now, its schedule, last run and focus, and its switch. */
export function LookAroundRail({
  bot,
  projectId,
  lookAround,
  suggestions,
  now,
  onEdit,
}: {
  bot: Bot;
  projectId: number;
  lookAround: Automation | null;
  suggestions: Suggestion[];
  now: number;
  onEdit: () => void;
}) {
  const save = useSaveAutomationMutation();
  const patrolNow = useLookAroundNow(projectId, bot, lookAround);
  const { data: runs } = useAutomationRunsQuery(projectId);
  const last = lookAround
    ? (runs ?? [])
        .filter((r) => r.automation_id === lookAround.id)
        .sort((a, b) => b.started_at.localeCompare(a.started_at))[0]
    : undefined;
  const on = lookAround?.enabled ?? false;

  const lastLine = (() => {
    if (!last) return null;
    if (last.status === "running") return `${formatTimeOfDay(last.started_at)} · running`;
    const parts = [formatTimeOfDay(last.started_at)];
    parts.push(
      last.status === "failed"
        ? "failed"
        : plural(suggestions.filter((s) => s.run_id === last.id).length, "suggestion"),
    );
    if (last.finished_at) {
      const seconds = Math.round(
        (new Date(last.finished_at).getTime() - new Date(last.started_at).getTime()) / 1000,
      );
      parts.push(formatElapsed(seconds));
    }
    return parts.join(" · ");
  })();

  return (
    <div className="space-y-1.5">
      <h4 className={`flex items-center gap-1.5 ${SECTION}`}>
        <Tooltip>
          <TooltipTrigger render={<span className="flex cursor-default items-center gap-1.5" />}>
            <Eye className="size-3.5" />
            Patrol
            <span className="rounded bg-foreground/7 px-1.5 py-0.5 text-[10px] normal-case tracking-normal">
              read-only
            </span>
          </TooltipTrigger>
          <TooltipContent className="max-w-72">
            On its schedule, {bot.name} looks over the project: pull requests, CI, issues and tasks.
            It changes nothing. What you could do next shows here as suggestions, which Start turns
            into a task. Each patrol replaces the open suggestions.
          </TooltipContent>
        </Tooltip>
        <Button
          variant="ghost"
          size="xs"
          className="ml-auto h-5 px-1.5 text-[11px] normal-case tracking-normal"
          disabled={patrolNow.busy}
          onClick={() => void patrolNow.start()}
        >
          <Play className="size-3" />
          Run now
        </Button>
      </h4>
      <div className={`${BOX} space-y-1 p-2.5 text-xs`}>
        {on && lookAround ? (
          <>
            <Row label="Every" value={describeSchedule(lookAround.cron)} />
            {lookAround.next_due_at && (
              <Row
                label="Next"
                value={describeNextRun(new Date(lookAround.next_due_at), new Date(now))}
              />
            )}
          </>
        ) : (
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {bot.name} can patrol the project on a schedule, read-only, and list what you could do
            next.
          </p>
        )}
        {lastLine && <Row label="Last" value={lastLine} />}
        {lookAround?.prompt.trim() && (
          <p className="border-t border-foreground/7 pt-1.5 text-[11px] text-muted-foreground">
            Focus: {lookAround.prompt}
          </p>
        )}
        <div className="flex items-center gap-1.5 pt-1">
          <Button variant="outline" size="xs" className="text-xs" onClick={onEdit}>
            <Pencil className="size-3" />
            Edit
          </Button>
          <Switch
            size="sm"
            className="ml-auto data-unchecked:bg-muted data-unchecked:border-border/50"
            checked={on}
            disabled={save.isPending}
            aria-label={`Turn ${bot.name}'s patrol ${on ? "off" : "on"}`}
            onCheckedChange={(enabled) =>
              save.mutate({
                projectId,
                automation: { ...(lookAround ?? newLookAround(bot)), enabled },
              })
            }
          />
        </div>
      </div>
    </div>
  );
}

export function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2 text-[11px]">
      <span className="w-10 shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 flex-1">{value}</span>
    </div>
  );
}

/** Edit the patrol: on or off, its schedule and its focus. */
export function LookAroundDialog({
  open,
  onOpenChange,
  bot,
  projectId,
  lookAround,
  agents,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bot: Bot;
  projectId: number;
  lookAround: Automation | null;
  agents: Array<{ id: string; name: string }>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
        {/* Remounted on each open, so a cancelled edit does not come back. */}
        {open && (
          <LookAroundForm
            bot={bot}
            projectId={projectId}
            // A first edit is turned on: opening it means the user wants one.
            initial={lookAround ?? { ...newLookAround(bot), enabled: true }}
            agents={agents}
            onDone={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function LookAroundForm({
  bot,
  projectId,
  initial,
  agents,
  onDone,
}: {
  bot: Bot;
  projectId: number;
  initial: Automation;
  agents: Array<{ id: string; name: string }>;
  onDone: () => void;
}) {
  const save = useSaveAutomationMutation();
  const [draft, setDraft] = useState(initial);
  const runsOn = describeRunsOn({ ...bot, permission_mode: null }, agents);
  return (
    <>
      <DialogHeader>
        <DialogTitle>Patrol</DialogTitle>
        <DialogDescription>
          {bot.name} patrols on this schedule, read-only, and lists what you could do next. Each
          patrol replaces the open suggestions.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4 text-xs">
        <label className="flex items-center gap-2">
          <Switch
            className="data-unchecked:bg-muted data-unchecked:border-border/50"
            checked={draft.enabled}
            onCheckedChange={(enabled) => setDraft({ ...draft, enabled })}
          />
          On
        </label>
        <div className="space-y-1.5">
          <div className="font-medium">Every</div>
          <CronEditor
            projectId={projectId}
            cron={draft.cron ?? LOOK_AROUND_CRON}
            timezone={draft.timezone}
            onChange={(cron) => setDraft({ ...draft, cron })}
          />
        </div>
        <div className="space-y-1.5">
          <div className="font-medium">Focus</div>
          <Textarea
            value={draft.prompt}
            placeholder="Failing checks on my pull requests, issues labelled bug"
            rows={3}
            onChange={(e) => setDraft({ ...draft, prompt: e.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <div className="font-medium">Runs as</div>
          <div className={`${BOX} flex gap-2 p-2.5 text-muted-foreground`}>
            <Eye className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {bot.name}'s agent, {runsOn}. Reads, searches and read-only gh and git commands;
              everything else is refused.
            </span>
          </div>
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" size="sm" className="text-xs" onClick={onDone}>
          Cancel
        </Button>
        <Button
          size="sm"
          className="text-xs"
          disabled={save.isPending}
          onClick={() =>
            save.mutate(
              { projectId, automation: { ...draft, prompt: draft.prompt.trim() } },
              { onSuccess: onDone },
            )
          }
        >
          Save
        </Button>
      </DialogFooter>
    </>
  );
}

/** The bot's open suggestions on its Home, each started as a task or dismissed. */
export function SuggestionsSection({
  projectId,
  suggestions,
}: {
  projectId: number;
  suggestions: Suggestion[];
}) {
  const start = useStartSuggestionMutation();
  const dismiss = useDismissSuggestionMutation();
  const navigate = useNavigate();
  if (suggestions.length === 0) return null;
  const newest = suggestions[0];
  return (
    <div className="mb-5 space-y-2">
      <div className={`flex items-center ${SECTION}`}>
        Suggestions <span className="ml-1 font-normal">{suggestions.length}</span>
        <span className="ml-auto font-normal normal-case tracking-normal">
          from patrol at {formatTimeOfDay(newest.created_at)} · read-only
        </span>
      </div>
      <div className={`${BOX} divide-y divide-foreground/7`}>
        {suggestions.map((suggestion) => (
          <div key={suggestion.id} className="flex items-start gap-3 px-3 py-2.5 text-xs">
            <Sparkles className="mt-0.5 size-3.5 shrink-0 text-accent" />
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="font-medium">
                <InlineCode text={suggestion.title} />
              </div>
              <div className="text-muted-foreground">
                <InlineCode text={suggestion.why} />
              </div>
              {suggestion.link && <SuggestionLink link={suggestion.link} />}
            </div>
            <div className="flex shrink-0 gap-1">
              <Button
                size="xs"
                className="text-xs"
                disabled={start.isPending}
                onClick={() =>
                  start.mutate(
                    { projectId, suggestionId: suggestion.id },
                    {
                      onSuccess: (taskId) =>
                        toast.success(`Queued "${suggestion.title}"`, {
                          action: { label: "Open", onClick: () => navigate({ taskId }) },
                        }),
                    },
                  )
                }
              >
                Start
              </Button>
              <Button
                variant="ghost"
                size="xs"
                className="text-xs"
                disabled={dismiss.isPending}
                onClick={() => dismiss.mutate({ projectId, suggestionId: suggestion.id })}
              >
                Dismiss
              </Button>
            </div>
          </div>
        ))}
      </div>
      <p className="text-[11px] text-muted-foreground">
        Start queues a task with the suggestion as its prompt. A dismissed suggestion is never
        offered again.
      </p>
    </div>
  );
}

/** A link opens in the browser; anything else (a branch, an issue number) is shown as it is. */
function SuggestionLink({ link }: { link: string }) {
  const content = (
    <>
      <LinkIcon className="size-3" />
      <span className="truncate">{link}</span>
    </>
  );
  if (!/^https?:\/\//.test(link))
    return <div className="flex items-center gap-1 text-muted-foreground">{content}</div>;
  return (
    <button
      type="button"
      onClick={() => void openUrl(link)}
      className="flex max-w-full cursor-pointer items-center gap-1 text-accent hover:underline"
    >
      {content}
    </button>
  );
}

/** The tasks the bot's suggestions became, on its Home. */
export function StartedTasksSection({ bot, tasks }: { bot: Bot; tasks: Task[] }) {
  const navigate = useNavigate();
  if (tasks.length === 0) return null;
  const open = tasks.filter((t) => t.status !== "Done" && t.status !== "Cancelled").length;
  return (
    <div className="mb-5 space-y-2">
      <div className={SECTION}>
        Tasks {bot.name} started <span className="font-normal">{open} open</span>
      </div>
      <div className={`${BOX} divide-y divide-foreground/7`}>
        {tasks.map((task) => (
          <div key={task.id} className="flex items-center gap-3 px-3 py-2 text-xs">
            <span className="font-mono text-[11px] text-muted-foreground">task-{task.id}</span>
            <span className="min-w-0 flex-1 truncate">
              <InlineCode text={task.title} />
            </span>
            <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
              {STATUS_LABELS[task.status]}
            </span>
            <LiveChip task={task} />
            <Button
              variant="outline"
              size="xs"
              className="text-xs"
              onClick={() => navigate({ taskId: task.id })}
            >
              Open
            </Button>
          </div>
        ))}
      </div>
      <p className="text-[11px] text-muted-foreground">
        When one of these reaches Review or Done, or stops, {bot.name} is woken with the outcome.
      </p>
    </div>
  );
}

/** Where a task stands, beside its column. */
export function LiveChip({ task }: { task: Parameters<typeof liveChip>[0] }) {
  const chip = liveChip(task);
  if (!chip) return null;
  return (
    <span className={`shrink-0 rounded bg-foreground/7 px-1.5 py-0.5 text-[10px] ${chip.tone}`}>
      {chip.label}
    </span>
  );
}
