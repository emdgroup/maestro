import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { toast } from "sonner";
import { drainAcpReplay } from "@/services/execution.service";
import { loadSavedCanvases, saveCanvasSurface } from "@/services/canvas.service";
import { useNavigationStore } from "@/store/navigationStore";
import { useSessionActivityStore } from "@/store/sessionActivityStore";
import { activityReducer, type ActivityAction } from "./activityReducer";
import { INITIAL_ACTIVITY_STATE } from "./types";
import { parsePlanLimits, type PlanLimits } from "./planLimits";
import { isWorkingState } from "./subagentReducer";
import type {
  ActivityState,
  AvailableCommand,
  CanvasSurface,
  ConfigOption,
  CumulativeUsage,
  SessionUpdatePayload,
  UsageState,
} from "./types";
import type { PendingCanvasAwait } from "./canvas/await-matching";

/*
  A live session's state, held outside React.

  The panel that shows a session is unmounted whenever the window leaves its project, for Home or
  for another project, while the session itself keeps running. State owned by the panel went with
  it: the transcript, and worse, a permission request that arrived meanwhile, leaving the agent
  blocked on a prompt nobody could see. The replay buffer cannot cover for it either, since it is
  drained on first mount and then only when the backend takes the session back. So the listeners
  and everything they build live here, one runtime per session, and the panel only subscribes.

  A runtime is dropped once its session has ended and no panel is watching it.
*/

export type AcpPromptCapabilities = {
  embedded_context: boolean;
  image: boolean;
  audio: boolean;
};

export type PendingPermission = { requestId: string; payload: Record<string, unknown> };
export type PendingElicitation = {
  requestId: string;
  message: string;
  payload: Record<string, unknown>;
};

/** A permission or a question the agent is blocked on until the user answers it. */
export type PendingRequest =
  | ({ kind: "permission" } & PendingPermission)
  | ({ kind: "elicitation" } & PendingElicitation);

export type SessionLifecycle = {
  configOptions: ConfigOption[];
  configValues: Record<string, string>;
  usageState: UsageState | null;
  /** The latest plan limits this session's agent reported, which are its account's, not its own. */
  planLimits: PlanLimits | null;
  availableCommands: AvailableCommand[];
  promptCapabilities: AcpPromptCapabilities | null;
  /**
   * Every request the agent is blocked on, oldest first. Several can be open at once (parallel
   * subagents each ask on their own), and the panel shows one of them at a time.
   */
  pendingRequests: PendingRequest[];
  /** The request the user brought forward; the oldest is shown when this is null or answered. */
  shownRequestId: string | null;
  /**
   * Every `canvas_await` the agent is blocked on, oldest first. More than one can be open, and
   * an entry with a `null` surfaceId is answerable from whichever canvas the user acts on.
   */
  pendingCanvasAwaits: PendingCanvasAwait[];
};

export const INITIAL_LIFECYCLE: SessionLifecycle = {
  configOptions: [],
  configValues: {},
  usageState: null,
  planLimits: null,
  availableCommands: [],
  promptCapabilities: null,
  pendingRequests: [],
  shownRequestId: null,
  pendingCanvasAwaits: [],
};

/** The request the panel shows: the one brought forward, else the oldest. */
export function shownRequest(lifecycle: SessionLifecycle): PendingRequest | null {
  const { pendingRequests, shownRequestId } = lifecycle;
  return pendingRequests.find((r) => r.requestId === shownRequestId) ?? pendingRequests[0] ?? null;
}

/** Adds a request unless it is already queued: a reattach re-sends every unanswered one. */
function enqueueRequest(lifecycle: SessionLifecycle, request: PendingRequest): SessionLifecycle {
  if (lifecycle.pendingRequests.some((r) => r.requestId === request.requestId)) return lifecycle;
  return { ...lifecycle, pendingRequests: [...lifecycle.pendingRequests, request] };
}

