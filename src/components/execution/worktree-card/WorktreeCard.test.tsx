import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WorktreeCard } from "./WorktreeCard";
import { defaultScope } from "@/components/execution/diff/WorktreeDiffPanel";
import { useNavigationStore } from "@/store/navigationStore";
import { useDeleteWorktreeMutation } from "@/services/worktree.service";
import type { ActiveSessionInfo, WorktreeWithStatus } from "@/types/bindings";

/** A removal that never finishes, so the card can be looked at while it is still going. */
vi.mock("@/lib/tauri-utils", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/tauri-utils")>();
  const deleteWorktree = () => new Promise(() => {});
  return {
    ...actual,
    api: new Proxy(actual.api, {
      get: (target, key) => (key === "deleteWorktree" ? deleteWorktree : Reflect.get(target, key)),
    }),
  };
});

/**
 * A worktree whose agent has finished and committed has a clean working tree, so every field the
 * card can see about uncommitted work reads empty. It still has a branch worth reviewing, and it
 * used to be unopenable — the click was swallowed with nothing on the card to explain it.
 */
function worktree(overrides: Partial<WorktreeWithStatus> = {}): WorktreeWithStatus {
  return {
    id: 1,
    project_id: 1,
    task_id: null,
    path: "/repo/.maestro/worktrees/session-1",
    branch_name: "maestro/some-branch",
    base_branch: "main",
    created_at: null,
    task_name: null,
    changed_files_count: 0,
    diff_stat: null,
    ahead_behind: null,
    commit_count: null,
    last_activity_at: null,
    last_commit_subject: null,
    detached_at: null,
    head_sha: "1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d",
    upstream_gone: false,
    is_zombie: false,
    is_orphan: false,
    ...overrides,
  };
}

function session(overrides: Partial<ActiveSessionInfo> = {}): ActiveSessionInfo {
  return {
    session_id: "1",
    session_name: null,
    agent_id: "claude",
    execution_mode: "acp",
    started_at: "2026-08-29T00:00:00Z",
    task_id: null,
    task_name: null,
    task_role: null,
    branch_name: null,
    acp_session_id: null,
    cwd: "/repo/.maestro/worktrees/session-1",
    supports_session_list: false,
    supports_session_load: false,
    supports_session_close: false,
    supports_session_delete: false,
    project_id: 1,
    ...overrides,
  };
}

const NOW = Date.parse("2026-08-29T12:00:00Z");

/**
 * The card carries push and pull controls, which are mutations, so it needs a client even in the
 * tests that never fire one.
 */
function withClient(node: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={client}>{node}</QueryClientProvider>;
}

function renderCard(
  wt: WorktreeWithStatus,
  {
    sessions = [] as ActiveSessionInfo[],
    onSelect = vi.fn(),
    onDelete = vi.fn(),
    onStartSession = vi.fn(),
  } = {},
) {
  render(
    withClient(
      <WorktreeCard
        worktree={wt}
        repoPath="/repo"
        projectId={1}
        sessions={sessions}
        now={NOW}
        onSelect={onSelect}
        onDelete={onDelete}
        onStartSession={onStartSession}
      />,
    ),
  );
  return { onSelect, onDelete, onStartSession };
}

beforeEach(() => {
  useNavigationStore.setState({
    activeTab: "worktrees",
    activeTaskId: null,
    pendingAgentId: null,
    pendingSessionId: null,
    pendingWorktreeId: null,
  });
});

