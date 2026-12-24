import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TaskCard } from "./TaskCard";
import type { Task, TaskPhase, PhaseStatus, TaskBall } from "@/types/bindings";

const openUrl = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl }));

vi.mock("@/contexts/KanbanContext", () => ({
  useKanban: () => ({ projectId: 1, projectPath: "/tmp/demo", connection: { type: "local" } }),
}));

/** Swapped per-test so a card can be rendered with or without a live session behind it. */
const activeSession = vi.hoisted(() => ({ current: null as { session_id: string } | null }));

const execute = vi.hoisted(() => vi.fn());

/**
 * The worktree a task left behind, if any — swapped per test so the unmerged-archive dialog can
 * be rendered with and without one.
 */
const taskWorktree = vi.hoisted(() => ({
  current: null as { id: number; task_id: number; path: string; branch_name: string } | null,
}));

/**
 * The other half of what decides whether Refine is offered, now answered once for the board
 * rather than recomputed per card.
 */
const canRefine = vi.hoisted(() => ({ current: true }));
/** Loops waiting on the user while the waiting cap holds the queued ones back, or `null`. */
const loopsHeldBack = vi.hoisted(() => ({ current: null as number | null }));

/**
 * The board's shared state. Everything here used to be mounted inside the card itself; the mocks
 * honour their task-id argument rather than ignoring it, so a card that declines to look one of
 * them up gets null instead of having the omission papered over.
 */
vi.mock("@/contexts/BoardActionsContext", () => ({
  useBoardActionsContext: () => ({
    execute,
    executingTaskId: null,
    canRefine: canRefine.current,
    canPrepare: canRefine.current,
    loopsHeldBack: loopsHeldBack.current,
  }),
  useTaskSession: (taskId: number | null) => (taskId === null ? null : activeSession.current),
  useTaskWorktree: (taskId: number | null) => (taskId === null ? null : taskWorktree.current),
  useTaskWorkspace: (task: Task | null) => (task === null ? null : taskWorktree.current),
}));

/** Captures what the card sends, and lets a test decide what the backend answered. */
const sendToReview = vi.hoisted(() => ({
  mutate: vi.fn(),
  /** `null` is the backend saying "this task changed nothing"; a Task means it moved. */
  result: null as unknown,
}));

/** Abandoning deletes the worktree and branch, so the test needs to see whether it fired. */
const interrupt = vi.hoisted(() => ({ mutate: vi.fn() }));

const archive = vi.hoisted(() => vi.fn());
const closeRefinement = vi.hoisted(() => vi.fn());
/** The task's outcome thread — where the refiner's proposal lives. */
const comments = vi.hoisted(() => ({
  current: [] as Array<{ id: number; kind: string; body: string | null }>,
}));

vi.mock("@/services/task.service", () => ({
  useInterruptTaskMutation: () => ({ mutate: interrupt.mutate }),
  useArchiveTaskMutation: () => ({ mutate: archive }),
  useCloseRefinementMutation: () => ({ mutate: closeRefinement, isPending: false }),
  useTaskCommentsQuery: () => ({ data: comments.current }),
  useSetTaskProfileOverridesMutation: () => ({ mutate: setProfileOverrides }),
  useSendTaskToReviewMutation: () => ({
    mutate: (vars: unknown, opts?: { onSuccess?: (data: unknown) => void }) => {
      sendToReview.mutate(vars);
      opts?.onSuccess?.(sendToReview.result);
    },
    isPending: false,
  }),
  useEndSelfReviewMutation: () => ({ mutate: endSelfReview, isPending: false }),
}));

/** A loop's controls. Halt asks whether to wait for the running step or cut it. */
const pauseLoop = vi.hoisted(() => vi.fn());
const stopLoop = vi.hoisted(() => vi.fn());
const openGate = vi.hoisted(() => vi.fn());

vi.mock("@/services/loop.service", () => ({
  usePauseLoopMutation: () => ({ mutate: pauseLoop }),
  useStopLoopMutation: () => ({ mutate: stopLoop }),
  useResumeLoopMutation: () => ({ mutate: vi.fn() }),
  useRerunLoopChecksMutation: () => ({ mutate: vi.fn() }),
  useOpenAgentGateMutation: () => ({ mutate: openGate }),
}));

/** Ending the agent's review closes its session as well as opening the human gate. */
const endSelfReview = vi.hoisted(() => vi.fn());
const cancelSession = vi.hoisted(() => vi.fn());

vi.mock("@/services/execution.service", () => ({
  useRecoverTaskSessionMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useCancelActiveSessionMutation: () => ({ mutate: cancelSession, isPending: false }),
}));

/**
 * The per-task agent override dialog hangs off every card, so its queries have to be answered
 * even for the cards that never open it.
 */
const setProfileOverrides = vi.hoisted(() => vi.fn());

/** The project's roles, read by the override dialog rather than by the card. */
const profiles = vi.hoisted(() => ({ current: [] as Array<{ id: string; role: string }> }));

vi.mock("@/services/project.service", () => ({
  useAgentProfilesQuery: () => ({ data: { profiles: profiles.current, defaults: {} } }),
  useSaveAgentProfilesMutation: () => ({ mutateAsync: vi.fn() }),
  useProjectSettings: () => ({ data: { default_agent: null } }),
}));

vi.mock("@/services/bot.service", () => ({
  useBotsQuery: () => ({ data: [] }),
}));

const deleteWorktree = vi.hoisted(() => vi.fn());

vi.mock("@/services/worktree.service", () => ({
  useDeleteWorktreeMutation: () => ({ mutate: deleteWorktree }),
}));

/**
 * Hoisted rather than inline so a test can assert the card did *not* navigate — an inline
 * `vi.fn()` is a fresh spy per render and records nothing a test can read.
 */
const setActiveTaskId = vi.hoisted(() => vi.fn());
/** Hoisted for the same reason: the branch badge navigates, and a test has to see where. */
const navigate = vi.hoisted(() => vi.fn());

vi.mock("@/store/navigationStore", () => ({
  useNavigationActions: () => ({ setActiveTaskId }),
  useNavigate: () => navigate,
}));

/**
 * Whether the agent stopped to ask for credentials. Swapped per test so the auth modal can be
 * rendered at all — with this null it never mounts.
 */
const authRequired = vi.hoisted(
  () => ({ current: null }) as { current: Record<string, unknown> | null },
);
const clearAuthRequired = vi.hoisted(() => vi.fn());

vi.mock("@/store/boardStore", () => ({
  useBoardStore: (selector: (state: { pendingAuthRetry: number | null }) => unknown) =>
    selector({ pendingAuthRetry: null }),
  useBoardActions: () => ({
    openReview: vi.fn(),
    clearAuthRequired,
    setAuthTerminalIdle: vi.fn(),
    clearPendingAuthRetry: vi.fn(),
  }),
  useAuthRequiredTask: () => authRequired.current,
}));

/**
 * Stands in for the real modal, which drives a terminal. The test only needs a way to press
 * "authenticated" and a way to see whether the modal is open.
 */
vi.mock("@/components/common/AgentAuthModal", () => ({
  AgentAuthModal: ({ open, onAuthSuccess }: { open: boolean; onAuthSuccess: () => void }) =>
    open ? (
      <button type="button" onClick={onAuthSuccess}>
        finish auth
      </button>
    ) : null,
}));

vi.mock("@/store/sessionActivityStore", () => ({
  useSessionActivity: () => undefined,
}));

vi.mock("@dnd-kit/react/sortable", () => ({
  useSortable: () => ({ ref: vi.fn(), isDragging: false }),
}));

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 7,
    project_id: 1,
    title: "Fix worktree cleanup on merge",
    status: "InProgress",
    priority: "None",
    base_branch: "main",
    skills: [],
    labels: [],
    created_at: "2026-08-01T00:00:00Z",
    updated_at: "2026-08-01T00:00:00Z",
    auto_approve: false,
    workspace_mode: "NewWorktree",
    workspace_worktree_id: null,
    phase: null,
    phase_status: null,
    ball: "None",
    ...overrides,
  } as Task;
}

