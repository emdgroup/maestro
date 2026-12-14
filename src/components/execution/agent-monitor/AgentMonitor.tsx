import {
  Fragment,
  useMemo,
  useState,
  useCallback,
  useRef,
  useEffect,
  useLayoutEffect,
  memo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { motion } from "framer-motion";
import { useShallow } from "zustand/shallow";
import {
  BellRing,
  BotOff,
  Brain,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  FolderOpen,
  GitBranch,
  MessageSquare,
  MessageSquarePlus,
  RotateCw,
  Terminal,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/ui/button";
import { Empty, EmptyDescription } from "@/ui/empty";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/ui/tooltip";
import { SidebarContent, SidebarMenu, SidebarMenuItem, useSidebar } from "@/ui/sidebar";
import { TerminalComponent } from "@/components/execution/terminal/Terminal";
import { AgentActivityPanel } from "@/components/execution/agent-activity-panel/AgentActivityPanel";
import { FileSessionPanel } from "./FileSessionPanel";
import { SessionUsageMeters } from "./SessionUsageMeters";
import type { AutomationRun, Bot, ConnectionKey } from "@/types/bindings";
import type { FileSession, MonitorSession } from "@/store/fileSessionStore";
import {
  useSessionActivity,
  useSessionActivityStore,
  type SessionActivityStatus,
  type SessionActivityInfo,
} from "@/store/sessionActivityStore";
import {
  useRenameAcpSessionMutation,
  useCancelActiveSessionMutation,
  useReloadAcpSessionMutation,
} from "@/services/execution.service";
import {
  getActivity,
  releaseSession,
  subscribeSession,
} from "@/components/execution/activity/sessionRuntime";
import { STAGE_NAMES } from "@/lib/default-profiles";
import { useAgentProfilesQuery } from "@/services/project.service";
import { useAutomationRunsQuery, useLookAroundQuery } from "@/services/automation.service";
import { useBotsQuery } from "@/services/bot.service";
import { BotAvatar } from "@/components/common/BotAvatar";
import { ACTIVITY_DOT } from "@/components/execution/shared/activityStatus";
import { ElapsedTime } from "@/components/execution/shared/ElapsedTime";
import { describeNextRun, plural } from "@/lib/format-utils";
import { useNavigate } from "@/store/navigationStore";
import { useNewSessionAs } from "@/hooks/useNewSessionAs";
import { useLookAroundNow } from "@/hooks/useLookAroundNow";
import { useNow } from "@/hooks/useNow";
import { AgentIcon } from "@/components/common/AgentIcon";
import { activityRank, groupSessions } from "./sessionGroups";

const STATUS_FALLBACK: Record<SessionActivityStatus, string> = {
  spawning: "Starting",
  thinking: "Thinking",
  acting: "Calling tool",
  awaiting_input: "Needs your input",
  idle: "Ready",
  stale: "Connection lost",
};

function getStatusDot(
  session: MonitorSession,
  activityInfo: SessionActivityInfo | undefined,
): string {
  if (session.execution_mode !== "acp") return "";
  const status = activityInfo?.status ?? "thinking";
  if (status === "idle" && activityInfo && !activityInfo.seen) {
    return "bg-success animate-pulse";
  }
  return ACTIVITY_DOT[status];
}

function getStatusLabelClass(activityInfo: SessionActivityInfo | undefined): string {
  if (!activityInfo) return "";
  const { status, seen } = activityInfo;
  switch (status) {
    case "awaiting_input":
      return "text-warning font-medium";
    case "idle":
      return seen ? "" : "text-success";
    case "stale":
      return "text-destructive";
    default:
      return "";
  }
}

function getAvatarRingClass(activityInfo: SessionActivityInfo | undefined): string | null {
  if (!activityInfo) return null;
  const { status, seen } = activityInfo;
  switch (status) {
    case "thinking":
      return "av-ring av-ring-thinking";
    case "acting":
      return "av-ring av-ring-acting";
    case "spawning":
      return "av-ring av-ring-spawning";
    case "awaiting_input":
      return "av-ring av-ring-awaiting";
    case "idle":
      return seen ? null : "av-ring av-ring-done";
    case "stale":
      return "av-ring av-ring-stale";
    default:
      return null;
  }
}

function getStatusLabel(activityInfo: SessionActivityInfo): string {
  const { status, label, seen } = activityInfo;
  if (label) return label;
  if (status === "idle" && !seen) return "Done";
  return STATUS_FALLBACK[status];
}

/**
 * Which pipeline role this session runs, for the sessions a task started.
 *
 * On the metadata line rather than beside the name, because the name is editable and a chip next
 * to an input reads as part of it. Sessions are renamed freely, so this is the only thing on the
 * row that still says where the session came from afterwards.
 *
 * The role is on the chip and the profile behind it is in the tooltip: the role is the same four
 * words on every project and so reads at a glance, while the profile is named by whoever wrote it
 * and is what answers "with which settings".
 */
/** The bot a session runs as. Its soul and memory may be in the system prompt, out of sight. */
function BotChip({ bot }: { bot: { name: string; color: string } | undefined }) {
  if (!bot) return null;
  return (
    <span className="flex shrink-0 items-center gap-1 rounded-full border border-border bg-muted/50 py-px pl-0.5 pr-1.5 text-[11px] leading-[14px] text-muted-foreground">
      <BotAvatar color={bot.color} size="xs" className="size-3.5 rounded-full" />
      as {bot.name}
    </span>
  );
}

function RoleChip({
  session,
  profileNames,
  tooltip = true,
}: {
  session: MonitorSession;
  profileNames: Record<string, string>;
  /**
   * Off inside the sidebar row, which is itself one big tooltip trigger for names too long to
   * fit. A trigger nested in a trigger opens both on the same hover, and two tooltips over one
   * chip read as a glitch.
   */
  tooltip?: boolean;
}) {
  if (!session.task_role) return null;
  const { role, profile_id } = session.task_role;
  const chip = (
    <span className="shrink-0 rounded-full border border-border bg-muted/50 px-1.5 text-[11px] leading-[16px] text-muted-foreground">
      {STAGE_NAMES[role]}
    </span>
  );
  if (!tooltip) return chip;
  return (
    <Tooltip>
      <TooltipTrigger render={chip} />
      <TooltipContent>
        {profile_id
          ? // The id rather than nothing when the profile has since been renamed away or deleted:
            // it is what the session actually ran with.
            `Profile: ${profileNames[profile_id] ?? profile_id}`
          : "No profile, ran on the project's default agent"}
      </TooltipContent>
    </Tooltip>
  );
}

interface SessionRowProps {
  session: MonitorSession;
  isSelected: boolean;
  onSelect: (sessionId: string) => void;
  onClose?: (session: MonitorSession) => void;
  agentIcons?: Record<string, string>;
  agentNames?: Record<string, string>;
  profileNames: Record<string, string>;
  /** Which run of its automation this session is, when an automation started it. */
  runOrdinal?: number;
  /**
   * Set when the row sits under its automation's header. The header carries the name, so a name
   * that only repeats it gives way to the run number.
   */
  groupTitle?: string;
}

const SessionRow = memo(function SessionRow({
  session,
  isSelected,
  onSelect,
  onClose,
  agentIcons,
  profileNames,
  runOrdinal,
  groupTitle,
}: SessionRowProps) {
  const activityInfo = useSessionActivity(session.session_id);
  const ringClass = session.execution_mode === "acp" ? getAvatarRingClass(activityInfo) : null;
  const fullName =
    session.session_name ?? session.task_name ?? session.branch_name ?? "Interactive session";
  const groupLabel =
    groupTitle != null &&
    runOrdinal != null &&
    (session.session_name == null || session.session_name === groupTitle)
      ? `Run #${runOrdinal}`
      : null;
  const name = groupLabel ?? fullName;

  const nameRef = useRef<HTMLSpanElement>(null);
  const [isNameTruncated, setIsNameTruncated] = useState(false);
  useEffect(() => {
    const el = nameRef.current;
    if (!el) return;
    const checkTruncated = () => setIsNameTruncated(el.scrollWidth > el.clientWidth);
    checkTruncated();
    const observer = new ResizeObserver(checkTruncated);
    observer.observe(el);
    return () => observer.disconnect();
  }, [name]);

  return (
    <SidebarMenuItem>
      <Tooltip>
        <TooltipTrigger render={<span className="block" />}>
          <div
            data-session-id={session.session_id}
            onClick={() => onSelect(session.session_id)}
            className={cn(
              "pr-row relative flex items-stretch cursor-pointer transition-colors",
              isSelected && "selected",
            )}
          >
            {/* Avatar column */}
            <div className="pr-avatar-col flex items-center justify-center shrink-0">
              <div className="pr-avatar-wrap relative w-8 h-8 shrink-0">
                {ringClass && <div className={ringClass} />}
                <div className="pr-avatar-icon w-8 h-8 rounded-md overflow-hidden relative bg-card">
                  {session.execution_mode === "acp" && session.agent_id ? (
                    <AgentIcon
                      agent={{ id: session.agent_id, icon: agentIcons?.[session.agent_id] }}
                      className="size-8 rounded-md bg-muted/40"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-md bg-muted/40 border border-border flex items-center justify-center">
                      {session.execution_mode === "files" ? (
                        <FolderOpen className="w-4 h-4 text-accent" />
                      ) : (
                        <Terminal className="w-4 h-4 text-accent" />
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Text column */}
            <div className="session-text-col flex-1 min-w-0 -ml-1 pr-3 flex flex-col justify-center gap-0.75">
              <div className="flex items-baseline justify-between gap-2 min-w-0">
                <span ref={nameRef} className="session-item-name text-sm font-medium truncate">
                  {name}
                </span>
                {groupLabel == null && (
                  <span className="text-xs font-mono text-muted-foreground/40 shrink-0 transition-opacity group-hover/menu-item:opacity-0">
                    {/* An automation's run number matches its entry in run history. Any other
                        daemon-started session is keyed by a uuid, which would push the name out. */}
                    #{runOrdinal ?? session.session_id.slice(0, 8)}
                  </span>
                )}
              </div>
              {session.execution_mode === "acp" && (
                <div className="text-xs text-muted-foreground flex items-center justify-between gap-2 min-w-0">
                  <span className="flex items-center gap-1.5 min-w-0">
                    <RoleChip session={session} profileNames={profileNames} tooltip={false} />
                    <span className={cn("truncate", getStatusLabelClass(activityInfo))}>
                      {activityInfo ? getStatusLabel(activityInfo) : "Starting…"}
                    </span>
                  </span>
                  {activityInfo && (
                    <span className="transition-opacity group-hover/menu-item:opacity-0">
                      <ElapsedTime
                        status={activityInfo.status}
                        stateChangedAt={activityInfo.stateChangedAt}
                      />
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        </TooltipTrigger>
        <TooltipContent side="right" hidden={!isNameTruncated}>
          {name}
        </TooltipContent>
      </Tooltip>
      {onClose && (
        // right-3 matches the text column's pr-3 so the X lands exactly where
        // #N and the elapsed time were. Opacity lives on the wrapper so the
        // Button's own disabled:opacity-50 stays unambiguous.
        <span className="absolute right-3 top-1/2 -translate-y-1/2 opacity-0 transition-opacity group-hover/menu-item:opacity-100">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Close session"
            className="text-muted-foreground hover:text-foreground"
            onClick={(e) => {
              e.stopPropagation();
              onClose(session);
            }}
          >
            <X className="size-4" />
          </Button>
        </span>
      )}
    </SidebarMenuItem>
  );
});

function loadCollapsed(key: string): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(key) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

/**
 * The fold line over a section of the session list, or over one automation's live runs.
 * Its contents fade with the rail like a row's text, so the collapsed rail keeps a gap between
 * groups rather than a header squeezed into 52px.
 */
function ListHeader({
  open,
  onToggle,
  ranks,
  className,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  /** `activityRank` of every session under the header, for its summary. */
  ranks: number[];
  className?: string;
  children: ReactNode;
}) {
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className={cn(
          "flex w-full items-center pl-4 pr-3 text-left text-muted-foreground hover:text-foreground",
          className,
        )}
      >
        <span className="session-text-col flex min-w-0 flex-1 items-center gap-1.5">
          <ChevronDown
            className={cn("size-3 shrink-0 transition-transform", !open && "-rotate-90")}
          />
          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-foreground/90">
            {children}
          </span>
          <RankSummary ranks={ranks} />
        </span>
      </button>
    </li>
  );
}

/** "2 need you" when something waits on the user, else a dot when something is at work. */
function RankSummary({ ranks }: { ranks: number[] }) {
  const waiting = ranks.filter((rank) => rank === 0).length;
  if (waiting > 0)
    return (
      <span className="shrink-0 rounded-full bg-warning/15 px-1.5 text-[11px] font-medium normal-case tracking-normal text-warning">
        {waiting === 1 ? "1 needs you" : `${waiting} need you`}
      </span>
    );
  if (ranks.includes(1))
    return <span className={cn("size-2 shrink-0 rounded-full", ACTIVITY_DOT.thinking)} />;
  return null;
}

/** One session in a bot's card: what started it, its name, its state and its age. */
function BotRunRow({
  session,
  label,
  icon: Icon,
  isSelected,
  onSelect,
  onClose,
}: {
  session: MonitorSession;
  label: string;
  icon: LucideIcon;
  isSelected: boolean;
  onSelect: (sessionId: string) => void;
  onClose?: (session: MonitorSession) => void;
}) {
  const activityInfo = useSessionActivity(session.session_id);
  const dot = getStatusDot(session, activityInfo);
  return (
    <div
      data-bot-run={session.session_id}
      onClick={() => onSelect(session.session_id)}
      className={cn(
        "group/run relative flex h-7 cursor-pointer items-center gap-2 rounded-md px-2 text-[13px] hover:bg-foreground/6",
        isSelected && "bg-foreground/10 hover:bg-foreground/10",
      )}
    >
      <Icon className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {dot && <span className={cn("size-2 shrink-0 rounded-full", dot)} />}
      {activityInfo && (
        <span className="text-[11px] text-muted-foreground transition-opacity group-hover/run:opacity-0">
          <ElapsedTime status={activityInfo.status} stateChangedAt={activityInfo.stateChangedAt} />
        </span>
      )}
      {onClose && (
        <button
          type="button"
          aria-label="Close session"
          className="absolute right-1.5 opacity-0 text-muted-foreground transition-opacity hover:text-foreground group-hover/run:opacity-100"
          onClick={(e) => {
            e.stopPropagation();
            onClose(session);
          }}
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}

/**
 * A bot's sessions in the Bots section, as one card. Folded, it keeps only the runs that need the
 * user, so it never has to open itself; unfolded it lists them all and ends on the look-around.
 * The bot's avatar takes the ring of its most pressing session, as a session's own avatar does.
 */
function BotCard({
  bot,
  sessions,
  open,
  onToggle,
  rankOf,
  runOf,
  selectedSessionId,
  onSelect,
  onClose,
  agentName,
  projectId,
  projectPath,
  connection,
}: {
  bot: Bot;
  /** Sorted, most pressing first. */
  sessions: MonitorSession[];
  open: boolean;
  onToggle: () => void;
  rankOf: (session: MonitorSession) => number;
  runOf: (session: MonitorSession) => AutomationRun | undefined;
  selectedSessionId: string | null;
  onSelect: (sessionId: string) => void;
  onClose?: (session: MonitorSession) => void;
  agentName: string;
  projectId: number;
  projectPath: string;
  connection: ConnectionKey;
}) {
  const navigate = useNavigate();
  const ringClass = getAvatarRingClass(useSessionActivity(sessions[0].session_id));
  const newSession = useNewSessionAs(projectId, projectPath, connection);
  const lookAround = useLookAroundQuery(projectId, bot.id).data ?? null;
  const lookNow = useLookAroundNow(projectId, bot, lookAround);
  const now = useNow(60_000);
  const shown = open ? sessions : sessions.filter((s) => rankOf(s) === 0);
  const action =
    "size-6 rounded-md p-1 text-muted-foreground hover:bg-foreground/8 hover:text-foreground disabled:opacity-50";

  return (
    <li className="bot-card group/card mx-1 my-1.5 overflow-hidden rounded-xl border border-border/60 bg-card/50">
      <div onClick={onToggle} className="flex h-12 cursor-pointer items-center">
        <div
          className="flex shrink-0 items-center justify-center"
          style={{ width: "calc(var(--sidebar-width-icon, 52px) - 5px)" }}
        >
          <button
            type="button"
            aria-label={`Open ${bot.name}'s page`}
            className="relative size-8"
            onClick={(e) => {
              e.stopPropagation();
              navigate({ botId: bot.id });
            }}
          >
            {ringClass && <div className={ringClass} />}
            <BotAvatar color={bot.color} className="relative size-8 rounded-md" />
          </button>
        </div>
        <div className="session-text-col flex min-w-0 flex-1 items-center gap-1.5 pr-2.5">
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium">{bot.name}</div>
            <div className="truncate text-xs text-muted-foreground">
              {agentName} · {plural(sessions.length, "session")}
            </div>
          </div>
          <span className="hidden items-center group-hover/card:flex">
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-label={`New session as ${bot.name}`}
                    className={action}
                    disabled={newSession.starting}
                    onClick={(e) => {
                      e.stopPropagation();
                      newSession.start(bot);
                    }}
                  />
                }
              >
                <MessageSquarePlus className="size-full" />
              </TooltipTrigger>
              <TooltipContent>New session as {bot.name}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-label="Look around now"
                    className={action}
                    disabled={lookNow.busy}
                    onClick={(e) => {
                      e.stopPropagation();
                      void lookNow.start();
                    }}
                  />
                }
              >
                <Eye className="size-full" />
              </TooltipTrigger>
              <TooltipContent>Look around now</TooltipContent>
            </Tooltip>
          </span>
          <RankSummary ranks={sessions.map(rankOf)} />
          <ChevronDown
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground transition-transform",
              !open && "-rotate-90",
            )}
          />
        </div>
      </div>
      {shown.length > 0 && (
        <div className="session-text-col px-1 pb-1">
          {shown.map((session) => {
            const run = runOf(session);
            const look = run?.automation_id === `look-around-${bot.id}`;
            const tidy = run?.automation_id === `memory-tidy-${bot.id}`;
            const wake = run?.automation_id === `wake-${bot.id}`;
            const title = look
              ? "Look-around"
              : tidy
                ? "Memory tidy-up"
                : wake
                  ? "Wake"
                  : (run?.automation_name ?? session.session_name ?? "Session");
            return (
              <BotRunRow
                key={session.session_id}
                session={session}
                label={run?.ordinal != null ? `${title} #${run.ordinal}` : title}
                icon={look ? Eye : tidy ? Brain : wake ? BellRing : run ? Clock : MessageSquare}
                isSelected={session.session_id === selectedSessionId}
                onSelect={onSelect}
                onClose={onClose}
              />
            );
          })}
        </div>
      )}
      {open && (
        <button
          type="button"
          onClick={() => navigate({ botId: bot.id })}
          className="session-text-col flex w-full items-center gap-1.5 border-t border-border/60 px-3 py-1.5 text-left text-[11px] text-muted-foreground hover:text-foreground"
        >
          <Eye className="size-3" />
          <span className="flex-1 truncate">
            {lookAround?.enabled && lookAround.next_due_at
              ? `Next look-around ${describeNextRun(new Date(lookAround.next_due_at), new Date(now))}`
              : "Look-around off"}
          </span>
          <ChevronRight className="size-3" />
        </button>
      )}
    </li>
  );
}

/**
 * Attach the session again from the daemon. Reopening Maestro used to be the only way to get a
 * session's output back, and closing the session instead can take its worktree with it.
 *
 * Hidden while the session has nothing in it: there is no output to get back, and an agent cannot
 * load a conversation that never started, so the reload would lose the session.
 */
function ReloadSessionButton({
  sessionId,
  projectId,
  onReloaded,
}: {
  sessionId: string;
  projectId: number;
  onReloaded: (sessionId: string) => void;
}) {
  const reloadSession = useReloadAcpSessionMutation();
  const subscribe = useCallback((fn: () => void) => subscribeSession(sessionId, fn), [sessionId]);
  const empty = useSyncExternalStore(subscribe, () => getActivity(sessionId).items.length === 0);
  if (empty) return null;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            aria-label="Reload session"
            disabled={reloadSession.isPending}
            className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
            onClick={() => {
              if (reloadSession.isPending) return;
              reloadSession.mutate(
                { sessionId, projectId },
                {
                  onSuccess: (reloaded) => {
                    if (reloaded === sessionId) return;
                    onReloaded(reloaded);
                    releaseSession(sessionId);
                  },
                },
              );
            }}
          />
        }
      >
        <RotateCw className={cn("w-4 h-4", reloadSession.isPending && "animate-spin")} />
      </TooltipTrigger>
      <TooltipContent>Reload session. It keeps running, worktree included.</TooltipContent>
    </Tooltip>
  );
}

interface AgentMonitorProps {
  sessions: MonitorSession[];
  selectedSessionId: string | null;
  onSelect: (sessionId: string) => void;
  search: string;
  onClose?: (session: MonitorSession) => void;
  agentIcons?: Record<string, string>;
  agentNames?: Record<string, string>;
  projectId?: number;
  /** The project's repository, where "New session as" opens a bot's session. */
  projectPath?: string;
  newSessionId?: string | null;
  onSpawnShell?: (
    branchName: string | null,
    taskId: number | null,
    embedded?: boolean,
    cwd?: string | null,
  ) => Promise<string | null>;
  connection: ConnectionKey;
  /** Shown in place of a conversation when no session is selected. */
  emptyState?: ReactNode;
}

export function AgentMonitor({
  sessions,
  selectedSessionId,
  onSelect,
  search,
  onClose,
  agentIcons,
  agentNames,
  projectId,
  projectPath,
  newSessionId,
  onSpawnShell,
  connection,
  emptyState,
}: AgentMonitorProps) {
  const { state } = useSidebar();
  const [railExpanded, setRailExpanded] = useState(false);
  const selectedActivityInfo = useSessionActivity(selectedSessionId ?? undefined);
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const renameInputRef = useRef<HTMLInputElement>(null);
  const renameCanceledRef = useRef(false);
  const renameMutation = useRenameAcpSessionMutation();
  const cancelSession = useCancelActiveSessionMutation();
  // A session stores the profile's id; the name lives in the project's profile document. Memoized
  // into a map because `SessionRow` is memoized, and a lookup closure rebuilt each render would
  // re-render every row on every poll.
  const { data: profilesDocument } = useAgentProfilesQuery(projectId ?? null);
  const profileNames = useMemo(
    () =>
      Object.fromEntries(
        (profilesDocument?.profiles ?? []).map((profile) => [profile.id, profile.name]),
      ),
    [profilesDocument],
  );
  // Joined on the agent's own session id rather than ours: a run reopened after the idle sweep
  // closed it is a new session here, but the same conversation to the agent.
  const { data: runs } = useAutomationRunsQuery(projectId ?? null);
  const runsBySession = useMemo(
    () =>
      new Map(
        (runs ?? []).flatMap((run) => (run.agent_session_id ? [[run.agent_session_id, run]] : [])),
      ),
    [runs],
  );
  const runOf = useCallback(
    (session: MonitorSession) =>
      session.acp_session_id ? runsBySession.get(session.acp_session_id) : undefined,
    [runsBySession],
  );
  const { data: bots } = useBotsQuery(projectId ?? null);
  // A deleted bot's sessions go back to where they would be without one.
  const botOf = useCallback(
    (session: MonitorSession) => {
      const botId = "bot_id" in session ? session.bot_id : null;
      const bot = botId == null ? undefined : bots?.find((b) => b.id === botId);
      return bot && { id: bot.id, name: bot.name, color: bot.color };
    },
    [bots],
  );
  // Ranks rather than the activity itself, so a status label ticking over does not re-render the
  // whole monitor: only a session starting or stopping work, or blocking on the user, does.
  const ranks = useSessionActivityStore(
    useShallow((s) =>
      Object.fromEntries(
        Object.entries(s.sessions).map(([id, info]) => [id, activityRank(info.status)]),
      ),
    ),
  );
  const rankOf = useCallback(
    (session: MonitorSession) => ranks[session.session_id] ?? activityRank(undefined),
    [ranks],
  );

  // Folded sections and groups, kept per project across restarts.
  const collapsedKey = `maestro.agents.collapsed.${projectId ?? "none"}`;
  const [collapsedFor, setCollapsedFor] = useState(collapsedKey);
  const [collapsed, setCollapsed] = useState(() => loadCollapsed(collapsedKey));
  if (collapsedFor !== collapsedKey) {
    setCollapsedFor(collapsedKey);
    setCollapsed(loadCollapsed(collapsedKey));
  }
  const toggleCollapsed = (key: string) => {
    const next = new Set(collapsed);
    if (!next.delete(key)) next.add(key);
    setCollapsed(next);
    localStorage.setItem(collapsedKey, JSON.stringify([...next]));
  };

  const commitRename = useCallback(
    (session: MonitorSession) => {
      if (renameCanceledRef.current) {
        renameCanceledRef.current = false;
        setRenamingSessionId(null);
        return;
      }
      const trimmed = renameValue.trim();
      const currentName = session.session_name ?? session.task_name ?? session.branch_name ?? "";
      if (
        trimmed &&
        trimmed !== currentName &&
        projectId != null &&
        session.agent_id &&
        session.acp_session_id
      ) {
        renameMutation.mutate({
          projectId,
          agentId: session.agent_id,
          acpSessionId: session.acp_session_id,
          displayName: trimmed,
        });
      }
      setRenamingSessionId(null);
    },
    [renameValue, projectId, renameMutation],
  );

  const filteredSessions = useMemo(() => {
    return sessions.filter(
      (s) =>
        search.trim() === "" ||
        (s.session_name ?? s.task_name ?? s.branch_name ?? "Interactive")
          .toLowerCase()
          .includes(search.toLowerCase()),
    );
  }, [sessions, search]);
  const sections = useMemo(
    () =>
      groupSessions(
        filteredSessions,
        (session) => {
          const run = runOf(session);
          return run ? { id: run.automation_id, name: run.automation_name } : undefined;
        },
        rankOf,
        botOf,
      ),
    [filteredSessions, runOf, rankOf, botOf],
  );
  // A search shows every match, folded or not.
  const searching = search.trim() !== "";

  // The selected pane slides to the selected row, measured because headers sit between rows.
  const listRef = useRef<HTMLDivElement>(null);
  const [pillY, setPillY] = useState<number | null>(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    const row =
      selectedSessionId != null
        ? list?.querySelector(`[data-session-id="${selectedSessionId}"]`)
        : null;
    setPillY(
      list && row ? row.getBoundingClientRect().top - list.getBoundingClientRect().top : null,
    );
  }, [selectedSessionId, sections, collapsed, searching]);

  const selectedSession = sessions.find((s) => s.session_id === selectedSessionId);

  const renderSessionHeader = (session: MonitorSession) => (
    <div className="px-4 py-3 border-b border-accent/10 shrink-0">
      <div className="flex items-center justify-between gap-2">
        {session.execution_mode === "acp" && session.agent_id ? (
          <Tooltip>
            <TooltipTrigger render={<span className="shrink-0 inline-flex" />}>
              <AgentIcon
                agent={{ id: session.agent_id, icon: agentIcons?.[session.agent_id] }}
                className="size-10 rounded-sm"
              />
            </TooltipTrigger>
            <TooltipContent>{agentNames?.[session.agent_id] ?? session.agent_id}</TooltipContent>
          </Tooltip>
        ) : (
          <Tooltip>
            <TooltipTrigger
              render={
                <span className="w-10 h-10 rounded-sm shrink-0 bg-muted/40 border border-border flex items-center justify-center" />
              }
            >
              {session.execution_mode === "files" ? (
                <FolderOpen className="w-5 h-5 text-accent" />
              ) : (
                <Terminal className="w-5 h-5 text-accent" />
              )}
            </TooltipTrigger>
            <TooltipContent>
              {session.execution_mode === "files" ? "Files session" : "Terminal session"}
            </TooltipContent>
          </Tooltip>
        )}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            {session.execution_mode === "acp" && session.acp_session_id ? (
              <Tooltip disabled={renamingSessionId === session.session_id} trackCursorAxis="x">
                <TooltipTrigger
                  render={
                    <input
                      ref={renameInputRef}
                      className="text-sm font-semibold bg-transparent border border-transparent rounded px-1 -mx-1 outline-none hover:border-border/50 focus:border-border/70 focus:bg-foreground/7 transition-colors cursor-default focus:cursor-text min-w-0 flex-1 overflow-hidden whitespace-nowrap mask-[linear-gradient(to_right,black_calc(100%-3rem),transparent)]"
                      value={
                        renamingSessionId === session.session_id
                          ? renameValue
                          : (session.session_name ??
                            session.task_name ??
                            session.branch_name ??
                            "Interactive session")
                      }
                      onFocus={() => {
                        setRenamingSessionId(session.session_id);
                        setRenameValue(
                          session.session_name ?? session.task_name ?? session.branch_name ?? "",
                        );
                        requestAnimationFrame(() => renameInputRef.current?.select());
                      }}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") renameInputRef.current?.blur();
                        if (e.key === "Escape") {
                          renameCanceledRef.current = true;
                          renameInputRef.current?.blur();
                        }
                      }}
                      onBlur={() => commitRename(session)}
                    />
                  }
                />
                <TooltipContent>Click to rename</TooltipContent>
              </Tooltip>
            ) : (
              <h3 className="text-sm font-semibold flex-1 overflow-hidden whitespace-nowrap mask-[linear-gradient(to_right,black_calc(100%-3rem),transparent)]">
                {session.session_name ??
                  session.task_name ??
                  session.branch_name ??
                  "Interactive session"}
              </h3>
            )}
          </div>
          <div className="flex items-center gap-2 mt-0.5">
            <RoleChip session={session} profileNames={profileNames} />
            <BotChip bot={botOf(session)} />
            {session.execution_mode !== "files" && selectedActivityInfo?.status === "stale" ? (
              <>
                <span className="text-xs text-destructive truncate">
                  Connection lost, agent may be stuck
                </span>
                <button
                  onClick={() =>
                    cancelSession.mutate({
                      sessionId: session.session_id,
                      executionMode: session.execution_mode,
                    })
                  }
                  disabled={cancelSession.isPending}
                  className="shrink-0 rounded px-2 py-0.5 text-xs font-medium border border-destructive/40 text-destructive hover:bg-destructive/20 transition-colors disabled:opacity-50"
                >
                  Force end session
                </button>
              </>
            ) : (
              <>
                {session.execution_mode === "acp" && (
                  <>
                    <span
                      className={cn(
                        "inline-block w-2 h-2 rounded-full shrink-0",
                        getStatusDot(session, selectedActivityInfo),
                      )}
                    />
                    <span className="text-xs text-muted-foreground shrink-0">
                      {selectedActivityInfo ? getStatusLabel(selectedActivityInfo) : "Starting…"}
                    </span>
                    {selectedActivityInfo && (
                      <ElapsedTime
                        status={selectedActivityInfo.status}
                        stateChangedAt={selectedActivityInfo.stateChangedAt}
                      />
                    )}
                  </>
                )}
                {session.branch_name && (
                  <span className="flex items-center gap-1 min-w-0 text-xs text-muted-foreground">
                    <GitBranch className="w-3 h-3 shrink-0" />
                    <span className="font-mono truncate">{session.branch_name}</span>
                  </span>
                )}
              </>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {session.execution_mode === "acp" && session.acp_session_id && projectId != null && (
            <ReloadSessionButton
              sessionId={session.session_id}
              projectId={projectId}
              onReloaded={onSelect}
            />
          )}
          {session.execution_mode === "acp" && (
            <SessionUsageMeters
              sessionId={session.session_id}
              agentId={session.agent_id ?? null}
              acpSessionId={session.acp_session_id ?? null}
              connection={connection}
            />
          )}
          {onClose && (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
              onClick={() => onClose(session)}
            >
              <X className="w-4 h-4" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-full">
      {/* Sidebar */}
      <div
        data-state={state}
        data-collapsible={state === "collapsed" ? "icon" : ""}
        onTransitionEnd={(e) => {
          if (e.propertyName === "width") setRailExpanded(e.currentTarget.matches(":hover"));
        }}
        onMouseLeave={() => setRailExpanded(false)}
        className="group session-sidebar flex flex-col shrink-0 overflow-hidden transition-[width] duration-220 [transition-timing-function:cubic-bezier(0.4,0,0.2,1)]"
      >
        <SidebarContent className="gap-0">
          {filteredSessions.length === 0 && (
            <div className="flex justify-center py-8 text-muted-foreground/30">
              <BotOff className="size-8" strokeWidth={1.5} />
            </div>
          )}
          <div ref={listRef} className="relative">
            {pillY != null && (
              <motion.div
                aria-hidden
                className="glass-pill absolute inset-x-1 top-1 h-12 rounded-xl"
                initial={false}
                animate={{ y: pillY }}
                transition={{ type: "spring", stiffness: 400, damping: 35 }}
              />
            )}
            <SidebarMenu className="relative gap-0">
              {sections.map((section) => {
                const sectionSessions = section.groups.flatMap((g) => g.sessions);
                const rooted = section.key === "yours";
                const sectionOpen = rooted || searching || !collapsed.has(section.key);
                return (
                  <Fragment key={section.key}>
                    {!rooted && (
                      <ListHeader
                        open={sectionOpen}
                        onToggle={() => toggleCollapsed(section.key)}
                        ranks={sectionSessions.map(rankOf)}
                        className="h-8 pt-2 text-[11px] font-semibold uppercase tracking-wide"
                      >
                        {section.label}
                        <span className="font-normal opacity-70">{sectionSessions.length}</span>
                      </ListHeader>
                    )}
                    {sectionOpen &&
                      section.groups.map((group) => {
                        const first = group.sessions[0];
                        const row = (session: MonitorSession, groupTitle?: string) => (
                          <SessionRow
                            key={session.session_id}
                            session={session}
                            isSelected={session.session_id === selectedSessionId}
                            onSelect={onSelect}
                            onClose={state === "collapsed" && !railExpanded ? undefined : onClose}
                            agentIcons={agentIcons}
                            agentNames={agentNames}
                            profileNames={profileNames}
                            runOrdinal={runOf(session)?.ordinal ?? undefined}
                            groupTitle={groupTitle}
                          />
                        );
                        const bot = group.bot && bots?.find((b) => b.id === group.bot?.id);
                        if (bot && projectId != null && projectPath != null)
                          return (
                            <BotCard
                              key={group.key}
                              bot={bot}
                              sessions={group.sessions}
                              open={searching || !collapsed.has(group.key)}
                              onToggle={() => toggleCollapsed(group.key)}
                              rankOf={rankOf}
                              runOf={runOf}
                              selectedSessionId={selectedSessionId}
                              onSelect={onSelect}
                              onClose={state === "collapsed" && !railExpanded ? undefined : onClose}
                              agentName={agentNames?.[bot.agent_id] ?? bot.agent_id}
                              projectId={projectId}
                              projectPath={projectPath}
                              connection={connection}
                            />
                          );
                        if (group.sessions.length === 1 && !group.bot) return row(first);
                        const title = group.bot?.name ?? runOf(first)?.automation_name ?? "";
                        const groupRanks = group.sessions.map(rankOf);
                        // Something waiting on the user opens its group, folded or not.
                        const groupOpen =
                          searching || groupRanks.includes(0) || !collapsed.has(group.key);
                        return (
                          <Fragment key={group.key}>
                            <ListHeader
                              open={groupOpen}
                              onToggle={() => toggleCollapsed(group.key)}
                              ranks={groupRanks}
                              className="py-1 text-[13px] font-medium"
                            >
                              {group.bot && <BotAvatar color={group.bot.color} size="xs" />}
                              <span className="truncate">{title}</span>
                            </ListHeader>
                            {groupOpen && group.sessions.map((session) => row(session, title))}
                          </Fragment>
                        );
                      })}
                  </Fragment>
                );
              })}
            </SidebarMenu>
          </div>
        </SidebarContent>
      </div>

      {/* Content pane */}
      <div className="flex-1 flex flex-col min-w-0 relative">
        {/* ACP panels always mounted so state survives navigation */}
        {sessions
          .filter((s) => s.execution_mode === "acp")
          .map((s) => (
            <div
              key={s.session_id}
              className={cn(
                "flex-1 flex flex-col min-h-0",
                s.session_id !== selectedSessionId && "hidden",
              )}
            >
              <AgentActivityPanel
                sessionId={s.session_id}
                agentId={s.agent_id ?? null}
                connection={connection}
                isSelected={s.session_id === selectedSessionId}
                isNewSession={s.session_id === newSessionId}
                headerSlot={s.session_id === selectedSessionId ? renderSessionHeader(s) : null}
                onSpawnShell={
                  onSpawnShell
                    ? () => onSpawnShell(s.branch_name ?? null, s.task_id ?? null, true, s.cwd)
                    : undefined
                }
              />
            </div>
          ))}

        {/* Always mounted for the same reason, and here that state includes an unsaved draft. */}
        {sessions
          .filter((s): s is FileSession => s.execution_mode === "files")
          .map((s) => (
            <div
              key={s.session_id}
              className={cn(
                "flex-1 flex flex-col min-h-0",
                s.session_id !== selectedSessionId && "hidden",
              )}
            >
              <div className="flex flex-col flex-1 min-h-0 mr-[7px] rounded-t-xl border-t border-l border-r inner-glass overflow-hidden">
                {s.session_id === selectedSessionId && renderSessionHeader(s)}
                <div className="relative flex-1 min-h-0">
                  <FileSessionPanel
                    session={s}
                    connection={connection}
                    isActive={s.session_id === selectedSessionId}
                  />
                </div>
              </div>
            </div>
          ))}

        {selectedSession?.execution_mode === "pty" && (
          <div className="flex-1 flex flex-col min-h-0">
            <div className="flex flex-col flex-1 min-h-0">
              <div className="flex flex-col flex-1 min-h-0 mr-[7px] rounded-t-xl border-t border-l border-r inner-glass overflow-hidden">
                {renderSessionHeader(selectedSession)}
                <div className="relative flex-1 min-h-0">
                  <div className="absolute inset-0">
                    <TerminalComponent
                      key={selectedSession.session_id}
                      sessionId={selectedSession.session_id}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
        {!selectedSession && (
          <div className="flex-1 flex flex-col min-h-0">
            <div className="flex flex-col flex-1 min-h-0">
              <div className="flex flex-col flex-1 min-h-0 rounded-t-xl border-t border-l border-r inner-glass overflow-hidden">
                {emptyState ?? (
                  <Empty>
                    <EmptyDescription>Select a session to view its activity</EmptyDescription>
                  </Empty>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
