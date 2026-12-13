import { useRef, useState, type ReactNode } from "react";
import { Check, Eye, EyeOff, Pencil, ServerOff, TriangleAlert } from "lucide-react";
import { CONNECTION_ICONS, type HomeConnection } from "@/components/home/useHomeConnections";
import { useSshReachable, useUpdateSshConnection } from "@/services/connection.service";
import { useHomeStore } from "@/store/homeStore";
import type { ConnectionPhase } from "@/store/homeStore";
import { usePreflightToolChecks } from "@/store/configStore";
import type { Bot, ToolCheckEntry } from "@/types/bindings";
import { BotAvatar } from "@/components/common/BotAvatar";
import { plural } from "@/lib/format-utils";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/ui/tooltip";
import { Popover, PopoverContent, PopoverTrigger } from "@/ui/popover";
import {
  AddProjectTile,
  ProjectChip,
  ProjectTile,
  projectStatus,
} from "@/components/home/ProjectTile";
import type { ProjectCard } from "@/components/home/ProjectTile";
import {
  attach,
  connect,
  HOST_KEY_CHANGED,
  isHostKeyChanged,
  recheckTools,
  signIn,
  useSetToolPathMutation,
} from "@/services/connection.service";
import { getErrorMessage } from "@/lib/error-utils";
import { Button } from "@/ui/button";
import { Checkbox } from "@/ui/checkbox";
import { Spinner } from "@/ui/spinner";
import { toast } from "sonner";

const SERVER_BUSY = "server_busy: ";

const setPhase = (id: string, phase: ConnectionPhase) =>
  useHomeStore.getState().setPhase(id, phase);

export interface ConnectionPanelProps {
  connection: HomeConnection;
  phase: ConnectionPhase;
  /** Null until the first summary arrives. */
  projects: ProjectCard[] | null;
  runningAutomations: number;
  minimized: boolean;
  onToggleMinimized: () => void;
  openingProject: number | null;
  onOpenProject: (project: ProjectCard) => void;
  onRemoveProject: (project: ProjectCard) => void;
  onAddProject: () => void;
  menu: ReactNode;
  /** The connection's bots, its line before the status; none shows no line. */
  bots?: { list: Bot[]; questions: number; suggestions: number };
  onOpenBots?: () => void;
}

/** The quiet way into the connection's Bots dashboard: avatars, then what waits on the user. */
function BotsLine({
  bots,
  onOpen,
}: {
  bots: NonNullable<ConnectionPanelProps["bots"]>;
  onOpen?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex cursor-pointer items-center gap-2 hover:text-foreground"
    >
      <span className="flex -space-x-1.5">
        {bots.list.slice(0, 3).map((bot) => (
          <BotAvatar key={bot.id} color={bot.color} size="xs" className="ring-2 ring-card" />
        ))}
      </span>
      <span>
        {bots.questions > 0 && (
          <>
            <span className="text-amber-600 dark:text-amber-400">
              {plural(bots.questions, "question")}
            </span>
            {" · "}
          </>
        )}
        {plural(bots.suggestions, "suggestion")} ›
      </span>
    </button>
  );
}

/** The three steps of attaching, inline under the header. */
function ConnectingSteps({
  connection,
  step,
  starting,
}: {
  connection: HomeConnection;
  step: number;
  starting?: boolean;
}) {
  const steps = [
    connection.key.type === "ssh" ? "Signing in" : `Reaching ${connection.name}`,
    starting ? "Starting the Maestro server" : "Reaching the Maestro server",
    "Reading projects",
  ];
  return (
    <div className="mt-4 flex items-center gap-5 text-xs">
      {steps.map((label, index) => (
        <span
          key={label}
          className={cn("flex items-center gap-1.5", index > step && "text-muted-foreground")}
        >
          {index < step ? (
            <Check className="size-3.5 text-emerald-600" />
          ) : index === step ? (
            <Spinner className="size-3.5" />
          ) : (
            <span className="inline-block size-1.5 rounded-full bg-foreground/20" />
          )}
          {label}
        </span>
      ))}
    </div>
  );
}