function renderCard(overrides: Partial<Task> = {}) {
  const { container } = render(<TaskCard task={makeTask(overrides)} index={0} />);
  // The outermost div carries the treatment classes.
  return container.firstElementChild as HTMLElement;
}

beforeEach(() => {
  activeSession.current = null;
  taskWorktree.current = null;
  canRefine.current = true;
  loopsHeldBack.current = null;
  authRequired.current = null;
  clearAuthRequired.mockClear();
  comments.current = [];
  profiles.current = [{ id: "refiner-1", role: "Refiner" }];
  execute.mockClear();
  archive.mockClear();
  closeRefinement.mockClear();
  deleteWorktree.mockClear();
  sendToReview.mutate.mockClear();
  sendToReview.result = null;
  endSelfReview.mockClear();
  cancelSession.mockClear();
  interrupt.mutate.mockClear();
  openUrl.mockClear();
  setActiveTaskId.mockClear();
  navigate.mockClear();
});

/**
 * The slot that used to read "worktree" on every card of a board whose tasks all use worktrees.
 */
describe("TaskCard branch badge", () => {
  it("shows the branch the task is working on, without Maestro's namespace", () => {
    taskWorktree.current = {
      id: 3,
      task_id: 7,
      path: "/tmp/wt/7",
      branch_name: "maestro/7-fix-cleanup",
    };
    renderCard();

    expect(screen.getByText("7-fix-cleanup")).toBeInTheDocument();
    expect(screen.queryByText("worktree")).not.toBeInTheDocument();
  });

  it("keeps a branch created outside the namespace whole", () => {
    taskWorktree.current = { id: 3, task_id: 7, path: "/tmp/wt/7", branch_name: "release/2.1" };
    renderCard();

    expect(screen.getByText("release/2.1")).toBeInTheDocument();
  });

  it("shows the chosen name before the worktree exists", () => {
    renderCard({ workspace_branch: "maestro/7-try-this" } as Partial<Task>);

    expect(screen.getByText("7-try-this")).toBeInTheDocument();
  });

  it("falls back to the mode when no branch is decided yet", () => {
    renderCard();

    expect(screen.getByText("worktree")).toBeInTheDocument();
  });

  it("says nothing at all for a task running in the repository itself", () => {
    renderCard({ workspace_mode: "RepositoryDirectory" });

    expect(screen.queryByText("worktree")).not.toBeInTheDocument();
  });

  it("opens the worktree without opening the task underneath", async () => {
    taskWorktree.current = {
      id: 3,
      task_id: 7,
      path: "/tmp/wt/7",
      branch_name: "maestro/7-fix-cleanup",
    };
    renderCard();

    await userEvent.click(screen.getByText("7-fix-cleanup"));

    expect(navigate).toHaveBeenCalledWith({ worktreeId: "3" });
    expect(setActiveTaskId).not.toHaveBeenCalled();
  });

  it("is not a button while the branch is only a name", async () => {
    renderCard({ workspace_branch: "maestro/7-try-this" } as Partial<Task>);

    await userEvent.click(screen.getByText("7-try-this"));

    expect(navigate).not.toHaveBeenCalled();
    // The click fell through to the card, which is what an inert label should do.
    expect(setActiveTaskId).toHaveBeenCalledWith(7);
  });
});