/** Callbacks into the panel showing the session, present only while one is mounted. */
export type SessionHandlers = {
  onUsageChange?: (usage: UsageState | null) => void;
  /**
   * Called with the ids of surfaces restored from disk. A restored canvas has live controls and
   * nothing listening — the agent is idle and cannot open a `canvas_await` outside a turn — so the
   * panel answers this by prompting it once.
   */
  onCanvasesRestored?: (surfaceIds: string[]) => void;
};

type Runtime = {
  activity: ActivityState;
  lifecycle: SessionLifecycle;
  subscribers: Set<() => void>;
  handlers: SessionHandlers;
  pending: Array<{ action: ActivityAction; raw?: Record<string, unknown> }>;
  flushTimer: ReturnType<typeof setTimeout> | null;
  /** Surfaces already written to disk, by identity. */
  savedCanvases: Map<string, CanvasSurface>;
  /** The canvas map last checked for unsaved surfaces, so an unchanged one is not walked again. */
  checkedCanvasMap: Map<string, CanvasSurface> | null;
  unlisten: Promise<UnlistenFn[] | void>;
};

const runtimes = new Map<string, Runtime>();

/**
 * Sessions already asked to listen to their canvases. Outlives the runtime, so that a session
 * whose runtime was dropped and rebuilt is not asked twice. Cleared when a session ends, so
 * reopening one legitimately asks again.
 */
const canvasTriggered = new Set<string>();

function notify(rt: Runtime) {
  for (const fn of rt.subscribers) fn();
}

function setStatus(sessionId: string, status: "idle" | "awaiting_input") {
  useSessionActivityStore.getState().setActivity(sessionId, status, null);
}

function maybeDispose(sessionId: string, rt: Runtime) {
  if (rt.subscribers.size > 0 || !rt.activity.sessionEnded || runtimes.get(sessionId) !== rt) {
    return;
  }
  dispose(sessionId, rt);
}

function dispose(sessionId: string, rt: Runtime) {
  runtimes.delete(sessionId);
  if (rt.flushTimer != null) clearTimeout(rt.flushTimer);
  rt.pending = [];
  void rt.unlisten.then((fns) => {
    if (fns) for (const fn of fns) fn();
  });
}

/*
  Canvases are written to disk while the agent is idle, so a restarted app gets them back.

  Fences used to make this free: they were part of the transcript, so a replayed session rebuilt
  every surface from it. Tool calls are not — nothing replays them — so the surface only exists in
  the reducer until it is saved.

  The trigger is the turn ending rather than the surface changing, because the write goes over the
  session's connection: `canvas_update` merges in place, and a dashboard filling in from tool calls
  revises the same surface many times, which on an SSH session is a round trip each. The cost is
  that the app being killed mid-turn loses whatever that turn drew.
*/
function persistCanvases(sessionId: string, rt: Runtime) {
  const { canvasMap, isTurnActive, sessionEnded } = rt.activity;
  if ((isTurnActive && !sessionEnded) || canvasMap === rt.checkedCanvasMap) return;
  rt.checkedCanvasMap = canvasMap;
  for (const [surfaceId, surface] of canvasMap) {
    if (rt.savedCanvases.get(surfaceId) === surface) continue;
    rt.savedCanvases.set(surfaceId, surface);
    saveCanvasSurface(sessionId, surface).catch((e) => {
      console.warn(`[canvas] could not save ${surfaceId}`, e);
    });
  }
}

function applyActivity(sessionId: string, rt: Runtime, action: ActivityAction) {
  rt.activity = activityReducer(rt.activity, action);
  persistCanvases(sessionId, rt);
}