function SignInForm({
  connection,
  error,
}: {
  connection: HomeConnection & { key: { type: "ssh" } };
  error: string | null;
}) {
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const host = connection.detail;
  return (
    <form
      className="mt-4 max-w-[520px] animate-in fade-in-0 slide-in-from-top-1"
      onSubmit={(event) => {
        event.preventDefault();
        void signIn(connection.key, password, remember, host);
      }}
    >
      <div key={error ?? ""} className={cn("flex gap-2", error && "animate-shake")}>
        <div className="relative flex-1">
          <input
            type={showPassword ? "text" : "password"}
            autoFocus
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder={`Password for ${host}`}
            aria-label={`Password for ${host}`}
            autoComplete="current-password"
            className="home-field h-10 w-full rounded-xl pr-10 pl-3.5 text-sm"
          />
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            className="absolute inset-y-0 right-0 grid w-10 cursor-pointer place-items-center text-muted-foreground hover:text-foreground"
          >
            {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
        <Button type="submit" className="h-10 cursor-pointer rounded-xl px-4 text-xs">
          Sign in
        </Button>
        <button
          type="button"
          onClick={() => setPhase(connection.id, { kind: "idle" })}
          className="h-10 cursor-pointer rounded-xl px-3 text-xs text-muted-foreground hover:bg-foreground/10"
        >
          Cancel
        </button>
      </div>
      <div className="mt-2 flex items-center gap-4 text-[11px] text-muted-foreground">
        <label className="flex items-center gap-1.5">
          <Checkbox checked={remember} onCheckedChange={setRemember} />
          Remember in the system keychain
        </label>
        {error ? (
          <span className="text-rose-600 dark:text-rose-400">{error}</span>
        ) : (
          <span>Or use a key: ⋯ › Change sign-in</span>
        )}
      </div>
    </form>
  );
}

/** A connect that stopped short: the server is busy with another build, or the SSH host key changed. */
function FailedBody({
  connection,
  phase,
}: {
  connection: HomeConnection;
  phase: Extract<ConnectionPhase, { kind: "failed" }>;
}) {
  const busy = phase.error.startsWith(SERVER_BUSY);
  const pill =
    "home-pill cursor-pointer rounded-full px-3 py-1.5 text-xs text-foreground hover:bg-foreground/10";
  return (
    <div className="mt-4 space-y-2 text-xs text-muted-foreground">
      <p className="text-rose-600 dark:text-rose-400">
        {busy
          ? phase.error.slice(SERVER_BUSY.length)
          : isHostKeyChanged(phase.error)
            ? phase.error.slice(HOST_KEY_CHANGED.length)
            : phase.error}
      </p>
      <div className="flex gap-2">
        {busy && (
          <button type="button" className={pill} onClick={() => void attach(connection.key, true)}>
            Update anyway
          </button>
        )}
        <button type="button" className={pill} onClick={() => void connect(connection.key)}>
          Try again
        </button>
      </div>
    </div>
  );
}

/** One missing tool in the warning popover: what is lost, and the two ways out of it. */
function MissingTool({ connection, tool }: { connection: HomeConnection; tool: ToolCheckEntry }) {
  const [path, setPath] = useState("");
  const setToolPath = useSetToolPathMutation(connection.key);
  return (
    <div className="space-y-2 text-[11px]">
      <div>
        <div className="text-xs font-medium">
          {tool.tool} is missing on {connection.name}
        </div>
        {tool.required_by.length > 0 && (
          <p className="mt-0.5 text-muted-foreground">Needed by {tool.required_by.join(", ")}</p>
        )}
      </div>
      <p>
        <span className="font-medium">Not installed?</span>{" "}
        <span className="text-muted-foreground">Install {tool.tool}, then check again.</span>
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setToolPath.mutate({ tool: tool.tool, path: path.trim() });
        }}
      >
        <p>
          <span className="font-medium">Already installed?</span>{" "}
          <span className="text-muted-foreground">
            Maestro did not find it. Enter its full path.
          </span>
        </p>
        <div className="mt-1.5 flex gap-1.5">
          <input
            value={path}
            onChange={(event) => setPath(event.target.value)}
            placeholder={`Full path to ${tool.tool}`}
            aria-label={`Path to ${tool.tool}`}
            className="home-field h-7 min-w-0 flex-1 rounded-lg px-2 text-xs"
          />
          <button
            type="submit"
            disabled={!path.trim() || setToolPath.isPending}
            className="home-pill flex cursor-pointer items-center gap-1 rounded-full px-3 text-xs hover:bg-foreground/10 disabled:cursor-default disabled:opacity-50"
          >
            {setToolPath.isPending && <Spinner className="size-3" />}
            Save
          </button>
        </div>
        {setToolPath.error && (
          <p className="mt-1 text-rose-600 dark:text-rose-400">
            {getErrorMessage(setToolPath.error)}
          </p>
        )}
      </form>
    </div>
  );
}

