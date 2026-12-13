import { useState } from "react";
import { ArrowLeft, Cog, CornerDownRight, MessageSquare, Play, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/ui/button";
import { Checkbox } from "@/ui/checkbox";
import { Tabs, TabsList, TabsTrigger } from "@/ui/tabs";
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
import { BotAvatar } from "@/components/common/BotAvatar";
import { AskCard } from "@/components/common/AskCard";
import {
  useAsksQuery,
  useDeleteBotMutation,
  useSaveBotMutation,
  useSuggestionsQuery,
} from "@/services/bot.service";
import {
  useAutomationRunEvents,
  useAutomationsQuery,
  useLookAroundQuery,
} from "@/services/automation.service";
import { useTasksQuery } from "@/services/task.service";
import { useActiveSessionsQuery } from "@/services/execution.service";
import { useNavigate } from "@/store/navigationStore";
import { formatTimeAgoCompact, plural, relativeAge } from "@/lib/format-utils";
import { useNow } from "@/hooks/useNow";
import { AutomationsPanel } from "../automations/AutomationsPanel";
import { describeSchedule } from "../automations/schedule";
import { describeNextRun } from "@/lib/format-utils";
import { BotFields, describeRunsOn } from "./BotEditorDialog";
import { BotMemoryTab, BotSoulTab } from "./BotFileTabs";
import { MemoryUpkeepRail } from "./MemoryUpkeep";
import { useNewSessionAs } from "@/hooks/useNewSessionAs";
import { useLookAroundNow } from "@/hooks/useLookAroundNow";
import {
  LookAroundDialog,
  LookAroundRail,
  StartedTasksSection,
  SuggestionsSection,
} from "./LookAround";
import type { Ask, Automation, Bot, ConnectionKey, Suggestion, Task } from "@/types/bindings";

type BotTab = "home" | "automations" | "memory" | "soul" | "settings";

const BOX = "rounded-[10px] border border-foreground/7 bg-background/40";

/** What a new automation of the bot starts from: the bot, and its agent settings. */
function seedFor(bot: Bot): Partial<Automation> {
  return {
    bot_id: bot.id,
    agent_id: bot.agent_id,
    model: bot.model ?? null,
    effort: bot.effort ?? null,
    permission_mode: bot.permission_mode ?? null,
  };
}

/** Where an answer goes, said before it is sent, since a closed session changes what it does. */
function destination(ask: Ask, live: boolean): string {
  if (live) return "Its session is still open, so the answer goes straight back to it.";
  if (ask.run_id != null)
    return "Its run has closed, so the answer starts a new run with the question quoted.";
  return "Its session has closed, so the answer is kept on record only.";
}

/**
 * Home: the questions the bot left for the user, what its look-around suggests, the tasks those
 * became, its sessions open now, and on the rail its automations and its look-around.
 */
function HomeTab({
  bot,
  projectId,
  automations,
  asks,
  lookAround,
  suggestions,
  tasks,
  onNewAutomation,
  onNewSession,
  onEditLookAround,
  onReviewMemory,
}: {
  bot: Bot;
  projectId: number;
  automations: Automation[];
  asks: Ask[];
  lookAround: Automation | null;
  suggestions: Suggestion[];
  tasks: Task[];
  onNewAutomation: () => void;
  onNewSession: () => void;
  onEditLookAround: () => void;
  onReviewMemory: () => void;
}) {
  const navigate = useNavigate();
  const { data: sessions } = useActiveSessionsQuery(projectId);
  const own = (sessions ?? []).filter((session) => session.bot_id === bot.id);
  const live = (ask: Ask) => (sessions ?? []).some((s) => s.session_id === ask.session_id);
  const now = useNow(30_000);
  // The rail's last look-around and "Look around now" follow runs as they open and close. Here and
  // not on the page: the Automations tab's panel listens for itself.
  useAutomationRunEvents(projectId);
  return (
    <div className="flex min-h-0 flex-1 gap-4 overflow-y-auto p-4">
      <div className="min-w-0 flex-1 space-y-2">
        {asks.length > 0 && (
          <div className="mb-5 space-y-2">
            <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              Needs you <span className="font-normal">{asks.length}</span>
            </div>
            {asks.map((ask) => (
              <div key={ask.id}>
                <p className="mb-1.5 text-[11px] text-muted-foreground">
                  Asked {relativeAge(ask.created_at, now)} ago. {destination(ask, live(ask))}
                </p>
                {/* The sheet a live question gets in the session's composer slot. */}
                <div className="rounded-xl border border-accent/30 bg-gradient-to-br from-accent/20 to-accent/3 px-3.5 pb-2.5 pt-3 dark:from-accent/10 dark:to-transparent">
                  <AskCard ask={ask} projectId={projectId} />
                </div>
              </div>
            ))}
          </div>
        )}
        <SuggestionsSection projectId={projectId} suggestions={suggestions} />
        <StartedTasksSection bot={bot} tasks={tasks} />
        <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          Sessions as {bot.name} <span className="font-normal">{own.length}</span>
        </div>
        {own.length === 0 ? (
          <p className="text-xs leading-relaxed text-muted-foreground">
            No session is open as {bot.name}.{" "}
            <button
              type="button"
              onClick={onNewSession}
              className="cursor-pointer font-medium text-accent underline-offset-2 hover:underline"
            >
              Start one
            </button>
            , or give it an automation.
          </p>
        ) : (
          <div className={`${BOX} divide-y divide-foreground/7`}>
            {own.map((session) => (
              <div key={session.session_id} className="flex items-center gap-3 px-3 py-2 text-xs">
                <span className="min-w-0 flex-1 truncate">
                  {session.session_name ?? session.session_id}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {formatTimeAgoCompact(session.started_at, now)}
                </span>
                <Button
                  variant="outline"
                  size="xs"
                  className="text-xs"
                  onClick={() => navigate({ sessionId: session.session_id })}
                >
                  <CornerDownRight className="size-3" />
                  Join
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="w-64 shrink-0 space-y-1.5">
        <h4 className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          <Cog className="size-3.5" />
          Automations
        </h4>
        <div className={`${BOX} space-y-2 p-2.5 text-xs`}>
          {automations.map((automation) => (
            <div key={automation.id}>
              <div className="font-medium">{automation.name}</div>
              <div className="text-[11px] text-muted-foreground">
                {automation.webhook_enabled ? "Webhook" : describeSchedule(automation.cron)}
                {automation.next_due_at &&
                  ` · next ${describeNextRun(new Date(automation.next_due_at), new Date(now))}`}
              </div>
            </div>
          ))}
          <button
            type="button"
            onClick={onNewAutomation}
            className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
          >
            <Plus className="size-3" />
            New automation for {bot.name}
          </button>
        </div>
        <div className="pt-3">
          <LookAroundRail
            bot={bot}
            projectId={projectId}
            lookAround={lookAround}
            suggestions={suggestions}
            now={now}
            onEdit={onEditLookAround}
          />
        </div>
        <div className="pt-3">
          <MemoryUpkeepRail bot={bot} projectId={projectId} onReview={onReviewMemory} />
        </div>
      </div>
    </div>
  );
}

/** The bot's own fields, saved together, and deleting it. */
function SettingsTab({
  bot,
  projectId,
  projectPath,
  connection,
  agents,
  automationCount,
  onDeleted,
}: {
  bot: Bot;
  projectId: number;
  projectPath: string;
  connection: ConnectionKey;
  agents: Array<{ id: string; name: string }>;
  automationCount: number;
  onDeleted: () => void;
}) {
  const save = useSaveBotMutation();
  const remove = useDeleteBotMutation();
  const [draft, setDraft] = useState(bot);
  const [confirming, setConfirming] = useState(false);
  const [deleteAutomations, setDeleteAutomations] = useState(false);
  const changed = JSON.stringify(draft) !== JSON.stringify(bot);
  const canSave = changed && draft.name.trim() !== "" && draft.agent_id !== "";

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-4">
      <div className="max-w-xl space-y-4">
        <BotFields
          bot={draft}
          agents={agents}
          projectId={projectId}
          projectPath={projectPath}
          connection={connection}
          onChange={(patch) => setDraft((prev) => ({ ...prev, ...patch }))}
        />
        <div className="flex justify-end gap-2">
          <Button
            variant="outline"
            size="sm"
            className="text-xs"
            disabled={!changed}
            onClick={() => setDraft(bot)}
          >
            Revert
          </Button>
          <Button
            size="sm"
            className="text-xs"
            disabled={!canSave || save.isPending}
            onClick={() =>
              save.mutate({
                projectId,
                bot: { ...draft, name: draft.name.trim(), purpose: draft.purpose.trim() },
              })
            }
          >
            Save
          </Button>
        </div>
      </div>

      <div className="max-w-xl space-y-2 border-t border-foreground/7 pt-4">
        <p className="text-xs text-muted-foreground">
          Deleting {bot.name} deletes its folder, soul and memory with it.
        </p>
        <Button
          variant="outline"
          size="sm"
          className="text-xs text-destructive"
          onClick={() => setConfirming(true)}
        >
          <Trash2 className="size-3" />
          Delete {bot.name}
        </Button>
      </div>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {bot.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Its folder goes too: <span className="font-mono">.maestro/bots/{bot.slug}/</span>,
              with its soul and memory. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {automationCount > 0 && (
            <label className="flex items-center gap-2 text-xs">
              <Checkbox
                checked={deleteAutomations}
                onCheckedChange={(checked) => setDeleteAutomations(checked === true)}
              />
              Delete its {plural(automationCount, "automation")} too. Otherwise they stay as plain
              automations.
            </label>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() =>
                remove.mutate(
                  { projectId, botId: bot.id, deleteAutomations },
                  {
                    onSuccess: () => {
                      toast.success(`Deleted ${bot.name}`);
                      onDeleted();
                    },
                  },
                )
              }
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** One bot: who it is, and tabs for its sessions, automations, memory, soul and settings. */
export function BotPage({
  bot,
  projectId,
  projectPath,
  connection,
  agents,
  onBack,
}: {
  bot: Bot;
  projectId: number;
  projectPath: string;
  connection: ConnectionKey;
  agents: Array<{ id: string; name: string }>;
  onBack: () => void;
}) {
  const [tab, setTab] = useState<BotTab>("home");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Automation | null>(null);
  const { data: list } = useAutomationsQuery(projectId);
  const automations = (list?.automations ?? []).filter((a) => a.bot_id === bot.id);
  const { data: allAsks } = useAsksQuery(projectId);
  const asks = (allAsks ?? []).filter((ask) => ask.bot_id === bot.id);
  const newSession = useNewSessionAs(projectId, projectPath, connection);
  const lookAround = useLookAroundQuery(projectId, bot.id).data ?? null;
  const lookNow = useLookAroundNow(projectId, bot, lookAround);
  const [lookAroundOpen, setLookAroundOpen] = useState(false);
  const { data: allSuggestions } = useSuggestionsQuery(projectId);
  const suggestions = (allSuggestions ?? []).filter((s) => s.bot_id === bot.id);
  const { data: allTasks } = useTasksQuery(projectId);
  const tasks = (allTasks ?? []).filter((task) => task.bot_id === bot.id);

  const newAutomation = () => {
    setTab("automations");
    setEditing(null);
    setEditorOpen(true);
  };

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col rounded-t-xl border-x border-t inner-glass">
      <div className="flex items-center gap-2 px-4 pt-3">
        <Button variant="ghost" size="sm" className="text-xs" onClick={onBack}>
          <ArrowLeft className="size-3.5" />
          All bots
        </Button>
        <span className="flex-1" />
        <Button
          variant="outline"
          size="sm"
          className="h-8 rounded-xl px-4 text-xs"
          disabled={lookNow.busy}
          onClick={() => void lookNow.start()}
        >
          <Play className="size-3.5" />
          Look around now
        </Button>
        <Button
          size="sm"
          className="h-8 rounded-xl px-4 bg-clip-border text-xs"
          disabled={newSession.starting}
          onClick={() => newSession.start(bot)}
        >
          <MessageSquare className="size-3.5" />
          New session as {bot.name}
        </Button>
      </div>
      <div className="flex items-center gap-3 px-4 pb-2 pt-3">
        <BotAvatar color={bot.color} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-base font-semibold">{bot.name}</h1>
            <span className="shrink-0 rounded bg-foreground/7 px-1.5 py-0.5 text-[11px] text-muted-foreground">
              {describeRunsOn(bot, agents)}
            </span>
          </div>
          {bot.purpose && (
            <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{bot.purpose}</p>
          )}
        </div>
      </div>
      <Tabs
        value={tab}
        onValueChange={(value) => setTab(value as BotTab)}
        className="shrink-0 border-b border-accent/10 px-4"
      >
        <TabsList variant="line">
          <TabsTrigger value="home" className="text-xs">
            Home
            {asks.length > 0 && <span className="text-amber-600">{asks.length}</span>}
          </TabsTrigger>
          <TabsTrigger value="automations" className="text-xs">
            Automations
          </TabsTrigger>
          <TabsTrigger value="memory" className="text-xs">
            Memory
          </TabsTrigger>
          <TabsTrigger value="soul" className="text-xs">
            Soul
          </TabsTrigger>
          <TabsTrigger value="settings" className="text-xs">
            Settings
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {tab === "home" && (
        <HomeTab
          bot={bot}
          projectId={projectId}
          automations={automations}
          asks={asks}
          lookAround={lookAround}
          suggestions={suggestions}
          tasks={tasks}
          onNewAutomation={newAutomation}
          onNewSession={() => newSession.start(bot)}
          onEditLookAround={() => setLookAroundOpen(true)}
          onReviewMemory={() => setTab("memory")}
        />
      )}
      <LookAroundDialog
        open={lookAroundOpen}
        onOpenChange={setLookAroundOpen}
        bot={bot}
        projectId={projectId}
        lookAround={lookAround}
        agents={agents}
      />
      {tab === "automations" && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex justify-end px-4 pt-3">
            <Button size="sm" variant="outline" className="text-xs" onClick={newAutomation}>
              <Plus className="size-3" />
              New automation for {bot.name}
            </Button>
          </div>
          <div className="flex min-h-0 flex-1 pt-3">
            <AutomationsPanel
              projectId={projectId}
              projectPath={projectPath}
              connection={connection}
              editorOpen={editorOpen}
              onEditorOpenChange={setEditorOpen}
              editing={editing}
              seed={editing ? null : seedFor(bot)}
              onEdit={(automation) => {
                setEditing(automation);
                setEditorOpen(true);
              }}
              onNew={newAutomation}
              onBrowseTemplates={() => {}}
              tab="dashboard"
              onTabChange={() => {}}
              templates={null}
              bot={bot}
            />
          </div>
        </div>
      )}
      {tab === "memory" && (
        <BotMemoryTab
          bot={bot}
          projectId={projectId}
          projectPath={projectPath}
          connection={connection}
        />
      )}
      {tab === "soul" && <BotSoulTab bot={bot} projectPath={projectPath} connection={connection} />}
      {tab === "settings" && (
        // Keyed by the stored bot, so a save elsewhere resets the draft rather than hiding under it.
        <SettingsTab
          key={JSON.stringify(bot)}
          bot={bot}
          projectId={projectId}
          projectPath={projectPath}
          connection={connection}
          agents={agents}
          automationCount={automations.length}
          onDeleted={onBack}
        />
      )}
    </div>
  );
}