/** The usage, command and config parts of a session update, which the reducer does not track. */
function applySessionUpdate(sessionId: string, rt: Runtime, raw: Record<string, unknown>) {
  const p = raw as {
    sessionUpdate?: string;
    used?: number;
    size?: number;
    cost?: { amount: number; currency: string };
    cumulativeUsage?: CumulativeUsage | null;
    availableCommands?: AvailableCommand[];
    configOptions?: ConfigOption[];
    modelId?: string;
    currentModelId?: string;
    modeId?: string;
    currentModeId?: string;
    severity?: string;
    title?: string;
    description?: string | null;
  };
  // A subagent that stopped will wait on nothing it asked: the daemon answers those `cancelled`.
  if (p.sessionUpdate === "subagent_update") dropRequestsOfStoppedSubagent(rt, raw);
  // The agent no longer waits for this one, and the daemon has answered it.
  if (p.sessionUpdate === "request_withdrawn") {
    dropRequests(rt, (r) => r.requestId === raw.requestId);
  }
  // A subagent's model, mode, commands and usage describe it, never the session.
  if (typeof raw.childSessionId === "string") return;
  const l = rt.lifecycle;
  // The stream shows every notice. Only one the spec does not call routine (`error`, or a severity
  // newer than this build) also reaches the user outside the session.
  if (
    p.sessionUpdate === "notice" &&
    p.title &&
    p.severity !== "info" &&
    p.severity !== "warning"
  ) {
    toast.error(p.title, {
      description: p.description || undefined,
      action: {
        label: "Open",
        onClick: () => useNavigationStore.getState().navigate({ sessionId }),
      },
    });
  }
  if (p.sessionUpdate === "usage_update") {
    const planLimits = parsePlanLimits(raw);
    if (planLimits) rt.lifecycle = { ...rt.lifecycle, planLimits };
    const l = rt.lifecycle;
    // v2 leaves out what has not changed since the last one.
    const used = p.used ?? l.usageState?.used;
    const size = p.size ?? l.usageState?.size;
    if (typeof used === "number" && typeof size === "number") {
      const usageState: UsageState = {
        used,
        size,
        cost: p.cost ?? l.usageState?.cost ?? null,
        // `null` clears it, so only an absent one keeps the last.
        cumulative: p.cumulativeUsage === undefined ? l.usageState?.cumulative : p.cumulativeUsage,
      };
      rt.lifecycle = { ...l, usageState };
      rt.handlers.onUsageChange?.(usageState);
    }
  } else if (p.sessionUpdate === "available_commands_update") {
    if (Array.isArray(p.availableCommands)) {
      rt.lifecycle = { ...l, availableCommands: p.availableCommands };
    }
  } else if (p.sessionUpdate === "config_option_update") {
    if (Array.isArray(p.configOptions)) {
      const configOptions = normalizeConfigOptions(p.configOptions);
      rt.lifecycle = { ...l, configOptions, configValues: valuesOf(configOptions) };
    }
  } else if (p.sessionUpdate === "current_model_update") {
    const modelId = p.modelId ?? p.currentModelId;
    if (modelId) rt.lifecycle = { ...l, configValues: { ...l.configValues, model: modelId } };
  } else if (p.sessionUpdate === "current_mode_update") {
    const modeId = p.modeId ?? p.currentModeId;
    if (modeId) rt.lifecycle = { ...l, configValues: { ...l.configValues, mode: modeId } };
  }
}

function dropRequestsOfStoppedSubagent(rt: Runtime, raw: Record<string, unknown>) {
  const child = raw.sessionId;
  const state = (raw.state as { state?: unknown } | null | undefined)?.state;
  if (typeof child !== "string" || typeof state !== "string" || isWorkingState(state)) return;
  dropRequests(rt, (r) => {
    const payload = r.payload as { sessionId?: unknown; scope?: { sessionId?: unknown } };
    return payload.sessionId === child || payload.scope?.sessionId === child;
  });
}

function dropRequests(rt: Runtime, which: (r: PendingRequest) => boolean) {
  if (!rt.lifecycle.pendingRequests.some(which)) return;
  rt.lifecycle = {
    ...rt.lifecycle,
    pendingRequests: rt.lifecycle.pendingRequests.filter((r) => !which(r)),
  };
}

/**
 * ACP sends a boolean option's value as a boolean and gives it no choices. The compose bar keeps
 * every value as a string, so it becomes `"true"` or `"false"` here, with an empty choice list.
 */
function normalizeConfigOptions(options: ConfigOption[]): ConfigOption[] {
  return options.map((o) =>
    o.type === "boolean"
      ? { ...o, currentValue: String((o.currentValue as unknown) === true), options: [] }
      : o,
  );
}

