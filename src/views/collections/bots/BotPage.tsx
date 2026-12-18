import { useState } from "react";
import {
  ArrowLeft,
  Cog,
  Eye,
  MessageSquare,
  Play,
  Plus,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/ui/button";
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
import { BotAvatar, LiveBotAvatar } from "@/components/common/BotAvatar";
import { AskCard } from "@/components/common/AskCard";
import {
  useAsksQuery,
  useDeleteBotMutation,
  useSaveBotMutation,
  useSuggestionsQuery,
} from "@/services/bot.service";
import {
  useAutomationRunEvents,
  useAutomationRunsQuery,
  useAutomationsQuery,
  useLookAroundQuery,
  useSaveAutomationMutation,
} from "@/services/automation.service";
import { useTasksQuery } from "@/services/task.service";
import { useActiveSessionsQuery } from "@/services/execution.service";
import { plural, relativeAge } from "@/lib/format-utils";
import { useNow } from "@/hooks/useNow";
import { BotJobsTab, BotRuns } from "./BotJobs";
import { describeSchedule } from "../automations/schedule";
import { describeNextRun } from "@/lib/format-utils";
import { BotFields, describeRunsOn } from "./BotEditorDialog";
import { useBotAutosave } from "./useBotAutosave";
import { BotFolderBox, BotMemoryTab, BotSkillsTab, BotSoulTab, RailBox } from "./BotFileTabs";
import { MemoryUpkeepRail } from "./MemoryUpkeep";
import { HandOffsSection } from "./HandOffs";
import { Switch } from "@/ui/switch";
import { useTalkTo } from "@/hooks/useTalkTo";
import { newLookAround, useLookAroundNow } from "@/hooks/useLookAroundNow";
import {
  LookAroundDialog,
  LookAroundRail,
  StartedTasksSection,
  SuggestionsSection,
} from "./LookAround";
import type { Ask, Automation, Bot, ConnectionKey, Suggestion, Task } from "@/types/bindings";

type BotTab = "home" | "jobs" | "memory" | "soul" | "skills" | "settings";

const BOX = "rounded-[10px] border border-foreground/7 bg-background/40";

/** Where an answer goes, said before it is sent, since a closed session changes what it does. */
function destination(ask: Ask, live: boolean): string {
  if (live) return "Its session is still open, so the answer goes straight back to it.";
  if (ask.run_id != null)
    return "Its run has closed, so the answer starts a new run with the question quoted.";
  return "Its session has closed, so the answer is kept on record only.";
}

/**
 * What a bot's Home shows before it has anything there: who it is, and three ways to get it going.
 * Gone once a question, a suggestion, a task or a run appears.
 */
function BotWelcome({
  bot,
  projectId,
  lookAround,
  talking,
  onTalk,
  onNewAutomation,
}: {
  bot: Bot;
  projectId: number;
  lookAround: Automation | null;
  talking: boolean;
  onTalk: () => void;
  onNewAutomation: () => void;
}) {
  const save = useSaveAutomationMutation();
  const patrolNow = useLookAroundNow(projectId, bot, lookAround);
  const patrolling = lookAround?.enabled ?? false;
  return (
    <div className="mx-auto mt-12 max-w-md rounded-2xl border border-foreground/7 bg-background/40 px-6 pb-5 pt-7 text-center">
      <BotAvatar bot={bot} mood="idle" size="lg" className="mx-auto" />
      <h3 className="mt-2.5 text-sm font-semibold">{bot.name} is ready</h3>
      {bot.purpose && <p className="mt-1 text-xs text-muted-foreground">{bot.purpose}</p>}
      <div className="mt-4 mb-3.5 flex flex-wrap justify-center gap-2">
        <Button variant="outline" size="sm" className="text-xs" disabled={talking} onClick={onTalk}>
          <MessageSquare className="size-3.5" />
          Talk to it
        </Button>
        <Button variant="outline" size="sm" className="text-xs" onClick={onNewAutomation}>
          <Plus className="size-3.5" />
          Give it a job
        </Button>
        {patrolling ? (
          <Button
            variant="outline"
            size="sm"
            className="text-xs"
            disabled={patrolNow.busy}
            onClick={() => void patrolNow.start()}
          >
            <Play className="size-3.5" />
            Patrol now
          </Button>
        ) : (
          <Button
            variant="outline"
            size="sm"
            className="text-xs"
            disabled={save.isPending}
            onClick={() =>
              save.mutate({
                projectId,
                automation: { ...(lookAround ?? newLookAround(bot)), enabled: true },
              })
            }
          >
            <Eye className="size-3.5" />
            Turn on patrol
          </Button>
        )}
      </div>
      <p className="text-[11px] text-muted-foreground">
        Questions it leaves you, its suggestions, the tasks it starts and its runs show up here.
      </p>
    </div>
  );
}

/**
 * Home: the questions the bot left for the user, what its look-around suggests, the tasks those
 * became, its sessions open now, and on the rail its automations and its look-around.
 */
function HomeTab({
  bot,
  projectId,
  connection,
  automations,
  asks,
  lookAround,
  suggestions,
  tasks,
  talking,
  onTalk,
  onNewAutomation,
  onEditLookAround,
  onReviewMemory,
}: {
  bot: Bot;
  projectId: number;
  connection: ConnectionKey;
  automations: Automation[];
  asks: Ask[];
  lookAround: Automation | null;
  suggestions: Suggestion[];
  tasks: Task[];
  talking: boolean;
  onTalk: () => void;
  onNewAutomation: () => void;
  onEditLookAround: () => void;
  onReviewMemory: () => void;
}) {
  const { data: sessions } = useActiveSessionsQuery(projectId);
  const live = (ask: Ask) => (sessions ?? []).some((s) => s.session_id === ask.session_id);
  const now = useNow(30_000);
  // The rail's last patrol and "Patrol now" follow runs as they open and close. Here and
  // not on the page: the Jobs tab listens for itself.
  useAutomationRunEvents(projectId);
  const { data: runs } = useAutomationRunsQuery(projectId);
  // Only once the runs are in, so a bot with history never flashes the welcome first.
  const empty =
    runs !== undefined &&
    !runs.some((run) => run.bot_id === bot.id) &&
    asks.length === 0 &&
    suggestions.length === 0 &&
    tasks.length === 0;
  return (
    <div className="flex min-h-0 flex-1 items-start gap-4 overflow-y-auto p-4">
      <div className="min-w-0 flex-1 space-y-2">
        {empty && (
          <BotWelcome
            bot={bot}
            projectId={projectId}
            lookAround={lookAround}
            talking={talking}
            onTalk={onTalk}
            onNewAutomation={onNewAutomation}
          />
        )}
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
        <HandOffsSection bot={bot} projectId={projectId} now={now} />
        <BotRuns bot={bot} projectId={projectId} connection={connection} />
      </div>

      <div className="w-64 shrink-0 space-y-1.5">
        <h4 className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          <Cog className="size-3.5" />
          Jobs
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
            New job for {bot.name}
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
          <MemoryUpkeepRail bot={bot} projectId={projectId} now={now} onReview={onReviewMemory} />
        </div>
      </div>
    </div>
  );
}

/** The bot's own fields, saved as they change, and deleting it. */
function SettingsTab({
  bot,
  projectId,
  projectPath,
  connection,
  agents,
  jobs,
  onDeleted,
}: {
  bot: Bot;
  projectId: number;
  projectPath: string;
  connection: ConnectionKey;
  agents: Array<{ id: string; name: string }>;
  /** The names of its jobs, which are deleted with it. */
  jobs: string[];
  onDeleted: () => void;
}) {
  const { mutate: save } = useSaveBotMutation();
  const remove = useDeleteBotMutation();
  const [draft, setDraft] = useState(bot);
  const [confirming, setConfirming] = useState(false);

  useBotAutosave(draft, bot, (next) => save({ projectId, bot: next }));

  return (
    <div className="flex min-h-0 flex-1 gap-4 overflow-y-auto p-4">
      <div className="min-w-0 flex-1 space-y-4">
        <BotFields
          runsOnOpen
          bot={draft}
          agents={agents}
          projectId={projectId}
          projectPath={projectPath}
          connection={connection}
          onChange={(patch) => setDraft((prev) => ({ ...prev, ...patch }))}
        />
        <label className="flex items-start gap-2.5 text-xs">
          <Switch
            size="sm"
            className="mt-0.5 data-unchecked:bg-muted data-unchecked:border-border/50"
            checked={!draft.refuses_handoffs}
            onCheckedChange={(on) => setDraft((prev) => ({ ...prev, refuses_handoffs: !on }))}
            aria-label="Takes work from other bots"
          />
          <span>
            Takes work from other bots
            <span className="block text-[11px] text-muted-foreground">
              Other bots can hand {draft.name || "it"} work. Yours always reaches it.
            </span>
          </span>
        </label>
      </div>

      <div className="w-64 shrink-0 space-y-4">
        <BotFolderBox bot={bot} projectPath={projectPath} connection={connection} />
        <RailBox icon={TriangleAlert} title="Danger zone">
          <p className="text-[11px] text-muted-foreground">
            Deleting {bot.name} deletes its folder, soul, memory, skills and jobs with it.
          </p>
          <Button
            variant="outline"
            size="xs"
            className="mt-2 text-xs text-destructive"
            onClick={() => setConfirming(true)}
          >
            <Trash2 className="size-3" />
            Delete {bot.name}
          </Button>
        </RailBox>
      </div>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {bot.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Its folder goes too: <span className="font-mono">.maestro/bots/{bot.slug}/</span>,
              with its soul, memory and skills.
              {jobs.length > 0 &&
                ` So do its ${plural(jobs.length, "job")}: ${jobs.join(", ")}.`}{" "}
              This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() =>
                remove.mutate(
                  { projectId, botId: bot.id },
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
  const talkTo = useTalkTo(projectId, projectPath, connection);
  const lookAround = useLookAroundQuery(projectId, bot.id).data ?? null;
  const [lookAroundOpen, setLookAroundOpen] = useState(false);
  const { data: allSuggestions } = useSuggestionsQuery(projectId);
  const suggestions = (allSuggestions ?? []).filter((s) => s.bot_id === bot.id);
  const { data: allTasks } = useTasksQuery(projectId);
  const tasks = (allTasks ?? []).filter((task) => task.bot_id === bot.id);

  const newAutomation = () => {
    setTab("jobs");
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
      </div>
      <div className="flex items-center gap-3 px-4 pb-2 pt-3">
        <LiveBotAvatar bot={bot} projectId={projectId} size="lg" />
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
        <Button
          variant="outline"
          size="sm"
          className="shrink-0 text-xs"
          disabled={talkTo.starting}
          onClick={() => talkTo.talk(bot)}
        >
          <MessageSquare className="size-3.5" />
          Talk to it
        </Button>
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
          <TabsTrigger value="jobs" className="text-xs">
            Jobs
          </TabsTrigger>
          <TabsTrigger value="memory" className="text-xs">
            Memory
          </TabsTrigger>
          <TabsTrigger value="soul" className="text-xs">
            Soul
          </TabsTrigger>
          <TabsTrigger value="skills" className="text-xs">
            Skills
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
          connection={connection}
          automations={automations}
          asks={asks}
          lookAround={lookAround}
          suggestions={suggestions}
          tasks={tasks}
          talking={talkTo.starting}
          onTalk={() => talkTo.talk(bot)}
          onNewAutomation={newAutomation}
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
      {tab === "jobs" && (
        <BotJobsTab
          bot={bot}
          projectId={projectId}
          projectPath={projectPath}
          connection={connection}
          editorOpen={editorOpen}
          onEditorOpenChange={setEditorOpen}
          editing={editing}
          onEdit={(job) => {
            setEditing(job);
            setEditorOpen(true);
          }}
          onNew={newAutomation}
        />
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
      {tab === "skills" && (
        <BotSkillsTab bot={bot} projectPath={projectPath} connection={connection} />
      )}
      {tab === "settings" && (
        <SettingsTab
          bot={bot}
          projectId={projectId}
          projectPath={projectPath}
          connection={connection}
          agents={agents}
          jobs={automations.map((automation) => automation.name)}
          onDeleted={onBack}
        />
      )}
    </div>
  );
}