/**
 * The warning beside `⋯` when tools are missing on a connection that is up. It never blocks: each
 * missing tool leaves a working, degraded connection, so this only says what is lost and how to
 * get it back.
 */
function ToolIssues({ connection }: { connection: HomeConnection }) {
  const missing = usePreflightToolChecks(connection.key).filter((tool) => !tool.available);
  const [checking, setChecking] = useState(false);
  if (missing.length === 0) return null;
  const checkAgain = async () => {
    setChecking(true);
    try {
      await recheckTools(connection.key);
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setChecking(false);
    }
  };
  return (
    <Popover>
      <PopoverTrigger
        aria-label={`${missing.length} issue${missing.length > 1 ? "s" : ""} on ${connection.name}`}
        className="grid size-7 cursor-pointer place-items-center rounded-full text-amber-600 hover:bg-amber-500/10 data-popup-open:bg-amber-500/10 dark:text-amber-400"
      >
        <TriangleAlert className="size-4" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 gap-4 p-3">
        {missing.map((tool) => (
          <MissingTool key={tool.tool} connection={connection} tool={tool} />
        ))}
        <button
          type="button"
          onClick={() => void checkAgain()}
          disabled={checking}
          className="home-pill flex cursor-pointer items-center gap-1.5 self-start rounded-full px-3 py-1 text-xs hover:bg-foreground/10"
        >
          {checking && <Spinner className="size-3" />}
          Check again
        </button>
      </PopoverContent>
    </Popover>
  );
}