function valuesOf(options: ConfigOption[]): Record<string, string> {
  const values: Record<string, string> = {};
  for (const opt of options) {
    if (opt.currentValue) values[opt.id] = opt.currentValue;
  }
  return values;
}

/** Adds a model or mode option announced on its own, unless the catalog already carries one. */
function withOption(
  l: SessionLifecycle,
  id: "model" | "mode",
  name: string,
  current: string,
  options: Array<{ name: string; value: string }>,
): SessionLifecycle {
  const configOptions = l.configOptions.some((o) => o.id === id)
    ? l.configOptions
    : [...l.configOptions, { id, name, category: id, currentValue: current, options }];
  return { ...l, configOptions, configValues: { ...l.configValues, [id]: current } };
}

function create(sessionId: string): Runtime {
  const rt: Runtime = {
    activity: INITIAL_ACTIVITY_STATE,
    lifecycle: INITIAL_LIFECYCLE,
    subscribers: new Set(),
    handlers: {},
    pending: [],
    flushTimer: null,
    savedCanvases: new Map(),
    checkedCanvasMap: null,
    unlisten: Promise.resolve(),
  };

  // Stream events can arrive at token rate; applying each one individually forces a render per
  // event and saturates the renderer thread (frozen spinners, laggy typing). Buffer them and flush
  // at most every 50ms, as one notification.
  const enqueue = (action: ActivityAction, raw?: Record<string, unknown>) => {
    rt.pending.push({ action, raw });
    if (rt.flushTimer != null) return;
    rt.flushTimer = setTimeout(() => {
      rt.flushTimer = null;
      const batch = rt.pending;
      rt.pending = [];
      for (const { action: a, raw: r } of batch) {
        applyActivity(sessionId, rt, a);
        if (r) applySessionUpdate(sessionId, rt, r);
      }
      notify(rt);
      maybeDispose(sessionId, rt);
    }, 50);
  };

  const updateLifecycle = (fn: (l: SessionLifecycle) => SessionLifecycle) => {
    rt.lifecycle = fn(rt.lifecycle);
    notify(rt);
  };

  const tryRestoreCanvases = () => {
    loadSavedCanvases(sessionId)
      .then((surfaces) => {
        if (surfaces.length === 0) return;
        // They came off disk, so they are already written. Without this the save would copy every
        // restored surface straight back, which on a remote session is a round trip each.
        for (const surface of surfaces) rt.savedCanvases.set(surface.surfaceId, surface);
        applyActivity(sessionId, rt, { type: "restore_canvases", surfaces });
        notify(rt);
        if (canvasTriggered.has(sessionId)) return;
        canvasTriggered.add(sessionId);
        rt.handlers.onCanvasesRestored?.(surfaces.map((surface) => surface.surfaceId));
      })
      .catch(console.error);
  };

  rt.unlisten = Promise.all([
    listen<unknown>(`acp://session-update/${sessionId}`, (event) => {
      const raw = event.payload as Record<string, unknown>;
      enqueue({ type: "event", payload: raw as unknown as SessionUpdatePayload, raw }, raw);
    }),
    // The window let go of the session, for Home or another project, and has just taken it back.
    // Its updates wait in a fresh replay buffer, and this runtime drained only the first one.
    listen<null>(`acp://session-attached/${sessionId}`, () => {
      drainAcpReplay(sessionId).catch(console.error);
    }),
    listen<null>(`acp://session-ended/${sessionId}`, () => {
      // Reopening this session will restore its canvases into an agent that is listening to
      // nothing again, so the ask is owed a second time.
      canvasTriggered.delete(sessionId);
      enqueue({ type: "session_ended" });
    }),
    listen<string>(`acp://turn-ended/${sessionId}`, (e) => {
      const stopReason = e.payload;
      if (stopReason === "error" || stopReason === "auth_required") {
        enqueue({
          type: "append_error",
          stopReason,
          message:
            stopReason === "auth_required"
              ? "Authentication required. Log in to continue."
              : "Agent encountered an error and could not respond.",
        });
      }
      enqueue({ type: "turn_ended", stopReason });
      setStatus(sessionId, "idle");
    }),
    listen<null>(`acp://turn-started/${sessionId}`, () => {
      enqueue({ type: "turn_started" });
    }),
    // Says whether a prompt is outstanding, for a view that opened after the turn started.
    listen<boolean | null>(`acp://replay-drained/${sessionId}`, (e) => {
      enqueue({ type: e.payload ? "turn_started" : "turn_ended" });
      enqueue({ type: "set_initialized" });
      tryRestoreCanvases();
      if (!e.payload) setStatus(sessionId, "idle");
    }),
    listen<null>(`acp://spawn-ok/${sessionId}`, () => {
      enqueue({ type: "turn_ended" });
      enqueue({ type: "set_initialized" });
      tryRestoreCanvases();
    }),
    listen<string>(`acp://session-error/${sessionId}`, (event) => {
      // A failed restore is not "the agent failed to start", and reopening a project whose
      // worktrees have been pruned produces one per stale session — which is why it gets no
      // toast. But it still ends the session, and that takes the compose bar with it, so
      // saying nothing left a session the user could read and not type into with no clue
      // why. It goes in the transcript they are already looking at instead.
      if (event.payload.includes("session/load failed")) {
        enqueue({
          type: "append_error",
          stopReason: "error",
          message: `This session could not be restored and has been closed. ${event.payload}`,
        });
      } else if (event.payload === "auth_required") {
        // The agent refused the session until it is signed in. An auth error in the transcript
        // carries the Login button; a toast would leave the user no way to sign in.
        enqueue({
          type: "append_error",
          stopReason: "auth_required",
          message: "The agent needs you to sign in before it can start.",
        });
      } else {
        toast.error(`Agent failed to start: ${event.payload}`);
      }
      enqueue({ type: "session_ended" });
      enqueue({ type: "set_initialized" });
    }),
    listen<{ terminal_id: string; output: string }>(
      `acp://terminal-output/${sessionId}`,
      (event) => {
        applyActivity(sessionId, rt, {
          type: "terminal_output",
          terminalId: event.payload.terminal_id,
          output: event.payload.output,
        });
        notify(rt);
      },
    ),
    listen<{ request_id: string; payload: Record<string, unknown> }>(
      `acp://permission-request/${sessionId}`,
      (event) => {
        updateLifecycle((l) =>
          enqueueRequest(l, {
            kind: "permission",
            requestId: event.payload.request_id,
            payload: event.payload.payload,
          }),
        );
        setStatus(sessionId, "awaiting_input");
      },
    ),
    listen<{ request_id: string; message: string; payload: Record<string, unknown> }>(
      `acp://elicitation-request/${sessionId}`,
      (event) => {
        updateLifecycle((l) =>
          enqueueRequest(l, {
            kind: "elicitation",
            requestId: event.payload.request_id,
            message: event.payload.message,
            payload: event.payload.payload,
          }),
        );
        setStatus(sessionId, "awaiting_input");
      },
    ),
    listen<{ request_id: string; surface_id: string | null }>(
      `acp://canvas-await/${sessionId}`,
      (event) => {
        updateLifecycle((l) => ({
          ...l,
          pendingCanvasAwaits: [
            ...l.pendingCanvasAwaits.filter(
              (entry) => entry.requestId !== event.payload.request_id,
            ),
            { requestId: event.payload.request_id, surfaceId: event.payload.surface_id ?? null },
          ],
        }));
      },
    ),
    // The wait can end without an answer — it times out on its own schedule — so the end is its
    // own event rather than something the answer path clears. Removed by request id, not by
    // surface: waits on other surfaces are still open and must survive this one ending.
    listen<{ request_id: string }>(`acp://canvas-await-ended/${sessionId}`, (event) => {
      updateLifecycle((l) => ({
        ...l,
        pendingCanvasAwaits: l.pendingCanvasAwaits.filter(
          (entry) => entry.requestId !== event.payload.request_id,
        ),
      }));
    }),
    listen<AcpPromptCapabilities>(`acp://session-capabilities/${sessionId}`, (event) => {
      updateLifecycle((l) => ({ ...l, promptCapabilities: event.payload }));
    }),
    listen<{
      current_model_id: string;
      available_models: Array<{ model_id: string; name: string }>;
    }>(`acp://session-models/${sessionId}`, (event) => {
      const { current_model_id, available_models } = event.payload;
      updateLifecycle((l) =>
        withOption(
          l,
          "model",
          "Model",
          current_model_id,
          available_models.map((m) => ({ name: m.name, value: m.model_id })),
        ),
      );
    }),
    listen<{
      current_mode_id: string;
      available_modes: Array<{ mode_id: string; name: string }>;
    }>(`acp://session-modes/${sessionId}`, (event) => {
      const { current_mode_id, available_modes } = event.payload;
      updateLifecycle((l) =>
        withOption(
          l,
          "mode",
          "Permission mode",
          current_mode_id,
          available_modes.map((m) => ({ name: m.name, value: m.mode_id })),
        ),
      );
    }),
    listen<string>(`acp://mode-changed/${sessionId}`, (event) => {
      updateLifecycle((l) => ({ ...l, configValues: { ...l.configValues, mode: event.payload } }));
    }),
    listen<{ config_id: string; value: string; configOptions: ConfigOption[] }>(
      `acp://config-state-updated/${sessionId}`,
      (event) => {
        const { config_id, value } = event.payload;
        const configOptions = normalizeConfigOptions(event.payload.configOptions ?? []);
        updateLifecycle((l) =>
          configOptions.length > 0
            ? { ...l, configOptions, configValues: valuesOf(configOptions) }
            : { ...l, configValues: { ...l.configValues, [config_id]: value } },
        );
      },
    ),
  ])
    .then((fns) => {
      // Only once every listener is in place, or the start of the replay is lost.
      drainAcpReplay(sessionId).catch(console.error);
      return fns;
    })
    .catch(console.error);

  return rt;
}