describe("TaskCard abandon", () => {
  const running: Partial<Task> = {
    status: "InProgress",
    phase: "Implementing",
    phase_status: "Running",
    ball: "Agent",
  };

  it("does not abandon on the first click", async () => {
    activeSession.current = { session_id: "1" };
    renderCard(running);

    await userEvent.click(screen.getByRole("button", { name: /abandon/i }));

    // The button deletes the worktree and its branch. A single click on a card must not do that.
    expect(interrupt.mutate).not.toHaveBeenCalled();
    expect(screen.getByText(/cannot be undone/i)).toBeInTheDocument();
  });

  it("abandons once confirmed", async () => {
    activeSession.current = { session_id: "1" };
    renderCard({ ...running, id: 42 });

    await userEvent.click(screen.getByRole("button", { name: /abandon/i }));
    const confirm = screen
      .getAllByRole("button", { name: /abandon/i })
      .find(
        (button) =>
          button.textContent?.trim() === "Abandon" && button.closest("[role=alertdialog]"),
      );
    await userEvent.click(confirm!);

    expect(interrupt.mutate).toHaveBeenCalledWith({ projectId: 1, taskId: 42 });
  });

  /**
   * `AlertDialogAction` is a plain button — unlike `AlertDialogCancel` it does not render through
   * base-ui's `Close` — so confirming left the dialog standing over a task already abandoned,
   * with nothing to say whether the click had registered.
   */
  it("closes the dialog once confirmed", async () => {
    activeSession.current = { session_id: "1" };
    renderCard(running);

    await userEvent.click(screen.getByRole("button", { name: /abandon/i }));
    const confirm = screen
      .getAllByRole("button", { name: /abandon/i })
      .find(
        (button) =>
          button.textContent?.trim() === "Abandon" && button.closest("[role=alertdialog]"),
      );
    await userEvent.click(confirm!);

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
});

describe("TaskCard pipeline treatment", () => {
  it("renders no phase line when the task has no pipeline activity", () => {
    renderCard({ status: "Planning" });
    expect(screen.queryByText(/implementing/i)).not.toBeInTheDocument();
  });

  it("labels the current phase", () => {
    renderCard({ phase: "Implementing", phase_status: "Running", ball: "Agent" });
    expect(screen.getByText("Implementing")).toBeInTheDocument();
  });

  it("uses the multi-word label for compound phases", () => {
    renderCard({ phase: "SelfReview", phase_status: "Running", ball: "Agent" });
    expect(screen.getByText("Self review")).toBeInTheDocument();
  });

  /** The distinction the whole design rests on: only a blocked agent tints the card. */
  it("tints only when an agent is blocked, not when a gate is merely waiting", () => {
    const blocked = renderCard({
      phase: "Implementing",
      phase_status: "Blocked",
      ball: "User",
    });
    expect(blocked.className).toContain("needs-you");

    const waiting = renderCard({ phase: "Approval", phase_status: "Waiting", ball: "User" });
    expect(waiting.className).not.toContain("needs-you");
    expect(waiting.className).toContain("border-accent");
  });

  /**
   * The card's own border must stay neutral so the three phase treatments can each take it
   * over. It used to repeat the column's colour, which made waiting and blocked indistinguishable
   * from the card itself in the amber In Progress column.
   */
  it("keeps a neutral border when no phase state applies", () => {
    const running = renderCard({ phase: "Implementing", phase_status: "Running", ball: "Agent" });
    expect(running.className).toContain("home-pane");
    expect(running.className).not.toContain("needs-you");
    expect(running.className).not.toContain("border-accent");
    expect(running.className).not.toContain("border-destructive");
  });

  it("marks a failed phase as failed and names it", () => {
    const failed = renderCard({ phase: "Implementing", phase_status: "Failed", ball: "User" });
    expect(failed.className).toContain("border-destructive");
    expect(screen.getByText(/Implementing · failed/)).toBeInTheDocument();
  });

  it.each<[TaskBall, TaskPhase, PhaseStatus]>([
    ["Agent", "Implementing", "Running"],
    ["User", "Approval", "Waiting"],
    ["User", "Rework", "Waiting"],
  ])("renders a %s-owned %s phase without crashing", (ball, phase, phase_status) => {
    expect(renderCard({ ball, phase, phase_status })).toBeTruthy();
  });
});

/**
 * The escape hatch for a task neither completion signal moved on. It must not be offered while
 * the agent is still working, or it invites sending half-finished work to review.
 */
/**
 * A card footer carries at most two controls, and on a stopped run the agent's own controls fill
 * both — so the escape hatch moved into the abandon confirmation, where "keep the work" is the
 * alternative to destroying it. Blocked is the exception: there the footer offers it directly,
 * because Respond and Review are the only two things that state has to say.
 */
const SEND_ON = "Keep the work and send it to review";

/** Opens the abandon confirmation from a card's footer. */
async function openAbandonDialog() {
  await userEvent.click(screen.getByRole("button", { name: /abandon/i }));
}

describe("TaskCard send-to-review escape hatch", () => {
  it("is offered when the agent has stopped and is waiting", async () => {
    activeSession.current = { session_id: "1" };
    renderCard({ phase: "Implementing", phase_status: "Waiting", ball: "User" });
    await openAbandonDialog();
    expect(screen.getByRole("button", { name: SEND_ON })).toBeInTheDocument();
  });

  it("is offered when the phase failed", async () => {
    activeSession.current = { session_id: "1" };
    renderCard({ phase: "Implementing", phase_status: "Failed", ball: "User" });
    await openAbandonDialog();
    expect(screen.getByRole("button", { name: SEND_ON })).toBeInTheDocument();
  });

  it("is hidden while the agent is running", async () => {
    activeSession.current = { session_id: "1" };
    renderCard({ phase: "Implementing", phase_status: "Running", ball: "Agent" });
    await openAbandonDialog();
    expect(screen.queryByRole("button", { name: SEND_ON })).not.toBeInTheDocument();
  });

  /** Rework is the other phase that writes code, so the rule is not "Implementing only". */
  it("is offered when a failed rework has work behind it", async () => {
    activeSession.current = { session_id: "1" };
    renderCard({ phase: "Rework", phase_status: "Failed", ball: "User" });
    await openAbandonDialog();
    expect(screen.getByRole("button", { name: SEND_ON })).toBeInTheDocument();
  });

  /** The agent is waiting on an answer, so the footer's two slots are Review and Respond. */
  it("stays on the footer while the agent is blocked", () => {
    activeSession.current = { session_id: "1" };
    renderCard({ phase: "Implementing", phase_status: "Blocked", ball: "User" });
    expect(screen.getByRole("button", { name: "Send to review" })).toBeInTheDocument();
  });

  /**
   * The reported case: a blocked *planner*. `Drafting` writes a plan, not code, so there is no
   * diff to review — the button asked the backend to move the task on anyway.
   */
  it("is withheld while the planner is blocked", () => {
    activeSession.current = { session_id: "1" };
    renderCard({ phase: "Drafting", phase_status: "Blocked", ball: "User" });
    expect(screen.getByRole("button", { name: /respond/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send to review" })).not.toBeInTheDocument();
  });

  it("is withheld in the abandon dialog of a failed planner", async () => {
    activeSession.current = { session_id: "1" };
    renderCard({ phase: "Drafting", phase_status: "Failed", ball: "User" });
    await openAbandonDialog();
    expect(screen.queryByRole("button", { name: SEND_ON })).not.toBeInTheDocument();
  });

  /** A dead session is the one place the footer still offers it, and a planner does not qualify. */
  it("is withheld on the session-lost row of a planner", () => {
    vi.useFakeTimers();
    try {
      renderCard({ phase: "Drafting", phase_status: "Waiting", ball: "User" });
      // The "session lost" flag is debounced by 2s, so the row is not up before then.
      act(() => vi.advanceTimersByTime(2100));
      expect(screen.getByRole("button", { name: /recover/i })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Send to review" })).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("is hidden outside In Progress", async () => {
    activeSession.current = { session_id: "1" };
    renderCard({ status: "Review", phase: "Approval", phase_status: "Waiting", ball: "User" });
    expect(screen.queryByRole("button", { name: SEND_ON })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send to review" })).not.toBeInTheDocument();
  });
});

/**
 * Two reviews on one diff is the thing to avoid: a verdict landing while the user is deciding
 * would overwrite whatever they chose. So the human gate is not on offer until the agent's pass
 * has been ended.
 */
describe("TaskCard while a review agent is reading the diff", () => {
  const selfReviewing: Partial<Task> = {
    status: "Review",
    phase: "SelfReview",
    phase_status: "Running",
    ball: "Agent",
  };

  it("offers stopping the review instead of the review itself", () => {
    renderCard(selfReviewing);
    expect(screen.getByRole("button", { name: "Stop review" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Review$/ })).not.toBeInTheDocument();
  });

  it("keeps the button while the reviewer is still queued", () => {
    renderCard({ ...selfReviewing, phase_status: "Waiting" });
    expect(screen.getByRole("button", { name: "Stop review" })).toBeInTheDocument();
  });

  it("closes the session and opens the human gate", async () => {
    activeSession.current = { session_id: "42", execution_mode: "acp" } as never;
    const user = userEvent.setup();
    renderCard(selfReviewing);
    await user.click(screen.getByRole("button", { name: "Stop review" }));

    expect(cancelSession).toHaveBeenCalledWith({ sessionId: "42", executionMode: "acp" });
    expect(endSelfReview).toHaveBeenCalledWith({ projectId: 1, taskId: 7 });
  });

  it("hands the review back once the reviewer has failed", () => {
    renderCard({ ...selfReviewing, phase_status: "Failed", ball: "User" });
    expect(screen.getByRole("button", { name: "Review" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Stop review" })).not.toBeInTheDocument();
  });
});

/**
 * The manual path must not manufacture the state the automatic one refuses: a task that changed
 * nothing goes to review only after the user says so, or the escape hatch becomes a way to open
 * an empty review by accident.
 */
describe("TaskCard empty-review confirmation", () => {
  const stuck: Partial<Task> = {
    status: "InProgress",
    phase: "Implementing",
    phase_status: "Failed",
    ball: "User",
  };

  it("asks first when the backend reports nothing to review", async () => {
    const user = userEvent.setup();
    activeSession.current = { session_id: "1" };
    renderCard(stuck);
    await openAbandonDialog();
    await user.click(screen.getByRole("button", { name: SEND_ON }));

    expect(sendToReview.mutate).toHaveBeenCalledWith({ projectId: 1, taskId: 7 });
    expect(await screen.findByText("Nothing to review")).toBeInTheDocument();
  });

  it("forces on confirmation", async () => {
    const user = userEvent.setup();
    activeSession.current = { session_id: "1" };
    renderCard(stuck);
    await openAbandonDialog();
    await user.click(screen.getByRole("button", { name: SEND_ON }));
    await user.click(await screen.findByText("Review anyway"));

    expect(sendToReview.mutate).toHaveBeenLastCalledWith({ projectId: 1, taskId: 7, force: true });
  });

  it("does not ask when the task actually moved", async () => {
    sendToReview.result = makeTask({ status: "Review" });
    const user = userEvent.setup();
    activeSession.current = { session_id: "1" };
    renderCard(stuck);
    await openAbandonDialog();
    await user.click(screen.getByRole("button", { name: SEND_ON }));

    expect(screen.queryByText("Nothing to review")).not.toBeInTheDocument();
  });

  /** Abandoning is what the dialog is for; taking the other door must not also destroy the run. */
  it("does not abandon when the work is kept", async () => {
    const user = userEvent.setup();
    activeSession.current = { session_id: "1" };
    renderCard(stuck);
    await openAbandonDialog();
    await user.click(screen.getByRole("button", { name: SEND_ON }));

    expect(interrupt.mutate).not.toHaveBeenCalled();
  });
});

/**
 * Planning shapes a task and Queue runs it. Both columns used to offer Execute, which made
 * dragging to Queue a step that changed nothing and gave the board a way to start work that the
 * scheduler — the thing that owns capacity — knew nothing about.
 */
describe("TaskCard execute affordance", () => {
  it("offers Execute on a Queue card", () => {
    renderCard({ status: "Queue" });
    expect(screen.getByText("Execute")).toBeInTheDocument();
  });

  it.each(["Planning", "InProgress", "Review", "Done"] as const)(
    "omits Execute on a %s card",
    (status) => {
      renderCard({ status });
      expect(screen.queryByText("Execute")).not.toBeInTheDocument();
    },
  );

  /** What Planning offers instead: shape the task, or choose which agents will run it. */
  it("offers Refine and the agent overrides on a Planning card", () => {
    renderCard({ status: "Planning" });
    expect(screen.getByText("Refine")).toBeInTheDocument();
    expect(screen.getByText("Agents")).toBeInTheDocument();
  });
});

/**
 * One button fills the row; two split it evenly. happy-dom does no layout, so the invariant is
 * asserted where it actually lives — every direct child of the row is a `flex-1` item.
 *
 * The way this breaks is not obvious: a tooltip on a *disabled* button needs a wrapper element,
 * because a disabled button emits no pointer events, and that wrapper silently becomes the flex
 * item in the button's place. Refine and a deferred Execute are the two that need one, and both
 * shrank to their content width until the wrapper was given `flex-1` as well.
 */
describe("TaskCard footer proportions", () => {
  const footerItems = (label: string) => {
    const row = screen.getByText(label).closest("div.flex.gap-1");
    expect(row).not.toBeNull();
    return Array.from(row!.children);
  };

  it("gives each of Planning's two buttons an equal share", () => {
    renderCard({ status: "Planning" });
    const items = footerItems("Refine");

    expect(items).toHaveLength(2);
    for (const item of items) expect(item.className).toContain("flex-1");
  });

  it("lets a lone button fill the row, tooltip wrapper or not", () => {
    // A deferred task keeps Execute but wraps it, to explain why pressing it may not start now.
    renderCard({ status: "Queue", execute_requested_at: "2026-08-01T00:00:00Z" });
    const items = footerItems("Execute");

    expect(items).toHaveLength(1);
    expect(items[0].className).toContain("flex-1");
  });
});

/**
 * A claimed task keeps its column, so `Spawning` is the only thing that distinguishes a task
 * waiting to start from one already starting. The card has to say which.
 */
describe("TaskCard spawning state", () => {
  it("shows a starting task as busy and refuses a second Execute", () => {
    renderCard({
      status: "Queue",
      phase: "Spawning",
      phase_status: "Running",
      ball: "Agent",
    });

    expect(screen.getByText("Starting…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /starting/i })).toBeDisabled();
  });

  /**
   * A failed spawn keeps its claim so the card can show it, which would be a dead end without
   * a way to try again.
   */
  it("offers a retry on a failed spawn", () => {
    renderCard({
      status: "Queue",
      phase: "Spawning",
      phase_status: "Failed",
      ball: "User",
    });

    const retry = screen.getByRole("button", { name: /retry/i });
    expect(retry).toBeInTheDocument();
    expect(retry).not.toBeDisabled();
  });

  /**
   * The re-starts — the coder taken on at the plan gate, the rework handoff — claim a task that is
   * already In Progress, so the row reads In Progress with no session for the whole spawn. That
   * used to fall into the lost-session branch and tell the user their run had died.
   */
  it("says nothing about a lost session while a re-start is spawning", () => {
    vi.useFakeTimers();
    try {
      renderCard({
        status: "InProgress",
        phase: "Spawning",
        phase_status: "Running",
        ball: "Agent",
      });
      // The whole point: the debounce elapsing changes nothing, however long the spawn takes.
      act(() => vi.advanceTimersByTime(2100));

      expect(screen.queryByText(/session lost/i)).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /recover/i })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: /starting/i })).toBeDisabled();
    } finally {
      vi.useRealTimers();
    }
  });

  /** A spawn that failed keeps its claim, and a silent "Starting…" would hide it forever. */
  it("offers recovery on a failed re-start rather than a starting state", () => {
    vi.useFakeTimers();
    try {
      renderCard({
        status: "InProgress",
        phase: "Spawning",
        phase_status: "Failed",
        ball: "User",
      });
      // Failed is not starting, so the card takes the ordinary lost-session route and its debounce.
      act(() => vi.advanceTimersByTime(2100));

      expect(screen.getByRole("button", { name: /recover/i })).toBeInTheDocument();
      expect(screen.queryByText("Starting…")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  /**
   * The card sits at the gate long enough to latch the lost-session state, and a warm local agent
   * can leave `Spawning` before the 2s is up. Lowering the latch on the drop rather than debouncing
   * it is what keeps that from firing with no grace period at all.
   */
  it("gives the grace period again after a spawn that outran it", () => {
    vi.useFakeTimers();
    try {
      const at = (phase: TaskPhase, phase_status: PhaseStatus) =>
        makeTask({ status: "InProgress", phase, phase_status, ball: "Agent" });

      const { rerender } = render(<TaskCard task={at("Implementing", "Waiting")} index={0} />);
      act(() => vi.advanceTimersByTime(2100));
      expect(screen.getByRole("button", { name: /recover/i })).toBeInTheDocument();

      // Approved: the claim lands, and the row leaves `Spawning` again before the debounce fires.
      rerender(<TaskCard task={at("Spawning", "Running")} index={0} />);
      act(() => vi.advanceTimersByTime(500));
      rerender(<TaskCard task={at("Implementing", "Running")} index={0} />);
      act(() => vi.advanceTimersByTime(500));

      expect(screen.queryByText(/session lost/i)).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /recover/i })).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  /** And a session that really is gone still says so — the reason Recover exists. */
  it("still reports a session lost outside a spawn", () => {
    vi.useFakeTimers();
    try {
      renderCard({
        status: "InProgress",
        phase: "Implementing",
        phase_status: "Waiting",
        ball: "User",
      });
      act(() => vi.advanceTimersByTime(2100));

      expect(screen.getByText(/session lost/i)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /recover/i })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

/**
 * A deferred task has no phase, because nothing is running — but it is not idle either, and a
 * card that looks untouched after the user was promised a slot is the deferral failing silently.
 */
describe("TaskCard deferred execution", () => {
  const deferred: Partial<Task> = {
    status: "Queue",
    execute_requested_at: "2026-08-05T10:00:00Z",
  };

  it("says a deferred task is waiting for a slot", () => {
    renderCard(deferred);
    expect(screen.getByText(/waiting for a slot/i)).toBeInTheDocument();
  });

  /**
   * The user who has just freed a slot should be able to take it rather than waiting for the
   * next drain, so the button stays live.
   */
  it("keeps Execute available on a deferred task", () => {
    renderCard(deferred);
    expect(screen.getByRole("button", { name: /execute/i })).not.toBeDisabled();
  });

  it("says nothing about a queued task nobody has asked for", () => {
    renderCard({ status: "Queue" });
    expect(screen.queryByText(/waiting for a slot/i)).not.toBeInTheDocument();
  });

  /**
   * The button is where the capacity question is asked. The scheduler's own starts must not ask
   * it — they were already counted against the free slots — so it cannot be the default.
   */
  it("asks whether the host has room before starting", async () => {
    renderCard({ status: "Queue" });

    await userEvent.click(screen.getByRole("button", { name: /execute/i }));

    // `canPickAgent` pinned here rather than everywhere: this card renders `AgentPickerModal`, and
    // the flag is the promise that it does. A start that claimed otherwise would fall back to a
    // toast; one that claimed it falsely would await a dialog nothing shows.
    expect(execute).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }), {
      respectCapacity: true,
      canPickAgent: true,
    });
  });
});

/** Done says the task is finished; it does not say the changes are still sitting in a worktree. */
describe("TaskCard completion", () => {
  it("flags a task whose changes were never merged", () => {
    renderCard({ status: "Done", completion: "LocalOnly" });
    expect(screen.getByText("not merged")).toBeInTheDocument();
  });

  it("flags a task that finished empty-handed", () => {
    renderCard({ status: "Done", completion: "NoChanges" });
    expect(screen.getByText("no changes")).toBeInTheDocument();
  });

  /** Merged is what Done already means, so saying it again is noise. */
  it("says nothing extra about a merged task", () => {
    const { container } = render(
      <TaskCard task={makeTask({ status: "Done", completion: "Merged" })} index={0} />,
    );
    expect(container.textContent).not.toMatch(/not merged|no changes/i);
  });
});

/**
 * A task keeps its session into Review — that is what Join is for. The button existed but the
 * card looked the session up only while the task was In Progress, so it could never render, and
 * nothing asserted otherwise. These pin both halves.
 */
describe("TaskCard session reachability", () => {
  const review: Partial<Task> = {
    status: "Review",
    phase: "Approval",
    phase_status: "Waiting",
    ball: "User",
  };

  it("offers Join on a Review card holding a live session", () => {
    activeSession.current = { session_id: "42" };
    renderCard(review);
    expect(screen.getByText("Join")).toBeInTheDocument();
  });

  it("omits Join on a Review card with no session", () => {
    renderCard(review);
    expect(screen.queryByText("Join")).not.toBeInTheDocument();
  });
});

/**
 * Every other completion is finished business. `LocalOnly` means the changes were committed and
 * never merged, so archiving it silently would put unmerged work out of sight — D36.
 */
describe("TaskCard archiving unmerged work", () => {
  const localOnly: Partial<Task> = { status: "Done", completion: "LocalOnly" };

  it("archives a merged task without asking", async () => {
    renderCard({ status: "Done", completion: "Merged", id: 7 });

    await userEvent.click(screen.getByRole("button", { name: /archive/i }));

    expect(archive).toHaveBeenCalledWith({ projectId: 1, taskId: 7 });
  });

  it("warns before archiving unmerged changes", async () => {
    renderCard(localOnly);

    await userEvent.click(screen.getByRole("button", { name: /archive/i }));

    expect(screen.getByText(/These changes were never merged/i)).toBeInTheDocument();
    expect(archive).not.toHaveBeenCalled();
  });

  it("names the branch and the worktree still holding the work", async () => {
    taskWorktree.current = { id: 3, task_id: 7, path: "/tmp/wt/7", branch_name: "7-fix-cleanup" };
    renderCard(localOnly);

    await userEvent.click(screen.getByRole("button", { name: /archive/i }));

    // Matched as the whole sentence rather than by branch name alone: the card's own branch badge
    // now carries that name too, so a bare `/7-fix-cleanup/` finds two nodes.
    expect(
      screen.getByText(/committed on 7-fix-cleanup.*still at \/tmp\/wt\/7/),
    ).toBeInTheDocument();
  });

  it("archives without touching anything when asked to keep it", async () => {
    taskWorktree.current = { id: 3, task_id: 7, path: "/tmp/wt/7", branch_name: "7-fix-cleanup" };
    renderCard(localOnly);

    await userEvent.click(screen.getByRole("button", { name: /archive/i }));
    await userEvent.click(screen.getByRole("button", { name: /keep everything/i }));

    expect(archive).toHaveBeenCalledWith({ projectId: 1, taskId: 7 });
    expect(deleteWorktree).not.toHaveBeenCalled();
  });

  /**
   * The commits are the unmerged work this dialog exists to protect. Removing the checkout
   * reclaims disk; deleting the branch would destroy exactly what the warning is about.
   */
  it("keeps the branch when removing the worktree", async () => {
    taskWorktree.current = { id: 3, task_id: 7, path: "/tmp/wt/7", branch_name: "7-fix-cleanup" };
    renderCard(localOnly);

    await userEvent.click(screen.getByRole("button", { name: /archive/i }));
    await userEvent.click(screen.getByRole("button", { name: /remove the worktree/i }));

    expect(deleteWorktree).toHaveBeenCalledWith(
      expect.objectContaining({ worktreePath: "/tmp/wt/7", deleteBranch: false }),
      expect.anything(),
    );
  });

  /**
   * A task whose worktree is already gone still has unmerged commits on its branch, so the
   * warning stands — but there is nothing left to offer to remove.
   */
  it("offers no removal when the worktree is already gone", async () => {
    renderCard(localOnly);

    await userEvent.click(screen.getByRole("button", { name: /archive/i }));

    expect(screen.getByText(/These changes were never merged/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /remove the worktree/i })).not.toBeInTheDocument();
  });
});

/**
 * Planning is a working column, not a parked one. The card has to say which of the two it is in,
 * and offer the controls that belong to each.
 */
describe("TaskCard refinement", () => {
  const refining: Partial<Task> = {
    status: "Planning",
    phase: "Refining",
    phase_status: "Running",
    ball: "Agent",
  };

  const atTheGate: Partial<Task> = {
    status: "Planning",
    phase: "Refining",
    phase_status: "Waiting",
    ball: "User",
  };

  it("offers Refine on a task nobody is working on", async () => {
    renderCard({ status: "Planning" });

    await userEvent.click(screen.getByRole("button", { name: /refine/i }));

    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({ id: 7 }),
      expect.objectContaining({ role: "Refiner" }),
    );
  });

  /**
   * The button used to be live on a project that had configured nothing, and pressing it produced
   * a toast about the default agent — an answer to a question the user had not asked, on a
   * project whose actual problem is that no role has a profile.
   *
   * What makes `canRefine` false is the board's to work out, and is covered in
   * `BoardActionsContext.test.tsx`. This pins what the card does with the answer.
   */
  it("does not offer Refine when nothing can run it", async () => {
    canRefine.current = false;
    renderCard({ status: "Planning" });

    const refine = screen.getByRole("button", { name: /refine/i });
    expect(refine).toBeDisabled();

    await userEvent.click(refine);
    expect(execute).not.toHaveBeenCalled();
  });

  /**
   * A stopped preparer left the card failed with only Stop on it, which stops nothing, and no way
   * to start the preparer again.
   */
  it("offers Prepare loop again once the preparer was stopped", async () => {
    renderCard({ ...refining, run_mode: "Loop", phase_status: "Failed", ball: "User" });

    expect(screen.queryByRole("button", { name: /stop/i })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /prepare loop/i }));

    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({ id: 7 }),
      expect.objectContaining({ role: "Preparer" }),
    );
  });

  /**
   * Sharpening a ticket the scheduler may pick up mid-sentence is editing something already on
   * its way to an agent.
   */
  it("does not offer Refine on a queued task", () => {
    renderCard({ status: "Queue" });
    expect(screen.queryByRole("button", { name: /refine/i })).not.toBeInTheDocument();
  });

  /**
   * The bug §3 names: the Planning branch returned Execute unconditionally, so a blocked refiner
   * pulsed amber with nothing on the card to answer it.
   */
  it("offers Respond rather than Execute to a blocked refiner", () => {
    activeSession.current = { session_id: "3" };
    renderCard({ ...refining, phase_status: "Blocked", ball: "User" });

    expect(screen.getByRole("button", { name: /respond/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /execute/i })).not.toBeInTheDocument();
  });

  it("offers Stop while the refiner is working", () => {
    renderCard(refining);
    expect(screen.getByRole("button", { name: /stop/i })).toBeInTheDocument();
  });

  it("opens the proposal at the gate", async () => {
    comments.current = [{ id: 1, kind: "proposal", body: "A sharper description" }];
    renderCard(atTheGate);

    await userEvent.click(screen.getByRole("button", { name: /read proposal/i }));

    expect(screen.getByText("A sharper description")).toBeInTheDocument();
  });

  /**
   * The gate used to show the current description beside the proposal. Both are markdown
   * documents, so half-width preformatted columns read as neither prose nor a diff — and the
   * description is on the card the dialog opened from. The safety the comparison was there for is
   * that accepting is the first write, which the dialog says in words.
   */
  it("shows the proposal on its own, without the description it would replace", async () => {
    comments.current = [{ id: 1, kind: "proposal", body: "A sharper description" }];
    renderCard({ ...atTheGate, description: "The original wording" });

    await userEvent.click(screen.getByRole("button", { name: /read proposal/i }));

    expect(screen.getByText("A sharper description")).toBeInTheDocument();
    expect(screen.queryByText("The original wording")).not.toBeInTheDocument();
    expect(screen.getByText(/nothing has changed yet/i)).toBeInTheDocument();
  });

  it("takes the newest proposal, not the first", async () => {
    comments.current = [
      { id: 1, kind: "proposal", body: "First attempt" },
      { id: 2, kind: "note", body: "not quite" },
      { id: 3, kind: "proposal", body: "Second attempt" },
    ];
    renderCard(atTheGate);

    await userEvent.click(screen.getByRole("button", { name: /read proposal/i }));

    expect(screen.getByText("Second attempt")).toBeInTheDocument();
    expect(screen.queryByText("First attempt")).not.toBeInTheDocument();
  });

  it("accepts and discards through the same command", async () => {
    comments.current = [{ id: 1, kind: "proposal", body: "A sharper description" }];
    renderCard(atTheGate);
    await userEvent.click(screen.getByRole("button", { name: /read proposal/i }));

    await userEvent.click(screen.getByRole("button", { name: /use this description/i }));
    expect(closeRefinement).toHaveBeenCalledWith(
      { projectId: 1, taskId: 7, accept: true },
      expect.anything(),
    );

    closeRefinement.mockClear();
    await userEvent.click(screen.getByRole("button", { name: /discard/i }));
    expect(closeRefinement).toHaveBeenCalledWith(
      { projectId: 1, taskId: 7, accept: false },
      expect.anything(),
    );
  });

  /**
   * An empty proposal is the refiner having finished with nothing to say. Accepting it would
   * blank the description.
   */
  it("refuses to accept an empty proposal", async () => {
    comments.current = [{ id: 1, kind: "proposal", body: "   " }];
    renderCard(atTheGate);

    await userEvent.click(screen.getByRole("button", { name: /read proposal/i }));

    expect(screen.getByRole("button", { name: /use this description/i })).toBeDisabled();
  });
});

/** The plan gate sits inside In Progress, not in Review — it gates an intention, not a diff. */
describe("TaskCard plan gate", () => {
  const atTheGate: Partial<Task> = {
    status: "InProgress",
    phase: "PlanReview",
    phase_status: "Waiting",
    ball: "User",
  };

  /**
   * The label has to ask, not describe. `APPROVAL` under a reviewer that just said `APPROVED`
   * reads as a verdict already delivered — a live run stalled on exactly that.
   */
  it("says what is wanted of the user rather than naming the phase", () => {
    renderCard({
      status: "Review",
      phase: "Approval",
      phase_status: "Waiting",
      ball: "User",
    });

    expect(screen.getByText(/needs your approval/i)).toBeInTheDocument();
    expect(screen.queryByText(/^approval$/i)).not.toBeInTheDocument();
  });

  /**
   * Only when it is the user's move. The same phase with an agent working keeps the stage name,
   * which is the useful thing to know while something is running.
   */
  it("keeps the phase name while the ball is with an agent", () => {
    renderCard({
      status: "Review",
      phase: "SelfReview",
      phase_status: "Running",
      ball: "Agent",
    });

    expect(screen.getByText(/self review/i)).toBeInTheDocument();
    expect(screen.queryByText(/needs your/i)).not.toBeInTheDocument();
  });

  it("offers the plan rather than the running-agent controls", () => {
    renderCard(atTheGate);

    expect(screen.getByRole("button", { name: /read plan/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /abandon/i })).not.toBeInTheDocument();
  });

  /**
   * The plan lives in the task's thread, not in the session that wrote it, so a gate reached days
   * later still works. The card must not report a lost session as the problem — and at this gate
   * there is always no session, because the planner's is closed the moment its plan is taken. A
   * live run put "Session lost / Recover" here with the finished plan unreachable behind it.
   */
  it("says nothing about a lost session at the gate", () => {
    renderCard(atTheGate);
    expect(screen.queryByText(/session lost/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /recover/i })).not.toBeInTheDocument();
  });

  /**
   * No Join either, even if a session somehow survives. There is nothing to say to a planner that
   * has already delivered: the one useful thing to tell it is what is wrong with its plan, and the
   * gate takes that itself.
   */
  it("offers nothing to join at the gate", () => {
    activeSession.current = { session_id: "12" };
    renderCard(atTheGate);
    expect(screen.queryByRole("button", { name: /join/i })).not.toBeInTheDocument();
  });

  /**
   * Rendered, not dumped. A plan is a markdown document — headings, numbered steps, code spans —
   * and the preformatted block it used to land in turned all of that back into its own syntax.
   */
  it("shows the plan as markdown", async () => {
    comments.current = [{ id: 1, kind: "plan", body: "## Steps\n\n1. Do the thing" }];
    renderCard(atTheGate);

    await userEvent.click(screen.getByRole("button", { name: /read plan/i }));

    expect(screen.getByRole("heading", { name: "Steps" })).toBeInTheDocument();
    expect(screen.getByRole("listitem")).toHaveTextContent("Do the thing");
  });

  /**
   * Approving must name the coder. `execute` routes a standing start through the planner when
   * the project has one, so inheriting the default here would plan the plan.
   */
  it("approving starts the coder explicitly", async () => {
    comments.current = [{ id: 1, kind: "plan", body: "1. Do the thing" }];
    renderCard(atTheGate);
    await userEvent.click(screen.getByRole("button", { name: /read plan/i }));

    await userEvent.click(screen.getByRole("button", { name: /start implementing/i }));

    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({ id: 7 }),
      expect.objectContaining({ role: "Coder" }),
    );
  });

  /**
   * The planner's session is never handed on, even when one is somehow still open. It was, once:
   * the coder reused it whenever both roles ran the same agent. That only ever worked when they
   * did, and a project is free to put a different agent — or a different vendor — behind each, so
   * the plan travels as text and the coder always starts clean.
   */
  it("never hands the planner's session to the coder", async () => {
    activeSession.current = { session_id: "12" };
    comments.current = [{ id: 1, kind: "plan", body: "1. Do the thing" }];
    renderCard(atTheGate);
    await userEvent.click(screen.getByRole("button", { name: /read plan/i }));

    await userEvent.click(screen.getByRole("button", { name: /start implementing/i }));

    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({ id: 7 }),
      expect.objectContaining({ role: "Coder" }),
    );
  });

  it("planning again runs the planner with no feedback", async () => {
    comments.current = [{ id: 1, kind: "plan", body: "1. Do the thing" }];
    renderCard(atTheGate);
    await userEvent.click(screen.getByRole("button", { name: /read plan/i }));

    await userEvent.click(screen.getByRole("button", { name: /plan again/i }));

    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({ id: 7 }),
      expect.objectContaining({ role: "Planner", feedback: "" }),
    );
  });

  /**
   * Notes on the plan turn the approve button into a request for a better one. Offering to
   * implement a plan the user has just written objections to would be offering the wrong thing:
   * the objections *are* the answer, and the coder has no way to act on them.
   */
  it("turns approval into a refinement once the plan is annotated", async () => {
    comments.current = [{ id: 1, kind: "plan", body: "1. Do the thing" }];
    renderCard(atTheGate);
    await userEvent.click(screen.getByRole("button", { name: /read plan/i }));

    expect(screen.getByRole("button", { name: /start implementing/i })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("textbox", { name: "" }));

    await userEvent.paste("Use the existing helper");
    await userEvent.click(screen.getByRole("button", { name: /refine plan/i }));

    expect(screen.queryByRole("button", { name: /start implementing/i })).not.toBeInTheDocument();
    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({ id: 7 }),
      expect.objectContaining({ role: "Planner", feedback: "Use the existing helper" }),
    );
  });

  it("refuses to approve an empty plan", async () => {
    comments.current = [{ id: 1, kind: "plan", body: null }];
    renderCard(atTheGate);

    await userEvent.click(screen.getByRole("button", { name: /read plan/i }));

    expect(screen.getByRole("button", { name: /start implementing/i })).toBeDisabled();
  });
});

describe("TaskCard awaiting a pull request", () => {
  const awaitingMerge: Partial<Task> = {
    status: "Review",
    phase: "AwaitingMerge",
    phase_status: "Waiting",
    ball: "External",
    pull_request_url: "https://github.com/acme/widgets/pull/42",
    pull_request_number: 42,
  };

  it("links to the pull request it is waiting on", async () => {
    renderCard(awaitingMerge);

    await userEvent.click(screen.getByRole("button", { name: /pull request #42/i }));

    expect(openUrl).toHaveBeenCalledWith("https://github.com/acme/widgets/pull/42");
  });

  /**
   * Review used to sit beside the pull request link so the diff stayed readable, but the panel it
   * opens is the approval gate — Approve / Rework / Discard — on work that has already been
   * approved and pushed. Pressing it ran a second `save_task_review` + `approve_task_and_merge`.
   */
  it("does not offer the approval gate on work already pushed", () => {
    renderCard(awaitingMerge);

    expect(screen.queryByRole("button", { name: /^review$/i })).not.toBeInTheDocument();
  });

  /**
   * The half of the user's report that was right. The sweep was working and the card said
   * nothing, so for the three minutes between a red build and the next pass a healthy pull
   * request and a broken one looked identical.
   */
  it("says what the forge thinks of the checks", () => {
    renderCard({ ...awaitingMerge, pull_request_ci: "Passing" });

    expect(screen.getByText(/checks passed/i)).toBeInTheDocument();
    expect(screen.getByText(/PR #42/)).toBeInTheDocument();
  });

  /**
   * Green checks are not a green merge: branch protection can hold a pull request every check has
   * passed. The label stays a statement about the checks so the card never points at a button the
   * forge will refuse.
   */
  it("does not promise a merge the forge may refuse", () => {
    renderCard({ ...awaitingMerge, pull_request_ci: "Passing" });

    expect(screen.queryByText(/ready to merge/i)).not.toBeInTheDocument();
  });

  it("says when a build is red", () => {
    renderCard({ ...awaitingMerge, pull_request_ci: "Failing" });

    expect(screen.getByText(/needs fixing/i)).toBeInTheDocument();
  });

  it("says when the checks have not finished", () => {
    renderCard({ ...awaitingMerge, pull_request_ci: "Pending" });

    expect(screen.getByText(/waiting for CI/i)).toBeInTheDocument();
  });

  /**
   * Nothing reported used to render as no label at all, which read exactly like no sweep running.
   * It now says so — and must not borrow either verdict: not "checks passed", which would be a
   * green light nobody earned while a build is still queueing, and not "waiting for CI", which
   * claims a run that may not exist.
   */
  it("says nothing is known when there is nothing to report", () => {
    renderCard({ ...awaitingMerge, pull_request_ci: null });

    expect(screen.getByText(/PR #42/)).toBeInTheDocument();
    expect(screen.getByText(/no checks reported/i)).toBeInTheDocument();
    expect(screen.queryByText(/checks passed/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/waiting for CI/i)).not.toBeInTheDocument();
  });

  /**
   * The card-side twin of `a_conflicted_pull_request_is_amber_and_not_a_closed_one`. A conflict
   * is derived from the lifecycle fields rather than stored, so this pins the derivation: the
   * same phase with the ball on the user and `Waiting` rather than `Failed`.
   */
  it("shows a conflict as something for the user, not as a closed pull request", () => {
    renderCard({ ...awaitingMerge, phase_status: "Waiting", ball: "User" });

    expect(screen.getByText(/conflicts/i)).toBeInTheDocument();
    expect(screen.queryByText(/pull request closed/i)).not.toBeInTheDocument();
  });

  /**
   * Suppressing the gate is only right while the forge is the one holding the ball. A conflicted
   * pull request needs the user, and the gate is the only control that can rework or discard the
   * work — without it the card offers nothing but a link to the conflict.
   */
  it("gives the gate back when a conflict puts the ball on the user", () => {
    renderCard({ ...awaitingMerge, phase_status: "Waiting", ball: "User" });

    expect(screen.getByRole("button", { name: /^review$/i })).toBeInTheDocument();
  });

  // A task can reach AwaitingMerge without a URL only if the write failed, and a button that
  // opens nothing is worse than the ordinary Review card.
  it("falls back to the ordinary Review card when no URL was recorded", () => {
    renderCard({ ...awaitingMerge, pull_request_url: null, pull_request_number: null });

    expect(screen.queryByRole("button", { name: /pull request/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^review$/i })).toBeInTheDocument();
    // And no CI verdict either way: there are no checks on a pull request that was never written.
    expect(screen.queryByText(/no checks reported/i)).not.toBeInTheDocument();
  });
});

describe("TaskCard after a pull request is closed", () => {
  const closed: Partial<Task> = {
    status: "Review",
    phase: "AwaitingMerge",
    phase_status: "Failed",
    ball: "User",
    pull_request_url: "https://github.com/acme/widgets/pull/42",
    pull_request_number: 42,
  };

  // "Awaiting merge · failed" describes nothing that happened. The state is still D28's error
  // state — red, ball with the user — but the words have to say what the forge did.
  it("says the pull request was closed rather than that awaiting merge failed", () => {
    renderCard(closed);

    expect(screen.getByText(/pull request closed/i)).toBeInTheDocument();
    expect(screen.queryByText(/awaiting merge/i)).not.toBeInTheDocument();
  });

  it("still links to the pull request, which is where the reason is", () => {
    renderCard(closed);

    expect(screen.getByRole("button", { name: /pull request #42/i })).toBeInTheDocument();
  });

  // The forge has stopped and the ball is with the user, so rework and discard have to stay
  // reachable — the link alone leaves the card with no way to act on a closed pull request.
  it("keeps the review panel reachable", () => {
    renderCard(closed);

    expect(screen.getByRole("button", { name: /^review$/i })).toBeInTheDocument();
  });
});

describe("TaskCard after a hand-off failed to start", () => {
  // The daemon puts the task back in the phase it claimed it from with `claimed_from` equal to it,
  // and nothing retries it on its own.
  const failedStart = (phase: Task["phase"], status: Task["status"]): Partial<Task> => ({
    status,
    phase,
    phase_status: "Failed",
    ball: "User",
    claimed_from: phase,
  });

  it.each([
    ["Rework", "InProgress", "Coder"],
    ["SelfReview", "Review", "Reviewer"],
    ["AwaitingMerge", "Review", "Coder"],
  ] as const)("offers a retry of the %s stage's agent", async (phase, status, role) => {
    renderCard({
      ...failedStart(phase, status),
      pull_request_url: "https://github.com/acme/widgets/pull/42",
      pull_request_number: 42,
    });

    await userEvent.click(screen.getByRole("button", { name: /^retry$/i }));

    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({ id: 7 }),
      expect.objectContaining({ role }),
    );
  });

  it("names a CI fix that did not start rather than a closed pull request", () => {
    renderCard({
      ...failedStart("AwaitingMerge", "Review"),
      pull_request_url: "https://github.com/acme/widgets/pull/42",
      pull_request_number: 42,
    });

    expect(screen.getByText(/ci fix failed to start/i)).toBeInTheDocument();
    expect(screen.queryByText(/pull request closed/i)).not.toBeInTheDocument();
  });

  it("offers no retry when the stage failed at its work", () => {
    renderCard({ ...failedStart("Rework", "InProgress"), claimed_from: null });

    expect(screen.queryByRole("button", { name: /^retry$/i })).not.toBeInTheDocument();
  });

  it("offers no retry on a closed pull request", () => {
    renderCard({
      ...failedStart("AwaitingMerge", "Review"),
      claimed_from: null,
      pull_request_url: "https://github.com/acme/widgets/pull/42",
    });

    expect(screen.queryByRole("button", { name: /^retry$/i })).not.toBeInTheDocument();
  });
});

describe("TaskCard for an imported task", () => {
  const imported: Partial<Task> = {
    status: "Planning",
    is_imported: true,
    external_id: "PROJ-142",
    external_url: "https://tracker.example/browse/PROJ-142",
  };

  /**
   * The affordance shipped as a bare lucide icon carrying an `href`, which lucide spreads onto the
   * `<svg>` — so it rendered, looked like a link and did nothing. Asserting the icon was present
   * is what would let that through again, so this presses it and pins where it goes.
   */
  it("opens the issue on the tracker it was imported from", async () => {
    renderCard(imported);

    await userEvent.click(screen.getByRole("button", { name: /PROJ-142.*issue tracker/i }));

    expect(openUrl).toHaveBeenCalledWith("https://tracker.example/browse/PROJ-142");
  });

  /**
   * The whole card opens the task detail screen, so the link has to stop the click reaching it —
   * otherwise following the link also navigates away behind the browser.
   */
  it("does not also open the task detail screen", async () => {
    renderCard(imported);

    await userEvent.click(screen.getByRole("button", { name: /PROJ-142.*issue tracker/i }));

    expect(setActiveTaskId).not.toHaveBeenCalled();
  });

  it("offers no tracker link when the import recorded no URL", () => {
    renderCard({ ...imported, external_url: null });

    expect(screen.queryByRole("button", { name: /issue tracker/i })).not.toBeInTheDocument();
  });
});

describe("TaskCard when the agent needs credentials", () => {
  const blockedOnAuth: Partial<Task> = {
    status: "InProgress",
    phase: "Implementing",
    phase_status: "Running",
    ball: "Agent",
  };

  function requireAuth() {
    authRequired.current = {
      agentId: "claude-acp",
      connection: { type: "local" },
      terminalState: "idle",
      terminalId: null,
      lastPrompt: null,
    };
  }

  it("offers Login rather than the ordinary controls", () => {
    requireAuth();
    renderCard(blockedOnAuth);

    expect(screen.getByRole("button", { name: /login/i })).toBeInTheDocument();
  });

  it("opens the auth modal on Login", async () => {
    requireAuth();
    renderCard(blockedOnAuth);

    await userEvent.click(screen.getByRole("button", { name: /login/i }));

    expect(screen.getByRole("button", { name: /finish auth/i })).toBeInTheDocument();
  });

  /**
   * The card tracks which dialog is up separately from the store entry that mounts the modal, so
   * success has to reset both. Clearing only the store would close the modal for now but leave
   * the card still believing the auth dialog is open, and the next time this task needed
   * credentials it would be up before anything asked for it.
   *
   * The store mock deliberately does not clear, which is what makes this test see the card's own
   * value rather than the entry unmounting the modal underneath it.
   */
  it("forgets the auth dialog once authentication succeeds", async () => {
    requireAuth();
    renderCard(blockedOnAuth);

    await userEvent.click(screen.getByRole("button", { name: /login/i }));
    await userEvent.click(screen.getByRole("button", { name: /finish auth/i }));

    expect(clearAuthRequired).toHaveBeenCalledWith("7");
    expect(screen.queryByRole("button", { name: /finish auth/i })).not.toBeInTheDocument();
  });

  /**
   * A refused queue start stays marked to start, and the daemon's queue starts it once the agent
   * is signed in. A second start from the card would only race that one, and lose with an error.
   */
  it("leaves a start that waits for the sign-in to the queue", async () => {
    requireAuth();
    renderCard({ status: "Queue", execute_requested_at: "2026-12-08T10:00:00Z" });
    expect(screen.getByText("Starts once signed in")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /login/i }));
    await userEvent.click(screen.getByRole("button", { name: /finish auth/i }));

    expect(execute).not.toHaveBeenCalled();
  });
});

describe("TaskCard as a loop", () => {
  const loopTask: Partial<Task> = {
    run_mode: "Loop",
    phase: "Iterating",
    phase_status: "Running",
    ball: "Agent",
    loop_config: {
      max_iterations: 12,
      max_build_secs: 7200,
      stall_limit: 2,
      check_timeout_secs: 600,
      sealed_paths: [],
    },
    loop_summary: {
      iteration: 6,
      counted: 5,
      agent_secs: 3000,
      no_change: 0,
      last_summary: "Moving relationships.rs",
      checks: ["Pass", "Fail", "Pending"],
      proposals: 0,
    },
  };

  it("carries the badge, the iteration line and the check bar", () => {
    renderCard(loopTask);
    expect(screen.getByText("Loop")).toBeInTheDocument();
    expect(screen.getByText("Iteration 6/12")).toBeInTheDocument();
    expect(screen.getByText("Moving relationships.rs")).toBeInTheDocument();
    expect(screen.getByLabelText("1 of 3 checks pass")).toBeInTheDocument();
  });

  it("halts a loop after its step, or now, never through the abandon confirmation", async () => {
    renderCard(loopTask);
    await userEvent.click(screen.getByRole("button", { name: /Halt/ }));
    const dialog = screen.getByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Halt" }));
    expect(pauseLoop).toHaveBeenCalledWith({ projectId: 1, taskId: 7 });

    await userEvent.click(screen.getByRole("button", { name: /Halt/ }));
    await userEvent.click(screen.getByRole("radio", { name: /^Now/ }));
    await userEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Halt" }),
    );
    expect(stopLoop).toHaveBeenCalledWith({ projectId: 1, taskId: 7 });
    expect(interrupt.mutate).not.toHaveBeenCalled();
  });

  it("offers Try now while its agent's usage limit holds it", () => {
    const card = renderCard({
      ...loopTask,
      phase_status: "Waiting",
      gate: {
        agent_id: "claude-code",
        resume_at: new Date(Date.now() + 3_600_000).toISOString(),
        window: "five_hour",
        backoff: false,
      },
    });
    expect(screen.getByText("5-hour limit")).toBeInTheDocument();
    expect(card.className).toContain("border-dashed");
    fireEvent.click(screen.getByRole("button", { name: /Try now/ }));
    expect(openGate).toHaveBeenCalledWith({ projectId: 1, agentId: "claude-code" });
  });

  it("says why a queued loop waits while the cap holds it, and starts it anyway", () => {
    loopsHeldBack.current = 2;
    renderCard({ run_mode: "Loop", status: "Queue", phase: null, phase_status: null });
    expect(screen.getByText("2 loops already wait on you")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Start anyway/ }));
    expect(execute).toHaveBeenCalled();
  });

  it("names the automation run that drafted it", () => {
    renderCard({ status: "Planning", drafted_by: { automation: "Nightly triage", run: 12 } });
    expect(screen.getByText("from Nightly triage #12")).toBeInTheDocument();
  });
});