describe("WorktreeCard", () => {
  it("opens a worktree whose work is all committed", async () => {
    const user = userEvent.setup();
    const { onSelect } = renderCard(worktree());

    await user.click(screen.getByText("maestro/some-branch"));

    expect(onSelect).toHaveBeenCalledWith("/repo/.maestro/worktrees/session-1");
  });

  // `ahead_behind` counts against the upstream, so a pushed branch reads 0/0 and cannot be used
  // to detect reviewable work. Pinned because it is the obvious-looking fix that does not work.
  it("opens a pushed branch, which is level with its upstream", async () => {
    const user = userEvent.setup();
    const { onSelect } = renderCard(worktree({ ahead_behind: { ahead: 0, behind: 0 } }));

    await user.click(screen.getByText("maestro/some-branch"));

    expect(onSelect).toHaveBeenCalledOnce();
  });

  it("does not open the diff when the delete button is pressed", async () => {
    const user = userEvent.setup();
    const { onSelect, onDelete } = renderCard(worktree());

    await user.click(screen.getByRole("button", { name: "Delete worktree" }));

    expect(onDelete).toHaveBeenCalledOnce();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("starts a session on the worktree without opening its diff", async () => {
    const user = userEvent.setup();
    const wt = worktree();
    const { onSelect, onStartSession } = renderCard(wt);

    await user.click(screen.getByRole("button", { name: "Start session" }));

    expect(onStartSession).toHaveBeenCalledWith(wt);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("offers no new session while an agent is already running in the worktree", () => {
    renderCard(worktree(), { sessions: [session()] });

    expect(screen.queryByRole("button", { name: "Start session" })).not.toBeInTheDocument();
  });
});

describe("WorktreeCard identity", () => {
  it("titles the card with the task, and keeps the folder name for the branch line", () => {
    renderCard(worktree({ task_id: 7, task_name: "Fix the diff panel" }));

    expect(screen.getByText("Fix the diff panel")).toBeInTheDocument();
    expect(screen.getByText("maestro/some-branch")).toBeInTheDocument();
  });

  it("falls back to the folder name when there is no task", () => {
    renderCard(worktree());

    expect(screen.getByText("session-1")).toBeInTheDocument();
  });

  /**
   * Every card carries the tooltip, with or without a task: the folder name alone does not say
   * where the folder is, which is the question as soon as a project has worktrees outside
   * `.maestro/`.
   *
   * Asserted on the trigger rather than the tooltip's text because base-ui portals the popup and
   * happy-dom does not mount it; `relativeWorktreePath` covers the text itself.
   */
  it("always carries the location tooltip", () => {
    const withTask = render(
      withClient(
        <WorktreeCard
          worktree={worktree({ task_id: 7, task_name: "Fix the diff panel" })}
          repoPath="/repo"
          projectId={1}
          sessions={[]}
          now={NOW}
          onSelect={vi.fn()}
          onDelete={vi.fn()}
        />,
      ),
    );
    expect(withTask.container.querySelector("[data-slot='tooltip-trigger']")).not.toBeNull();

    const withoutTask = render(
      withClient(
        <WorktreeCard
          worktree={worktree()}
          repoPath="/repo"
          projectId={1}
          sessions={[]}
          now={NOW}
          onSelect={vi.fn()}
          onDelete={vi.fn()}
        />,
      ),
    );
    expect(withoutTask.container.querySelector("[data-slot='tooltip-trigger']")).not.toBeNull();
  });

  /**
   * The repository directory sits in the same grid as the worktrees and otherwise reads exactly
   * like them, which is the confusion this label exists to remove.
   */
  it("marks the repository directory as such, and offers no way to delete it", () => {
    renderCard(worktree({ path: "/repo", branch_name: "main" }));

    expect(screen.getByLabelText("Repository")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete worktree" })).not.toBeInTheDocument();
  });

  it("leaves an ordinary worktree unlabelled", () => {
    renderCard(worktree());

    expect(screen.queryByLabelText("Repository")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete worktree" })).toBeInTheDocument();
  });

  /**
   * `branch_name` keeps the name recorded at creation because branch operations still need it.
   * Rendering it would tell the user a branch is checked out when it is not.
   */
  it("says the head is detached instead of naming a branch that is not checked out", () => {
    renderCard(worktree({ detached_at: "a3f19c2" }));

    expect(screen.getByText("detached at a3f19c2")).toBeInTheDocument();
    expect(screen.queryByText("maestro/some-branch")).not.toBeInTheDocument();
  });
});

describe("WorktreeCard metrics", () => {
  it("shows nothing at all for a worktree with no activity, changes or commits", () => {
    // A digit-free path and branch, so any digit on the card can only have come from a metric.
    const { container } = render(
      withClient(
        <WorktreeCard
          worktree={worktree({
            path: "/repo/.maestro/worktrees/scratch",
            branch_name: "maestro/quiet",
          })}
          repoPath="/repo"
          projectId={1}
          sessions={[]}
          now={NOW}
          onSelect={vi.fn()}
          onDelete={vi.fn()}
        />,
      ),
    );

    // No zeroes and no words explaining them — the row is simply absent.
    expect(container.textContent).not.toMatch(/\d/);
  });

  it("drops the counts that are zero and keeps the ones that are not", () => {
    renderCard(
      worktree({
        diff_stat: "2 files changed, 14 insertions(+)",
        commit_count: 3,
        ahead_behind: { ahead: 3, behind: 0 },
        last_activity_at: new Date(NOW - 5 * 60_000).toISOString(),
      }),
    );

    expect(screen.getByText("+14")).toBeInTheDocument();
    expect(screen.getByText("↑3")).toBeInTheDocument();
    expect(screen.getByText("5 min")).toBeInTheDocument();
    expect(screen.queryByText(/^−/)).not.toBeInTheDocument();

    // The drop-at-zero rule reaches the controls too: nothing to pull means no pull chip, not a
    // chip showing zero.
    expect(screen.queryByRole("button", { name: "Pull from remote" })).not.toBeInTheDocument();
  });

  /**
   * A settled worktree must read exactly as it did before push and pull existed: no controls, no
   * dangling separator waiting for one. The refresh button is what re-reads the counts.
   */
  it("adds nothing to a branch that is level with its remote", () => {
    const { container } = render(
      withClient(
        <WorktreeCard
          worktree={worktree({
            path: "/repo/.maestro/worktrees/scratch",
            branch_name: "maestro/quiet",
            ahead_behind: { ahead: 0, behind: 0 },
            last_activity_at: new Date(NOW - 5 * 60_000).toISOString(),
          })}
          repoPath="/repo"
          projectId={1}
          sessions={[]}
          now={NOW}
          onSelect={vi.fn()}
          onDelete={vi.fn()}
        />,
      ),
    );

    expect(screen.queryByRole("button", { name: "Push to remote" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pull from remote" })).not.toBeInTheDocument();
    expect(container.textContent).not.toMatch(/[↑↓·]/);
  });
});

describe("WorktreeCard footer", () => {
  it("has no footer when nothing in Maestro is using the worktree", () => {
    renderCard(worktree());

    expect(screen.queryByRole("button", { name: /used by/i })).not.toBeInTheDocument();
    expect(screen.queryByText("USED BY")).not.toBeInTheDocument();
  });

  // The card is handed the sessions running here and does no path matching of its own — see
  // `sessionsByWorktree`, which is where a session is attributed to exactly one worktree.
  it("lists the task and each ACP session, and counts shells without listing them", async () => {
    const user = userEvent.setup();
    renderCard(worktree({ task_id: 7, task_name: "Fix the diff panel" }), {
      sessions: [
        session({ session_id: "11", session_name: "claude" }),
        session({ session_id: "12", session_name: "gemini" }),
        session({ session_id: "13", execution_mode: "pty" }),
      ],
    });

    await user.click(screen.getByRole("button", { name: "Show what uses this worktree" }));

    expect(screen.getByRole("button", { name: "Fix the diff panel" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "claude" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "gemini" })).toBeInTheDocument();
    expect(screen.getByText("1 shell running here")).toBeInTheDocument();
  });

  /**
   * Suppressing the count on the repository directory would be the wrong fix for it being wrong:
   * an agent whose cwd really is the repository root is working in the checkout everyone shares,
   * which is the case most worth surfacing.
   */
  it("still shows a footer on the repository directory when an agent runs there", async () => {
    const user = userEvent.setup();
    renderCard(worktree({ path: "/repo", branch_name: "main" }), {
      sessions: [session({ session_id: "21", session_name: "claude", cwd: "/repo" })],
    });

    await user.click(screen.getByRole("button", { name: "Show what uses this worktree" }));

    expect(screen.getByRole("button", { name: "claude" })).toBeInTheDocument();
  });

  it("navigates to the specific session that was clicked", async () => {
    const user = userEvent.setup();
    renderCard(worktree(), {
      sessions: [
        session({ session_id: "11", session_name: "claude" }),
        session({ session_id: "12", session_name: "gemini" }),
      ],
    });

    await user.click(screen.getByRole("button", { name: "Show what uses this worktree" }));
    await user.click(screen.getByRole("button", { name: "gemini" }));

    const state = useNavigationStore.getState();
    expect(state.activeTab).toBe("agents");
    expect(state.pendingSessionId).toBe("12");
  });

  it("navigates to the task", async () => {
    const user = userEvent.setup();
    renderCard(worktree({ task_id: 7, task_name: "Fix the diff panel" }));

    await user.click(screen.getByRole("button", { name: "Show what uses this worktree" }));
    await user.click(screen.getByRole("button", { name: "Fix the diff panel" }));

    const state = useNavigationStore.getState();
    expect(state.activeTab).toBe("kanban");
    expect(state.activeTaskId).toBe(7);
  });
});

/**
 * Opening the card is only half of it: a committed worktree opened on the uncommitted scope shows
 * an empty panel, which is the same confusion by another route.
 */
describe("defaultScope", () => {
  it("opens a committed worktree on everything since the base branch", () => {
    expect(defaultScope(worktree())).toEqual({ type: "all" });
  });

  it("opens a dirty worktree on its uncommitted changes", () => {
    expect(defaultScope(worktree({ changed_files_count: 2 }))).toEqual({ type: "uncommitted" });
    expect(defaultScope(worktree({ diff_stat: "1 file changed" }))).toEqual({
      type: "uncommitted",
    });
  });

  // The panel is handed null while its dialog is closed; that must not pick a scope for the next
  // worktree to inherit.
  it("leaves the scope alone when there is no worktree", () => {
    expect(defaultScope(null)).toEqual({ type: "uncommitted" });
  });

  // Deleting is fired from a dialog that closes at once, so the card is what says it is going.
  it("shows a worktree being deleted as unavailable", async () => {
    const wt = worktree();
    function Deleter() {
      const { mutate } = useDeleteWorktreeMutation();
      const vars = {
        projectId: 1,
        worktreePath: wt.path,
        branchName: wt.branch_name,
        worktreeId: wt.id ?? null,
        deleteBranch: false,
      };
      return <button onClick={() => mutate(vars)}>remove</button>;
    }
    const onSelect = vi.fn();
    render(
      withClient(
        <>
          <Deleter />
          <WorktreeCard
            worktree={wt}
            repoPath="/repo"
            projectId={1}
            sessions={[]}
            now={NOW}
            onSelect={onSelect}
            onDelete={vi.fn()}
            onStartSession={vi.fn()}
          />
        </>,
      ),
    );
    expect(screen.queryByText("Deleting")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "remove" }));

    expect(await screen.findByText("Deleting")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Delete worktree" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Start session" })).toBeNull();
  });
});