function ensure(sessionId: string): Runtime {
  let rt = runtimes.get(sessionId);
  if (!rt) {
    rt = create(sessionId);
    runtimes.set(sessionId, rt);
  }
  return rt;
}

/**
 * Drop a session's runtime although the session has not ended: a reload brought it back under
 * another id, so nothing will ever end this one.
 */
export function releaseSession(sessionId: string) {
  const rt = runtimes.get(sessionId);
  if (rt) dispose(sessionId, rt);
}

export function subscribeSession(sessionId: string, fn: () => void): () => void {
  const rt = ensure(sessionId);
  rt.subscribers.add(fn);
  return () => {
    rt.subscribers.delete(fn);
    // Deferred, so a remount that subscribes again straight away does not lose the runtime.
    setTimeout(() => maybeDispose(sessionId, rt), 0);
  };
}

export function getActivity(sessionId: string): ActivityState {
  return runtimes.get(sessionId)?.activity ?? INITIAL_ACTIVITY_STATE;
}

export function getLifecycle(sessionId: string): SessionLifecycle {
  return runtimes.get(sessionId)?.lifecycle ?? INITIAL_LIFECYCLE;
}

export function dispatchActivity(sessionId: string, action: ActivityAction) {
  const rt = runtimes.get(sessionId);
  if (!rt) return;
  applyActivity(sessionId, rt, action);
  notify(rt);
}

export function updateLifecycle(sessionId: string, fn: (l: SessionLifecycle) => SessionLifecycle) {
  const rt = runtimes.get(sessionId);
  if (!rt) return;
  rt.lifecycle = fn(rt.lifecycle);
  notify(rt);
}

/**
 * Points one of the session's callbacks at the mounted panel; the returned function detaches it.
 * Call after subscribing, so the runtime exists.
 */
export function setSessionHandler<K extends keyof SessionHandlers>(
  sessionId: string,
  key: K,
  fn: NonNullable<SessionHandlers[K]>,
): () => void {
  const rt = runtimes.get(sessionId);
  if (!rt) return () => {};
  rt.handlers[key] = fn;
  return () => {
    if (rt.handlers[key] === fn) rt.handlers[key] = undefined;
  };
}
