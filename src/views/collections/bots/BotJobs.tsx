import { useState } from "react";
import {
  BellRing,
  Brain,
  ChevronRight,
  Clock,
  Cog,
  CornerDownRight,
  Ellipsis,
  Eye,
  MessageCircleQuestion,
  Pencil,
  Play,
  Plus,
  Trash2,
  Webhook,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/ui/button";
import { Switch } from "@/ui/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/ui/dropdown-menu";
import {
  useAutomationRunEvents,
  useAutomationsQuery,
  useDeleteAutomationMutation,
  useDeleteAutomationRunMutation,
  useRunAutomationMutation,
  useSaveAutomationMutation,
} from "@/services/automation.service";
import { useAgentDiscoveryQuery } from "@/services/execution.service";
import { useWorktreesQuery } from "@/services/worktree.service";
import { useNow } from "@/hooks/useNow";
import { botRunName } from "@/hooks/useLookAroundNow";
import { describeNextRun, formatTimeOfDay, localTimezone } from "@/lib/format-utils";
import { AutomationEditorDialog } from "../automations/AutomationEditorDialog";
import { WebhookCreatedDialog } from "../automations/WebhookSection";
import { describeSchedule } from "../automations/schedule";
import { RunCard, TryNow } from "../automations/runs/RunCard";
import { RunDialog } from "../automations/runs/RunDialog";
import { useOpenRun, useRunEntries } from "../automations/runs/useRunEntries";
import {
  dayOf,
  runDuration,
  waitDuration,
  type RunEntry,
  type RunState,
} from "../automations/runs/runs";
import type { Automation, Bot, ConnectionKey } from "@/types/bindings";

const BOX = "rounded-[10px] border border-foreground/7 bg-background/40";
const SECTION = "text-[11px] font-medium uppercase tracking-wide text-muted-foreground";

/** What a new job of the bot starts from: the bot, and its agent settings. */
function seedFor(bot: Bot): Partial<Automation> {
  return {
    bot_id: bot.id,
    agent_id: bot.agent_id,
    model: bot.model ?? null,
    effort: bot.effort ?? null,
    permission_mode: bot.permission_mode ?? null,
  };
}

/** What a run of the bot was: one of its jobs, or its own upkeep. */
function runKind(bot: Bot, automationId: string): string {
  if (automationId === `look-around-${bot.id}`) return "Patrol";
  if (automationId === `memory-tidy-${bot.id}`) return "Tidy-up";
  if (automationId === `wake-${bot.id}`) return "Wake";
  return "Job";
}

/** The project's runs, newest first, and the dialog a finished one opens in. */
function useRunCards(projectId: number, connection: ConnectionKey) {
  useAutomationRunEvents(projectId);
  const entries = useRunEntries(projectId);
  const { open, loading } = useOpenRun(projectId, connection);
  const { data: discovery } = useAgentDiscoveryQuery(connection);
  const deleteRun = useDeleteAutomationRunMutation();
  const [shownId, setShownId] = useState<string | null>(null);
  const live = entries.some((e) => e.state === "running" || e.state === "awaiting");
  const now = useNow(live ? 1_000 : 30_000);
  const shown = entries.find((entry) => entry.run.id === shownId) ?? null;
  const onDelete = (entry: RunEntry) => deleteRun.mutate({ projectId, runId: entry.run.id });

  const card = (entry: RunEntry) => (
    <RunCard
      entry={entry}
      layout="row"
      now={now}
      onJoin={() => void open(entry)}
      onShow={() => setShownId(entry.run.id)}
      onDelete={() => onDelete(entry)}
    />
  );
  const dialog = (
    <RunDialog
      entry={shown}
      agentName={(id) => discovery?.agents.find((agent) => agent.id === id)?.name ?? id}
      now={now}
      opening={shown !== null && loading === shown.run.id}
      onOpenChange={(isOpen) => !isOpen && setShownId(null)}
      onOpenSession={(entry) => {
        void open(entry);
        setShownId(null);
      }}
      onDelete={onDelete}
    />
  );
  const join = (entry: RunEntry) => void open(entry);
  const show = (entry: RunEntry) => setShownId(entry.run.id);
  return { entries, card, dialog, now, join, show, remove: onDelete };
}

/** The bot's runs, newest first, and the dialog a finished one opens in. */
function useBotRuns(bot: Bot, projectId: number, connection: ConnectionKey) {
  const cards = useRunCards(projectId, connection);
  return { ...cards, entries: cards.entries.filter((entry) => entry.run.bot_id === bot.id) };
}

const KIND_ICON = { Patrol: Eye, "Tidy-up": Brain, Wake: BellRing, Job: Clock };

const TEXT: Record<RunState, string> = {
  running: "text-accent",
  gated: "text-accent",
  awaiting: "text-amber-600",
  succeeded: "text-emerald-600",
  failed: "text-destructive",
};

/** The first line of what the agent wrote last, without its markdown lead-in. */
function firstLine(text: string | null | undefined): string {
  return (text ?? "")
    .trim()
    .split("\n")[0]
    .replace(/^[#>*\-\s]+/, "")
    .replace(/:$/, "");
}

/** When an earlier run started: its day and time, as `14 Dec 19:28`. */
function shortDateTime(iso: string): string {
  const at = new Date(iso);
  return `${at.toLocaleDateString([], { day: "numeric", month: "short" })} ${formatTimeOfDay(iso)}`;
}

/** What came of a run, in one line under its name. */
function outcomeOf(entry: RunEntry, now: number): string {
  const { run, state } = entry;
  const said = firstLine(run.result);
  if (state === "awaiting")
    return said ? `Needs you: ${said}` : `Needs you for ${waitDuration(entry, now)}`;
  if (state === "running") return entry.live ? `Running · ${runDuration(run, now)}` : "Starting";
  if (state === "gated")
    return run.gated_until
      ? `Waits until ${formatTimeOfDay(run.gated_until)}`
      : "Waits for its agent";
  if (state === "failed") return run.error ? `Failed: ${run.error}` : "Failed";
  return [said, runDuration(run, now)].filter(Boolean).join(" · ");
}

/** A run's kind icon, coloured by its state, then its name over what came of it. */
function RunTileBody({ bot, entry, now }: { bot: Bot; entry: RunEntry; now: number }) {
  const Icon = KIND_ICON[runKind(bot, entry.run.automation_id) as keyof typeof KIND_ICON];
  const { state } = entry;
  return (
    <>
      <span
        className={cn(
          "grid size-7 shrink-0 place-items-center rounded-md bg-current/10",
          TEXT[state],
        )}
      >
        <Icon className={cn("size-3.5", state === "running" && "animate-pulse")} />
      </span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block truncate text-xs font-medium">
          {botRunName(bot, entry.run)}
          {entry.run.ordinal != null && ` #${entry.run.ordinal}`}
        </span>
        <span
          className={cn(
            "block truncate text-[11px]",
            state === "succeeded" ? "text-muted-foreground" : TEXT[state],
          )}
        >
          {outcomeOf(entry, now)}
        </span>
      </span>
    </>
  );
}

/**
 * Every run of the bot, its jobs and its upkeep, newest first: on its page's Home as rows, and in
 * its Home chat's Bot tab, where what is going or waits on you is pinned on top, then today's runs,
 * then every earlier run folded under one heading that can clear them all.
 */
export function BotRuns({
  bot,
  projectId,
  connection,
  stacked = false,
}: {
  bot: Bot;
  projectId: number;
  connection: ConnectionKey;
  stacked?: boolean;
}) {
  const { entries, card, dialog, now, join, show, remove } = useBotRuns(bot, projectId, connection);
  const [all, setAll] = useState(false);
  const [earlierOpen, setEarlierOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  if (entries.length === 0) return null;
  const pinned = stacked
    ? entries.filter((e) => e.state !== "succeeded" && e.state !== "failed")
    : [];
  const rest = stacked ? entries.filter((e) => !pinned.includes(e)) : entries;
  const shown = all ? rest : rest.slice(0, 10);
  const more = rest.length > shown.length && (
    <button
      type="button"
      onClick={() => setAll(true)}
      className="text-[11px] text-muted-foreground hover:text-foreground"
    >
      Show {rest.length - shown.length} older
    </button>
  );
  const heading = (
    <div className={SECTION}>
      Runs <span className="font-normal">{entries.length}</span>
    </div>
  );

  if (stacked) {
    const today = rest.filter((e) => dayOf(e.run, new Date(now)) === "Today");
    const earlier = rest.filter((e) => !today.includes(e));
    const earlierShown = all ? earlier : earlier.slice(0, 10);
    const rows = (list: RunEntry[], when: (iso: string) => string) => (
      <div className={`${BOX} divide-y divide-foreground/7 overflow-hidden`}>
        {list.map((entry) => (
          <button
            key={entry.run.id}
            type="button"
            onClick={() => show(entry)}
            className="flex w-full items-center gap-2 px-2 py-1.5 hover:bg-foreground/5"
          >
            <RunTileBody bot={bot} entry={entry} now={now} />
            <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
              {when(entry.run.started_at)}
            </span>
          </button>
        ))}
      </div>
    );
    return (
      <div className="space-y-2 pt-3">
        {heading}
        {pinned.length > 0 && (
          <div
            className={cn(
              "space-y-2 rounded-[10px] border p-2",
              pinned.some((e) => e.state === "awaiting")
                ? "border-amber-500/40 bg-amber-500/5"
                : "border-accent/30 bg-accent/5",
            )}
          >
            {pinned.map((entry) => (
              <div key={entry.run.id} className="flex items-center gap-2">
                <RunTileBody bot={bot} entry={entry} now={now} />
                {entry.state === "gated" ? (
                  <TryNow agentId={entry.run.agent_id} />
                ) : (
                  entry.live && (
                    <Button
                      size="xs"
                      variant={entry.state === "awaiting" ? "default" : "outline"}
                      className="h-6 shrink-0 gap-1 text-[11px]"
                      onClick={() => join(entry)}
                    >
                      {entry.state === "awaiting" ? (
                        <MessageCircleQuestion className="size-3" />
                      ) : (
                        <CornerDownRight className="size-3" />
                      )}
                      {entry.state === "awaiting" ? "Answer" : "Join"}
                    </Button>
                  )
                )}
              </div>
            ))}
          </div>
        )}
        {today.length > 0 && (
          <div className="space-y-1.5">
            <div className="pt-1 text-[11px] font-medium text-muted-foreground">Today</div>
            {rows(today, formatTimeOfDay)}
          </div>
        )}
        {earlier.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center pt-1">
              <button
                type="button"
                onClick={() => setEarlierOpen(!earlierOpen)}
                className="flex flex-1 items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
              >
                <ChevronRight
                  className={cn("size-3 transition-transform", earlierOpen && "rotate-90")}
                />
                Earlier <span className="font-normal">{earlier.length}</span>
              </button>
              <button
                type="button"
                onClick={() => setClearing(true)}
                className="text-[11px] text-muted-foreground hover:text-destructive"
              >
                Clear all
              </button>
            </div>
            {earlierOpen && rows(earlierShown, shortDateTime)}
            {earlierOpen && earlier.length > earlierShown.length && (
              <button
                type="button"
                onClick={() => setAll(true)}
                className="text-[11px] text-muted-foreground hover:text-foreground"
              >
                Show {earlier.length - earlierShown.length} older
              </button>
            )}
          </div>
        )}
        <AlertDialog open={clearing} onOpenChange={setClearing}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Clear {earlier.length} earlier runs?</AlertDialogTitle>
              <AlertDialogDescription>
                Every run of {bot.name} before today goes, with any worktree and branch it kept.
                This cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={() => earlier.forEach(remove)}>
                Clear all
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        {dialog}
      </div>
    );
  }

  return (
    <div className="space-y-2 pt-3">
      {heading}
      <div className={`${BOX} divide-y divide-foreground/7 overflow-hidden`}>
        {shown.map((entry) => (
          <div key={entry.run.id} className="flex items-center gap-2 pl-3">
            <span className="w-20 shrink-0 rounded bg-foreground/7 px-1.5 py-0.5 text-center text-[10px] text-muted-foreground">
              {runKind(bot, entry.run.automation_id)}
            </span>
            <span className="w-48 shrink-0 truncate text-xs">{botRunName(bot, entry.run)}</span>
            <div className="min-w-0 flex-1">{card(entry)}</div>
          </div>
        ))}
      </div>
      {more}
      {dialog}
    </div>
  );
}

/** The Jobs tab: one card per job, with its last run. The history is on Home. */
export function BotJobsTab({
  bot,
  projectId,
  projectPath,
  connection,
  editorOpen,
  onEditorOpenChange,
  editing,
  onEdit,
  onNew,
}: {
  bot: Bot;
  projectId: number;
  projectPath: string;
  connection: ConnectionKey;
  editorOpen: boolean;
  onEditorOpenChange: (open: boolean) => void;
  /** The job the editor is open on, or null when it is creating one. */
  editing: Automation | null;
  onEdit: (job: Automation) => void;
  onNew: () => void;
}) {
  const { data: list } = useAutomationsQuery(projectId);
  const jobs = (list?.automations ?? []).filter((a) => a.bot_id === bot.id);
  const { entries, card, dialog, now } = useBotRuns(bot, projectId, connection);
  const { data: discovery } = useAgentDiscoveryQuery(connection);
  const { data: worktrees } = useWorktreesQuery(projectId, projectPath);
  const save = useSaveAutomationMutation();
  const run = useRunAutomationMutation();
  const remove = useDeleteAutomationMutation();
  const [webhookCreated, setWebhookCreated] = useState<Automation | null>(null);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
      <div className="flex items-center">
        <span className={`flex-1 ${SECTION}`}>
          Jobs <span className="font-normal">{jobs.length}</span>
        </span>
        <Button size="sm" variant="outline" className="text-xs" onClick={onNew}>
          <Plus className="size-3" />
          New job
        </Button>
      </div>
      {jobs.length === 0 && (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 pb-16 text-center">
          <Cog className="size-8 text-muted-foreground/40" />
          <p className="text-sm font-medium">No jobs for {bot.name} yet</p>
          <p className="max-w-md text-xs leading-relaxed text-muted-foreground">
            A job is work {bot.name} does on its own, on a schedule or from a webhook. Each run
            opens with its soul and memory, and shows on Home.
          </p>
        </div>
      )}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(22rem,1fr))] gap-3">
        {jobs.map((job) => {
          const hasTrigger = job.cron != null || job.webhook_enabled;
          const last = entries.find((entry) => entry.run.automation_id === job.id);
          return (
            <div key={job.id} className={`${BOX} space-y-1.5 px-3.5 py-3`}>
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{job.name}</span>
                <Switch
                  checked={job.enabled && hasTrigger}
                  disabled={!hasTrigger}
                  onCheckedChange={(enabled) =>
                    save.mutate({ projectId, automation: { ...job, enabled } })
                  }
                  aria-label={`Turn ${job.name} on`}
                  className="shrink-0 data-unchecked:border-border/50 data-unchecked:bg-muted"
                />
                <DropdownMenu>
                  <DropdownMenuTrigger
                    aria-label={`More actions for ${job.name}`}
                    render={
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7 shrink-0 text-muted-foreground"
                      />
                    }
                  >
                    <Ellipsis className="size-4" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-auto whitespace-nowrap">
                    <DropdownMenuItem
                      variant="destructive"
                      className="text-xs"
                      onClick={() =>
                        remove.mutate(
                          { projectId, automationId: job.id },
                          { onSuccess: () => toast.success(`Deleted “${job.name}”`) },
                        )
                      }
                    >
                      <Trash2 className="size-3.5" />
                      Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                {job.webhook_enabled ? (
                  <span className="flex items-center gap-1">
                    <Webhook className="size-3" />
                    Webhook
                  </span>
                ) : (
                  <span>{describeSchedule(job.cron)}</span>
                )}
                {job.next_due_at && job.enabled && (
                  <span>· next {describeNextRun(new Date(job.next_due_at), new Date(now))}</span>
                )}
              </div>
              {job.check && (
                <div className="text-[11px] text-muted-foreground">
                  Only when <span className="font-mono">{job.check}</span> prints something new
                </div>
              )}
              <div className="flex items-center gap-2 pt-1">
                <span className="shrink-0 text-[11px] text-muted-foreground">Last run</span>
                <div className="min-w-0 flex-1">
                  {last ? (
                    card(last)
                  ) : (
                    <span className="px-2 text-[11px] text-muted-foreground">none yet</span>
                  )}
                </div>
              </div>
              <div className="flex gap-1.5 pt-1">
                <Button
                  variant="outline"
                  size="sm"
                  className="text-xs"
                  onClick={() => run.mutate({ projectId, automationId: job.id })}
                >
                  <Play className="size-3" />
                  Run now
                </Button>
                <Button variant="outline" size="sm" className="text-xs" onClick={() => onEdit(job)}>
                  <Pencil className="size-3" />
                  Edit
                </Button>
              </div>
            </div>
          );
        })}
      </div>
      {dialog}
      <WebhookCreatedDialog
        automation={webhookCreated}
        connection={connection}
        onClose={() => setWebhookCreated(null)}
      />
      <AutomationEditorDialog
        open={editorOpen}
        onOpenChange={onEditorOpenChange}
        projectId={projectId}
        projectPath={projectPath}
        connection={connection}
        agents={discovery?.agents ?? []}
        worktrees={worktrees ?? []}
        serverTimezone={list?.server_timezone ?? localTimezone()}
        editing={editing}
        seed={editing ? null : seedFor(bot)}
        onSave={(automation) =>
          save.mutate(
            { projectId, automation },
            {
              // The first save with a webhook is what makes its secret, so it is shown now.
              onSuccess: (saved) => {
                if (saved.webhook_enabled && !editing?.webhook_secret) setWebhookCreated(saved);
              },
            },
          )
        }
      />
    </div>
  );
}