function ConnectionName({ connection }: { connection: HomeConnection }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(connection.name);
  const { mutate: rename } = useUpdateSshConnection();
  const save = () => {
    const name = draft.trim();
    if (connection.ssh && name && name !== connection.name) {
      rename({ connectionId: connection.ssh.id, displayName: name });
    }
    setEditing(false);
  };
  if (editing) {
    return (
      <input
        autoFocus
        value={draft}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter") save();
          if (event.key === "Escape") setEditing(false);
        }}
        aria-label="Connection name"
        className="home-field -ml-2 h-7 w-60 rounded-lg px-2 text-lg font-semibold tracking-[-0.025em]"
      />
    );
  }
  return (
    <div className="flex items-center gap-1">
      <div className="text-lg leading-tight font-semibold tracking-[-0.025em]">
        {connection.name}
      </div>
      {connection.ssh && (
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-label="Rename"
                onClick={() => {
                  setDraft(connection.name);
                  setEditing(true);
                }}
                className="grid size-6 cursor-pointer place-items-center rounded-md text-muted-foreground opacity-0 transition-opacity group-hover/panel:opacity-100 hover:bg-foreground/10 hover:text-foreground focus-visible:opacity-100"
              />
            }
          >
            <Pencil className="size-3.5" />
          </TooltipTrigger>
          <TooltipContent>
            <p className="text-xs">Rename</p>
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}

/**
 * One connection on Home. Connected, it lists its projects as tiles (or as one line of chips when
 * minimized); otherwise it is the header alone with a Connect pill, or the state of the attach.
 */
export function ConnectionPanel({
  connection,
  phase,
  projects,
  runningAutomations,
  minimized,
  onToggleMinimized,
  openingProject,
  onOpenProject,
  onRemoveProject,
  onAddProject,
  menu,
  bots,
  onOpenBots,
}: ConnectionPanelProps) {
  const up = phase.kind === "up";
  // Only a not-connected SSH host is probed; once attached, the phase says how it is doing.
  const probe = useSshReachable(
    phase.kind === "idle" && connection.key.type === "ssh" ? connection.key.id : null,
  );
  const offline = phase.kind === "idle" && probe.data === false;
  const Icon = offline ? ServerOff : CONNECTION_ICONS[connection.key.type];
  const [checking, setChecking] = useState(false);
  const panelRef = useRef<HTMLElement>(null);

  const refresh = async () => {
    setChecking(true);
    const { data } = await probe.refetch();
    setChecking(false);
    const panel = panelRef.current;
    if (data !== false || !panel) return;
    panel.classList.remove("animate-shake");
    void panel.offsetWidth;
    panel.classList.add("animate-shake");
  };

  const status =
    phase.kind === "up" ? (
      runningAutomations > 0 ? (
        <span>
          {runningAutomations} automation{runningAutomations > 1 ? "s" : ""} running
        </span>
      ) : null
    ) : phase.kind === "connecting" ? (
      <span>{phase.starting ? "Starting…" : "Connecting…"}</span>
    ) : phase.kind === "stopping" ? (
      <span>Stopping…</span>
    ) : phase.kind === "stopped" ? (
      <span>Server stopped</span>
    ) : phase.kind === "signin" || phase.kind === "failed" ? (
      <span>Not connected</span>
    ) : phase.kind === "unreachable" ? (
      <span className="text-rose-600 dark:text-rose-400">Unreachable</span>
    ) : null;

  // The tiles keep the order Home was drawn in. Opening a project makes it the most recent, and
  // its tile jumping to the front while it zooms open is jarring; the next visit shows the order.
  const [order, setOrder] = useState<string[]>([]);
  const added = (projects ?? []).filter((project) => !order.includes(project.path));
  if (added.length) setOrder([...order, ...added.map((project) => project.path)]);
  const tiles =
    projects && [...projects].sort((a, b) => order.indexOf(a.path) - order.indexOf(b.path));

  let body: ReactNode = null;
  if (up && tiles === null) {
    body = <ConnectingSteps connection={connection} step={2} />;
  } else if (up && tiles && minimized) {
    body = (
      <div
        className="mt-3 flex animate-in gap-2 overflow-hidden fade-in-0"
        style={{ maskImage: "linear-gradient(to right, #000 92%, transparent)" }}
      >
        {[...tiles]
          .sort((a, b) => projectStatus(a).rank - projectStatus(b).rank)
          .map((project) => (
            <ProjectChip
              key={project.path}
              project={project}
              onOpen={() => onOpenProject(project)}
            />
          ))}
      </div>
    );
  } else if (up && tiles) {
    body = (
      <div
        className="mt-4 grid animate-in gap-3 fade-in-0 slide-in-from-top-1"
        style={{ gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))" }}
      >
        {tiles.map((project) => (
          <ProjectTile
            key={project.path}
            project={project}
            opening={openingProject !== null && openingProject === project.projectId}
            onOpen={() => onOpenProject(project)}
            onRemove={() => onRemoveProject(project)}
          />
        ))}
        <AddProjectTile onClick={onAddProject} />
      </div>
    );
  } else if (phase.kind === "signin" && connection.key.type === "ssh") {
    body = (
      <SignInForm
        connection={connection as HomeConnection & { key: { type: "ssh" } }}
        error={phase.error}
      />
    );
  } else if (phase.kind === "connecting") {
    body = <ConnectingSteps connection={connection} step={phase.step} starting={phase.starting} />;
  } else if (phase.kind === "stopping") {
    body = (
      <div className="mt-4 flex items-center gap-1.5 text-xs text-muted-foreground">
        <Spinner className="size-3.5" />
        Stopping the Maestro server. Its agent sessions and automation runs end with it.
      </div>
    );
  } else if (phase.kind === "failed") {
    body = <FailedBody connection={connection} phase={phase} />;
  } else if (phase.kind === "stopped") {
    body = (
      <div className="mt-4 flex items-center gap-3 text-xs text-muted-foreground">
        <span>The Maestro server is stopped. Nothing runs here until it starts.</span>
        <button
          type="button"
          onClick={() => void attach(connection.key)}
          className="home-pill cursor-pointer rounded-full px-3 py-1.5 text-foreground hover:bg-foreground/10"
        >
          Start
        </button>
      </div>
    );
  } else if (phase.kind === "unreachable") {
    body = (
      <div className="mt-4 flex items-center gap-3 text-xs text-muted-foreground">
        <span>Not answering. Its projects keep their state and come back when it does.</span>
        <button
          type="button"
          onClick={() => void connect(connection.key)}
          className="home-pill cursor-pointer rounded-full px-3 py-1.5 text-foreground hover:bg-foreground/10"
        >
          Reconnect
        </button>
      </div>
    );
  }

  return (
    <section
      data-home-connection={connection.id}
      id={`connection-${connection.id}`}
      onClick={(event) => {
        // A click on the panel itself, not on anything in it, folds it to one line of chips.
        if (
          !up ||
          (event.target as Element).closest(
            "a,button,input,form,[role=menu],[data-slot=popover-content]",
          )
        )
          return;
        onToggleMinimized();
      }}
      className={cn(
        "group/panel home-glass rounded-[22px] p-5",
        phase.kind !== "idle" && "col-span-2",
        up && "cursor-pointer",
        (phase.kind === "stopping" ||
          phase.kind === "stopped" ||
          phase.kind === "unreachable" ||
          offline) &&
          "opacity-75",
      )}
      ref={panelRef}
    >
      <div className="flex items-center gap-3">
        {offline ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <span
                  role="img"
                  aria-label="Unreachable"
                  className="home-pill grid size-9 place-items-center rounded-xl text-destructive"
                />
              }
            >
              <Icon className="size-[17px]" />
            </TooltipTrigger>
            <TooltipContent>
              <p className="text-xs">
                Unreachable: no answer from {connection.ssh?.host}:{connection.ssh?.port}
              </p>
            </TooltipContent>
          </Tooltip>
        ) : (
          <span className="home-pill grid size-9 place-items-center rounded-xl text-muted-foreground">
            <Icon className="size-[17px]" />
          </span>
        )}
        <div className="min-w-0">
          <ConnectionName connection={connection} />
          <div className="text-[11px] text-muted-foreground">{connection.detail}</div>
        </div>
        <div className="ml-auto flex items-center gap-4 text-xs text-muted-foreground">
          {offline ? (
            <button
              type="button"
              onClick={() => void refresh()}
              disabled={checking}
              className="home-pill flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-foreground hover:bg-foreground/10"
            >
              {checking && <Spinner className="size-3.5" />}
              {checking ? "Checking…" : "Refresh"}
            </button>
          ) : phase.kind === "idle" ? (
            <button
              type="button"
              onClick={() => void connect(connection.key)}
              className="home-pill cursor-pointer rounded-full px-3 py-1.5 text-foreground hover:bg-foreground/10"
            >
              Connect
            </button>
          ) : (
            <>
              {up && bots && bots.list.length > 0 && <BotsLine bots={bots} onOpen={onOpenBots} />}
              {status}
              {up && <ToolIssues connection={connection} />}
            </>
          )}
          {/* In every phase, so a host that is gone for good can be removed without connecting. */}
          {menu}
        </div>
      </div>
      {body}
    </section>
  );
}
