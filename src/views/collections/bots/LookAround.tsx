import { useState } from "react";
import { Eye, Link as LinkIcon, Pencil, Sparkles } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { toast } from "sonner";
import { Button } from "@/ui/button";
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
import {
  useAutomationRunsQuery,
  useRunAutomationMutation,
  useSaveAutomationMutation,
} from "@/services/automation.service";
import { useDismissSuggestionMutation, useStartSuggestionMutation } from "@/services/bot.service";
import { useNavigate } from "@/store/navigationStore";
import { formatElapsed, formatTimeOfDay, plural } from "@/lib/format-utils";
import { STATUS_LABELS } from "@/components/kanban/kanban-column/KanbanColumn";
import { CronEditor } from "../automations/cron/CronEditor";
import { describeNextRun, describeSchedule, localTimezone } from "../automations/schedule";
import { describeRunsOn } from "./BotEditorDialog";
import type { Automation, Bot, Suggestion, Task } from "@/types/bindings";

/** Every 4 hours from 08:00 to 20:00 on weekdays. */
export const LOOK_AROUND_CRON = "0 8-20/4 * * 1-5";

const BOX = "rounded-[10px] border border-foreground/7 bg-background/40";
const SECTION = "text-[11px] font-medium uppercase tracking-wide text-muted-foreground";

/**
 * A bot's look-around before it is first saved: off, on the proposed schedule, with no focus. The
 * daemon runs it on the bot's agent and model, read-only, whatever these say.
 */
export function newLookAround(bot: Bot): Automation {
  return {
    id: `look-around-${bot.id}`,
    project_path: "",
    next_due_at: null,
    name: `${bot.name} looks around`,
    prompt: "",
    agent_id: bot.agent_id,
    model: bot.model ?? null,
    permission_mode: null,
    effort: bot.effort ?? null,
    cron: LOOK_AROUND_CRON,
    timezone: localTimezone(),
    enabled: false,
    workspace: { mode: "repository" },
    webhook_enabled: false,
    webhook_overlap: "refuse",
    bot_id: bot.id,
    kind: "look_around",
  };
}

/** "Look around now": saves the look-around first if the bot has none yet, then runs it. */
export function useLookAroundNow(projectId: number, bot: Bot, lookAround: Automation | null) {
  const save = useSaveAutomationMutation();
  const run = useRunAutomationMutation();
  const { data: runs } = useAutomationRunsQuery(projectId);
  const running =
    lookAround != null &&
    (runs ?? []).some((r) => r.automation_id === lookAround.id && r.status === "running");
  return {
    busy: running || save.isPending || run.isPending,
    start: async () => {
      const automation =
        lookAround ?? (await save.mutateAsync({ projectId, automation: newLookAround(bot) }));
      run.mutate(
        { projectId, automationId: automation.id },
        { onSuccess: () => toast.success(`${bot.name} is looking around`) },
      );
    },
  };
}

/** The Look around box on the bot's Home rail: its switch, schedule, last run and focus. */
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
        <Eye className="size-3.5" />
        Look around
        <span className="ml-auto rounded bg-foreground/7 px-1.5 py-0.5 text-[10px] normal-case tracking-normal">
          read-only
        </span>
        <Switch
          size="sm"
          checked={on}
          disabled={save.isPending}
          aria-label={`Turn ${bot.name}'s look-around ${on ? "off" : "on"}`}
          onCheckedChange={(enabled) =>
            save.mutate({
              projectId,
              automation: { ...(lookAround ?? newLookAround(bot)), enabled },
            })
          }
        />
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
            Off. {bot.name} can look around on a schedule, read-only, and list what you could do
            next.
          </p>
        )}
        {lastLine && <Row label="Last" value={lastLine} />}
        {lookAround?.prompt.trim() && (
          <p className="border-t border-foreground/7 pt-1.5 text-[11px] text-muted-foreground">
            Focus: {lookAround.prompt}
          </p>
        )}
        <Button variant="outline" size="xs" className="mt-1 text-xs" onClick={onEdit}>
          <Pencil className="size-3" />
          Edit
        </Button>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2 text-[11px]">
      <span className="w-10 shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 flex-1">{value}</span>
    </div>
  );
}

/** Edit the look-around: on or off, its schedule and its focus. */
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
        <DialogTitle>Look around</DialogTitle>
        <DialogDescription>
          {bot.name} looks around on this schedule, read-only, and lists what you could do next.
          Each look-around replaces the open suggestions.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4 text-xs">
        <label className="flex items-center gap-2">
          <Switch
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
          from look-around at {formatTimeOfDay(newest.created_at)} · read-only
        </span>
      </div>
      <div className={`${BOX} divide-y divide-foreground/7`}>
        {suggestions.map((suggestion) => (
          <div key={suggestion.id} className="flex items-start gap-3 px-3 py-2.5 text-xs">
            <Sparkles className="mt-0.5 size-3.5 shrink-0 text-accent" />
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="font-medium">{suggestion.title}</div>
              <div className="text-muted-foreground">{suggestion.why}</div>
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
            <span className="min-w-0 flex-1 truncate">{task.title}</span>
            <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
              {STATUS_LABELS[task.status]}
            </span>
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
    </div>
  );
}
