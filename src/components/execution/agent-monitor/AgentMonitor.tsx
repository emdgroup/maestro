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
  BotOff,
  ChevronDown,
  ChevronLeft,
  FolderOpen,
  GitBranch,
  RotateCw,
  Terminal,
  X,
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
import { SuggestedTitle } from "./SuggestedTitle";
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
import { useAutomationRunsQuery } from "@/services/automation.service";
import { useAsksQuery, useBotsQuery } from "@/services/bot.service";
import { BotAvatar, LiveBotAvatar } from "@/components/common/BotAvatar";
import { awake, moodOfActivity } from "@/hooks/useBotMood";
import { ACTIVITY_DOT } from "@/components/execution/shared/activityStatus";
import { ElapsedTime } from "@/components/execution/shared/ElapsedTime";
import { useNavigate } from "@/store/navigationStore";
import { homeChatOf, useTalkTo } from "@/hooks/useTalkTo";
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

/**
 * The ring around a session's avatar. While an agent is busy it is a filled square that the opaque
 * icon covers. A bot's face has nothing behind it and plays being busy itself, so it goes without.
 */
function getAvatarRingClass(
  activityInfo: SessionActivityInfo | undefined,
  isBot = false,
): string | null {
  if (!activityInfo) return null;
  const { status, seen } = activityInfo;
  if (isBot && (status === "thinking" || status === "acting" || status === "spawning")) return null;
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
  /** The bot that started this session's task, whose face it wears instead of its agent's. */
  bot?: Bot;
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
  bot,
}: SessionRowProps) {
  const activityInfo = useSessionActivity(session.session_id);
  const ringClass =
    session.execution_mode === "acp" ? getAvatarRingClass(activityInfo, bot != null) : null;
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
                <div
                  className={cn(
                    "pr-avatar-icon w-8 h-8 rounded-md overflow-hidden relative",
                    !bot && "bg-card",
                  )}
                >
                  {bot ? (
                    <BotAvatar
                      bot={bot}
                      mood={
                        isSelected
                          ? awake(moodOfActivity(activityInfo))
                          : moodOfActivity(activityInfo)
                      }
                      className="size-8 rounded-md"
                    />
                  ) : session.execution_mode === "acp" && session.agent_id ? (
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
              <div
                className={cn(
                  "flex items-baseline justify-between gap-2 min-w-0",
                  // Clear of the close button, which only shows on hover.
                  onClose && "group-hover/menu-item:pr-8",
                )}
              >
                <span ref={nameRef} className="session-item-name text-sm font-medium truncate">
                  {name}
                </span>
                {/* An automation's run number, which matches its entry in run history. */}
                {groupLabel == null && runOrdinal != null && (
                  <span className="text-xs font-mono text-muted-foreground/40 shrink-0 group-hover/menu-item:hidden">
                    #{runOrdinal}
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
        // the elapsed time was. Opacity lives on the wrapper so the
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

const DOCK_HEIGHT_KEY = "maestro.agents.botDockHeight";
/** A bot's row and the dock's header, in pixels: the dock starts four rows tall. */
const DOCK_ROW = 48;
/** Room above and below the dock's rows, or the scrolling list cuts off the selected pill's shadow. */
const DOCK_PAD_TOP = 6;
const DOCK_PAD = DOCK_PAD_TOP + 10;
const DOCK_HEADER = 36;

/** What a bot is doing now, in a few words, from its most pressing session. */
function botDoing(bot: Bot, session: MonitorSession | undefined, run: AutomationRun | undefined) {
  if (!session) return null;
  if (!run) return "Replying";
  if (run.automation_id === `look-around-${bot.id}`) return "Patrolling";
  if (run.automation_id === `memory-tidy-${bot.id}`) return "Tidying its memory";
  if (run.automation_id === `wake-${bot.id}`) return "Waking up";
  return `Running ${run.automation_name}`;
}

/** One bot in the dock. Clicking it opens its Home chat. */
function BotRow({
  bot,
  sessions,
  asks,
  rankOf,
  runOf,
  selected,
  projectId,
  onTalk,
}: {
  bot: Bot;
  /** The bot's sessions, most pressing first. */
  sessions: MonitorSession[];
  /** Its open questions, which wait on the user with no session open. */
  asks: number;
  rankOf: (session: MonitorSession) => number;
  runOf: (session: MonitorSession) => AutomationRun | undefined;
  selected: boolean;
  projectId: number;
  onTalk: (bot: Bot) => void;
}) {
  const navigate = useNavigate();
  const ringClass = getAvatarRingClass(useSessionActivity(sessions[0]?.session_id), true);
  const waiting = sessions.filter((s) => rankOf(s) === 0).length + asks;
  const busy = sessions.find((s) => rankOf(s) === 1);
  const status =
    waiting > 0
      ? waiting === 1
        ? "1 needs you"
        : `${waiting} need you`
      : (botDoing(bot, busy, busy && runOf(busy)) ?? "Idle");
  return (
    <li
      data-bot-row={bot.id}
      onClick={() => onTalk(bot)}
      className={cn(
        "relative mx-1 flex h-12 cursor-pointer items-center rounded-xl",
        !selected && "hover:bg-foreground/6",
      )}
    >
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
          <LiveBotAvatar
            bot={bot}
            projectId={projectId}
            selected={selected}
            className="relative size-8 rounded-md"
          />
        </button>
      </div>
      <div className="session-text-col flex min-w-0 flex-1 items-center gap-1 pr-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{bot.name}</div>
          <div
            className={cn(
              "truncate text-xs text-muted-foreground",
              waiting > 0 && "font-medium text-warning",
              waiting === 0 && busy && "text-info",
            )}
          >
            {status}
          </div>
        </div>
      </div>
    </li>
  );
}

/**
 * The project's bots, docked under the session list and apart from it, one row each. The handle
 * above sets how much of the list they take, four rows to start with, kept across restarts.
 */
function BotDock({
  bots,
  sessionsOf,
  asksOf,
  rankOf,
  runOf,
  selectedBotId,
  open,
  onToggle,
  projectId,
  projectPath,
  connection,
}: {
  bots: Bot[];
  sessionsOf: (bot: Bot) => MonitorSession[];
  asksOf: (bot: Bot) => number;
  rankOf: (session: MonitorSession) => number;
  runOf: (session: MonitorSession) => AutomationRun | undefined;
  selectedBotId: string | undefined;
  open: boolean;
  onToggle: () => void;
  projectId: number;
  projectPath: string;
  connection: ConnectionKey;
}) {
  const talkTo = useTalkTo(projectId, projectPath, connection);
  const selectedIndex = bots.findIndex((bot) => bot.id === selectedBotId);
  const dockRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [height, setHeight] = useState(
    () => Number(localStorage.getItem(DOCK_HEIGHT_KEY)) || DOCK_ROW * 4 + DOCK_PAD,
  );
  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    // From the height the list shows, not the stored cap: a cap above its content moves nothing
    // until it is dragged below it. Nor does the list grow past its content.
    const list = listRef.current;
    const startHeight = list?.clientHeight ?? height;
    const room = Math.min(
      (dockRef.current?.parentElement?.clientHeight ?? 600) - DOCK_HEADER - 96,
      list?.scrollHeight ?? Infinity,
    );
    let next = startHeight;
    const move = (ev: PointerEvent) => {
      next = Math.round(
        Math.min(Math.max(startHeight - (ev.clientY - startY), DOCK_ROW + DOCK_PAD), room),
      );
      setHeight(next);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      localStorage.setItem(DOCK_HEIGHT_KEY, String(next));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return (
    <div ref={dockRef} className="relative shrink-0">
      {/* An inset hairline rather than a full-width border, with a grip to drag while open. */}
      <div
        role={open ? "separator" : undefined}
        aria-orientation={open ? "horizontal" : undefined}
        aria-label={open ? "Resize the bots list" : undefined}
        onPointerDown={open ? startDrag : undefined}
        className={cn(
          "group/grip absolute inset-x-0 -top-1.5 z-10 flex h-3 items-center justify-center",
          open && "cursor-row-resize",
        )}
      >
        <div className="absolute inset-x-3.5 h-px bg-foreground/8" />
        {open && (
          <div className="relative h-1 w-7 rounded-full bg-foreground/15 transition-colors group-hover/grip:bg-foreground/30 group-active/grip:bg-foreground/40" />
        )}
      </div>
      <ul>
        <ListHeader
          open={open}
          onToggle={onToggle}
          ranks={bots.flatMap((bot) => sessionsOf(bot).map(rankOf))}
          className="h-9 text-[11px] font-semibold uppercase tracking-wide"
        >
          Bots
          <span className="font-normal opacity-70">{bots.length}</span>
        </ListHeader>
      </ul>
      {open && (
        <ul
          ref={listRef}
          className="relative overflow-y-auto"
          style={{
            maxHeight: height,
            paddingTop: DOCK_PAD_TOP,
            paddingBottom: DOCK_PAD - DOCK_PAD_TOP,
          }}
        >
          {/* The same glass pill the session list slides under its selected row. */}
          {selectedIndex >= 0 && (
            <motion.li
              aria-hidden
              className="glass-pill absolute inset-x-1 h-12 rounded-xl border border-accent/25!"
              style={{ top: DOCK_PAD_TOP }}
              initial={false}
              animate={{ y: selectedIndex * DOCK_ROW }}
              transition={{ type: "spring", stiffness: 400, damping: 35 }}
            />
          )}
          {bots.map((bot) => (
            <BotRow
              key={bot.id}
              bot={bot}
              sessions={sessionsOf(bot)}
              asks={asksOf(bot)}
              rankOf={rankOf}
              runOf={runOf}
              selected={bot.id === selectedBotId}
              projectId={projectId}
              onTalk={talkTo.talk}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

/** A run's way back to the bot's Home chat, ahead of its name. The label is fixed: a bot's name can be long, and its avatar is right beside it. */
function BotBackButton({
  bot,
  projectId,
  projectPath,
  connection,
}: {
  bot: Bot;
  projectId: number;
  projectPath: string;
  connection: ConnectionKey;
}) {
  const talkTo = useTalkTo(projectId, projectPath, connection);
  return (
    <Button
      variant="ghost"
      size="sm"
      className="h-8 shrink-0 gap-1 px-2 text-xs text-muted-foreground"
      disabled={talkTo.starting}
      title={`Back to ${bot.name}'s Home chat`}
      onClick={() => talkTo.talk(bot)}
    >
      <ChevronLeft className="size-3.5" />
      Home chat
    </Button>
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
              // Not `mutate`'s own callback: the reload drops the old session, whose header holds
              // this button, so it unmounts first and that callback would never run.
              reloadSession
                .mutateAsync({ sessionId, projectId })
                .then((reloaded) => {
                  if (reloaded === sessionId) return;
                  onReloaded(reloaded);
                  releaseSession(sessionId);
                })
                .catch(() => {});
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
  /** The project's repository, where "Talk to" opens a bot's Home chat. */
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
  /** A bot's runs, shown in its Home chat's Bot tab. The run UI belongs to the views. */
  botRuns?: (bot: Bot) => ReactNode;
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
  botRuns,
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
  const { data: asks } = useAsksQuery(projectId ?? null);
  // A deleted bot's sessions go back to where they would be without one.
  const botOf = useCallback(
    (session: MonitorSession) => {
      const botId = "bot_id" in session ? session.bot_id : null;
      return botId == null ? undefined : bots?.find((b) => b.id === botId);
    },
    [bots],
  );
  // A task's session stays with its task even when a bot started the task.
  const botSessionOf = useCallback(
    (session: MonitorSession) => (session.task_id == null ? botOf(session) : undefined),
    [botOf],
  );
  // Each bot's Home chat, by session id: where its runs show between the messages.
  const homeChats = useMemo(
    () =>
      new Map(
        (bots ?? []).flatMap((bot) => {
          const chat = homeChatOf(bot.id, sessions, runs ?? []);
          return chat ? [[chat.session_id, bot] as const] : [];
        }),
      ),
    [bots, sessions, runs],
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
        !botSessionOf(s) &&
        (search.trim() === "" ||
          (s.session_name ?? s.task_name ?? s.branch_name ?? "Interactive")
            .toLowerCase()
            .includes(search.toLowerCase())),
    );
  }, [sessions, search, botSessionOf]);
  const sections = useMemo(
    () =>
      groupSessions(
        filteredSessions,
        (session) => {
          const run = runOf(session);
          return run ? { id: run.automation_id, name: run.automation_name } : undefined;
        },
        rankOf,
      ),
    [filteredSessions, runOf, rankOf],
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

  const renderSessionHeader = (session: MonitorSession) => {
    const bot = botSessionOf(session);
    const asBot = botOf(session);
    const isHomeChat = homeChats.has(session.session_id);
    const botActions = bot && projectId != null && projectPath != null;
    // Out of the way while the user types a name of their own. Never for a bot's session, which
    // keeps its name.
    const suggestedTitle =
      session.execution_mode === "acp" && !asBot && renamingSessionId !== session.session_id
        ? session.suggested_title
        : null;
    return (
      <div className="px-4 py-3 border-b border-accent/10 shrink-0">
        <div className="flex items-center justify-between gap-2">
          {botActions && !isHomeChat && (
            <BotBackButton
              bot={bot}
              projectId={projectId}
              projectPath={projectPath}
              connection={connection}
            />
          )}
          {asBot ? (
            // A bot's session wears the bot's face; its title and the agent it runs on are in the
            // tooltip.
            <BotAvatar
              bot={asBot}
              mood={awake(moodOfActivity(selectedActivityInfo))}
              className="size-10 rounded-[11px]"
              hint={`${asBot.title} on ${
                agentNames?.[session.agent_id ?? ""] ?? session.agent_id ?? "its agent"
              }`}
            />
          ) : session.execution_mode === "acp" && session.agent_id ? (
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
              {/* A bot's session keeps the name it was given: its Bot tab finds the memory lines
                  the session wrote by that name. */}
              {session.execution_mode === "acp" && session.acp_session_id && !asBot ? (
                <Tooltip disabled={renamingSessionId === session.session_id} trackCursorAxis="x">
                  <TooltipTrigger
                    render={
                      <input
                        ref={renameInputRef}
                        className={cn(
                          "text-sm font-semibold bg-transparent border border-transparent rounded px-1 -mx-1 outline-none hover:border-border/50 focus:border-border/70 focus:bg-foreground/7 transition-colors cursor-default focus:cursor-text min-w-0 overflow-hidden whitespace-nowrap",
                          suggestedTitle
                            ? "field-sizing-content max-w-[45%] shrink-0 text-ellipsis"
                            : "flex-1 mask-[linear-gradient(to_right,black_calc(100%-3rem),transparent)]",
                        )}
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
              {suggestedTitle &&
                session.agent_id &&
                session.acp_session_id &&
                projectId != null && (
                  <SuggestedTitle
                    title={suggestedTitle}
                    projectId={projectId}
                    agentId={session.agent_id}
                    acpSessionId={session.acp_session_id}
                    connection={connection}
                  />
                )}
            </div>
            <div className="flex items-center gap-2 mt-0.5">
              <RoleChip session={session} profileNames={profileNames} />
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
            {/* A bot's session is not closed by hand: its Home chat lasts, and a finished run's
                is ended by the idle sweep. Leaving it is picking anything else. */}
            {onClose && !asBot && (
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
  };

  const dockSessions = useMemo(() => {
    const byBot = new Map<string, MonitorSession[]>();
    for (const session of sessions) {
      const bot = botSessionOf(session);
      if (bot) byBot.set(bot.id, [...(byBot.get(bot.id) ?? []), session]);
    }
    for (const list of byBot.values()) list.sort((a, b) => rankOf(a) - rankOf(b));
    return byBot;
  }, [sessions, botSessionOf, rankOf]);
  const selectedBotId = selectedSession && botSessionOf(selectedSession)?.id;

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
                className="glass-pill absolute inset-x-1 top-1 h-12 rounded-xl border border-accent/25!"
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
                            bot={botOf(session)}
                          />
                        );
                        if (group.sessions.length === 1) return row(first);
                        const title = runOf(first)?.automation_name ?? "";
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
        {bots && bots.length > 0 && projectId != null && projectPath != null && (
          <BotDock
            bots={bots}
            sessionsOf={(bot) => dockSessions.get(bot.id) ?? []}
            asksOf={(bot) => (asks ?? []).filter((ask) => ask.bot_id === bot.id).length}
            rankOf={rankOf}
            runOf={runOf}
            selectedBotId={selectedBotId}
            open={!collapsed.has("bots")}
            onToggle={() => toggleCollapsed("bots")}
            projectId={projectId}
            projectPath={projectPath}
            connection={connection}
          />
        )}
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
                botRuns={(() => {
                  const bot = homeChats.get(s.session_id);
                  return bot && botRuns?.(bot);
                })()}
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
