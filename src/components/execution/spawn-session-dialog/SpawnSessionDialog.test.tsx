import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { WorktreeWithStatus } from "@/types/bindings";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const loadAcp = vi.hoisted(() => vi.fn());
const spawnAcp = vi.hoisted(() => vi.fn());
const spawnTerminal = vi.hoisted(() => vi.fn());
/** Whether the connection has answered which agents it has. */
const discovered = vi.hoisted(() => ({ current: true }));

vi.mock("@/services/execution.service", () => ({
  // A real agent, so the dialog does not fall back to a terminal session — which forces the
  // repository directory and hides the branch picker entirely.
  useAgentDiscoveryQuery: () => ({
    data: discovered.current
      ? { agents: [{ id: "claude-acp", name: "Claude", spawn_deps: [] }] }
      : undefined,
    isLoading: !discovered.current,
  }),
  useSpawnAcpSessionMutation: () => ({ mutate: spawnAcp, isPending: false }),
  useSpawnInteractiveExecutionMutation: () => ({ mutate: spawnTerminal, isPending: false }),
  useLoadAcpSessionMutation: () => ({ mutate: loadAcp, isPending: false }),
}));

vi.mock("@/services/project.service", () => ({
  useProjectSettings: () => ({
    data: { default_workspace_mode: "NewWorktree", default_agent: "claude-acp" },
  }),
  useProjectBranchesQuery: () => ({
    data: [{ local: ["main"], remote: ["origin/main", "origin/maestro/great-lynx-58"] }, "main"],
    isFetching: false,
  }),
}));

// The project's default. Non-empty is the whole point: it is what used to overwrite the seed.
vi.mock("@/hooks/useDefaultBaseBranch", () => ({ useDefaultBaseBranch: () => "main" }));

const resolveWorktree = vi.hoisted(() =>
  vi.fn(async () => ({
    cwd: "C:/repo/.maestro/worktrees/session-9",
    branchName: "pr-412",
    created: { id: 9, path: "C:/repo/.maestro/worktrees/session-9", branchName: "pr-412" },
  })),
);

vi.mock("@/hooks/useResolveWorktree", () => ({
  useResolveWorktree: () => ({ resolveWorktree, isCreatingWorktree: false }),
}));

vi.mock("@/store/configStore", () => ({ usePreflightToolChecks: () => [] }));

vi.mock("@/store/projectStore", () => ({
  useIsGitRepo: () => true,
  useSelectedProject: () => ({ id: 1, path: "C:/repo" }),
}));

const { SpawnSessionDialog } = await import("./SpawnSessionDialog");
const { useFileSessionStore } = await import("@/store/fileSessionStore");

function worktree(): WorktreeWithStatus {
  return {
    id: 7,
    project_id: 1,
    task_id: null,
    branch_name: "maestro/other-42",
    path: "C:/repo/.maestro/worktrees/session-42",
    changed_files_count: 0,
    created_at: null,
    task_name: null,
    is_zombie: false,
    is_orphan: false,
    diff_stat: null,
    base_branch: "origin/main",
    ahead_behind: { ahead: 0, behind: 0 },
    commit_count: 0,
    last_activity_at: null,
    last_commit_subject: null,
    detached_at: null,
    head_sha: "1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d",
    upstream_gone: false,
  };
}

type Props = Parameters<typeof SpawnSessionDialog>[0];

function renderDialog(
  seed?: Props["seed"],
  resume?: Props["resume"],
  worktrees: WorktreeWithStatus[] = [worktree()],
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // Built per call: React skips an element it is handed twice.
  const dialog = () => (
    <QueryClientProvider client={client}>
      <SpawnSessionDialog
        open
        onOpenChange={vi.fn()}
        projectId={1}
        repoPath="C:/repo"
        connection={{ type: "local" }}
        worktrees={worktrees}
        onSuccess={vi.fn()}
        seed={seed}
        resume={resume}
      />
    </QueryClientProvider>
  );
  const view = render(dialog());
  return { ...view, refresh: () => view.rerender(dialog()) };
}

describe("SpawnSessionDialog opened before the agents are known", () => {
  // A remote connection takes seconds to answer. The dialog used to settle on a terminal in the
  // repository directory and stay there when the default agent turned up.
  it("starts the project's default agent once it is found", async () => {
    spawnAcp.mockClear();
    discovered.current = false;
    const { refresh } = renderDialog({ workspaceMode: "ReuseWorkspace", worktree: worktree() });
    discovered.current = true;
    refresh();

    fireEvent.click(screen.getByRole("button", { name: /start session/i }));
    await waitFor(() => expect(spawnAcp).toHaveBeenCalled());
    expect(spawnAcp.mock.calls[0]![0]).toMatchObject({ agentId: "claude-acp" });
  });

  it("keeps a terminal the user picked while waiting", async () => {
    spawnTerminal.mockClear();
    discovered.current = false;
    const { refresh } = renderDialog({ workspaceMode: "ReuseWorkspace", worktree: worktree() });
    fireEvent.click(screen.getByRole("button", { name: /terminal/i }));
    discovered.current = true;
    refresh();

    fireEvent.click(screen.getByRole("button", { name: /start session/i }));
    await waitFor(() => expect(spawnTerminal).toHaveBeenCalled());
  });
});

describe("SpawnSessionDialog files session", () => {
  it("opens in the chosen worktree, with no process and no new worktree", async () => {
    useFileSessionStore.setState({ sessions: [] });
    renderDialog({ workspaceMode: "ReuseWorkspace", worktree: worktree() });

    fireEvent.click(screen.getByRole("button", { name: /files/i }));
    fireEvent.click(screen.getByRole("button", { name: /start session/i }));

    await waitFor(() => expect(useFileSessionStore.getState().sessions).toHaveLength(1));
    expect(useFileSessionStore.getState().sessions[0]).toMatchObject({
      execution_mode: "files",
      cwd: "C:/repo/.maestro/worktrees/session-42",
      branch_name: "maestro/other-42",
      project_id: 1,
    });
    expect(spawnAcp).not.toHaveBeenCalled();
    expect(resolveWorktree).not.toHaveBeenCalled();
  });

  it("falls back to the repository rather than creating a worktree", async () => {
    useFileSessionStore.setState({ sessions: [] });
    renderDialog();

    fireEvent.click(screen.getByRole("button", { name: /files/i }));
    fireEvent.click(screen.getByRole("button", { name: /start session/i }));

    await waitFor(() => expect(useFileSessionStore.getState().sessions).toHaveLength(1));
    expect(useFileSessionStore.getState().sessions[0].cwd).toBe("C:/repo");
    expect(resolveWorktree).not.toHaveBeenCalled();
  });

  it("is not offered when resuming a conversation", () => {
    renderDialog(undefined, { agentId: "claude-acp", acpSessionId: "abc" });
    expect(screen.queryByRole("button", { name: /files/i })).not.toBeInTheDocument();
  });
});

describe("SpawnSessionDialog terminal session", () => {
  /**
   * The main worktree is matched to the project by path, and git spells that path its own way
   * (`C:/repo` for a stored `C:\repo`). With no match the button stayed disabled, because the
   * terminal used to need the main worktree's branch to find where to start.
   */
  it("starts in the repository directory when no main worktree matches its path", async () => {
    spawnTerminal.mockClear();
    renderDialog();

    fireEvent.click(screen.getByRole("button", { name: /terminal/i }));
    const start = screen.getByRole("button", { name: /start session/i });
    expect(start).toBeEnabled();
    fireEvent.click(start);

    await waitFor(() => expect(spawnTerminal).toHaveBeenCalled());
    expect(spawnTerminal.mock.calls[0]![0]).toMatchObject({ cwd: "C:/repo" });
  });

  /**
   * An untracked worktree on a detached HEAD reports its branch as "unknown", which the backend's
   * lookup by branch could never find. The path is what the user picked, so it is what is sent.
   */
  it("starts in a detached untracked worktree by its path", async () => {
    spawnTerminal.mockClear();
    const detached = {
      ...worktree(),
      id: null,
      is_orphan: true,
      branch_name: "unknown",
      detached_at: "1a2b3c4",
      path: "C:/repo/.claude/worktrees/elsewhere",
    };
    renderDialog({ workspaceMode: "ReuseWorkspace", worktree: detached }, undefined, [detached]);

    fireEvent.click(screen.getByRole("button", { name: /terminal/i }));
    fireEvent.click(screen.getByRole("button", { name: /start session/i }));

    await waitFor(() => expect(spawnTerminal).toHaveBeenCalled());
    expect(spawnTerminal.mock.calls[0]![0]).toMatchObject({
      cwd: "C:/repo/.claude/worktrees/elsewhere",
    });
  });
});

describe("SpawnSessionDialog seeding", () => {
  /**
   * The Worktrees panel opens this dialog already knowing the branch, and the branch is the whole
   * point of the action — a session started on the project default instead of the pull request's
   * branch is on the wrong code, silently.
   *
   * This regressed on the interaction between two effects rather than on either one: the reset
   * applies the seed, then the "fill the default in if branches loaded late" effect ran in the
   * same commit still holding the empty `baseBranch` its render had captured, and overwrote it.
   */
  it("keeps the seeded branch rather than the project default", async () => {
    renderDialog({
      workspaceMode: "NewWorktree",
      branchMode: "Checkout",
      baseBranch: "origin/maestro/great-lynx-58",
      sessionName: "Ship it",
    });

    expect(await screen.findByText("origin/maestro/great-lynx-58")).toBeInTheDocument();
    expect(screen.queryByText("main")).not.toBeInTheDocument();
  });

  /**
   * The other half of the same effect: with nothing seeded it still has to supply the default,
   * which is what it was there for in the first place.
   */
  it("still falls back to the project default when nothing is seeded", async () => {
    renderDialog();
    expect(await screen.findByText("main")).toBeInTheDocument();
  });

  /**
   * A fork's pull request has no branch on the remote, so the picker has nothing to offer and is
   * replaced by a line naming what will be checked out. Leaving the picker up would show an
   * editable ref that does not resolve, and let the user "correct" it into a failed checkout.
   */
  it("replaces the branch picker with the pull request when one is seeded", async () => {
    renderDialog({
      workspaceMode: "NewWorktree",
      branchMode: "Checkout",
      baseBranch: "main",
      pullRequestNumber: 412,
      headBranch: "patch-1",
      sessionName: "Review the fork",
    });

    expect(await screen.findByText(/#412 · patch-1/)).toBeInTheDocument();
    expect(screen.getByText(/A new worktree on pr-412/)).toBeInTheDocument();
    // No branch picker, so the project default it would have shown is nowhere on screen.
    expect(screen.queryByText("main")).not.toBeInTheDocument();
  });

  /**
   * The number is what makes the difference between fetching the forge's ref and checking out
   * `origin/<head_branch>` — which for a fork is either nothing or somebody else's branch. Losing
   * it between the panel and the backend is the original bug, one layer further down.
   */
  it("hands the pull request number to the worktree it creates", async () => {
    resolveWorktree.mockClear();
    renderDialog({
      workspaceMode: "NewWorktree",
      branchMode: "Checkout",
      baseBranch: "main",
      pullRequestNumber: 412,
      headBranch: "patch-1",
      sessionName: "Review the fork",
    });

    fireEvent.click(await screen.findByRole("button", { name: "Start Session" }));

    await waitFor(() => expect(resolveWorktree).toHaveBeenCalled());
    expect(resolveWorktree).toHaveBeenCalledWith(
      expect.objectContaining({
        pullRequest: 412,
        // Recorded on the row and counted against, not checked out.
        baseBranch: "main",
        // The backend names the branch `pr-412`; asking for one here would be a second answer.
        newBranchName: null,
      }),
    );
  });

  /**
   * The same call without a seed must carry no number, or every ordinary session would be routed
   * through the pull request path.
   */
  it("sends no pull request when the dialog was not seeded with one", async () => {
    resolveWorktree.mockClear();
    renderDialog({
      workspaceMode: "NewWorktree",
      branchMode: "Checkout",
      baseBranch: "origin/maestro/great-lynx-58",
      sessionName: "Ship it",
    });

    fireEvent.click(await screen.findByRole("button", { name: "Start Session" }));

    await waitFor(() => expect(resolveWorktree).toHaveBeenCalled());
    expect(resolveWorktree).toHaveBeenCalledWith(
      expect.objectContaining({ pullRequest: null, baseBranch: "origin/maestro/great-lynx-58" }),
    );
  });
});

describe("SpawnSessionDialog reusing a worktree", () => {
  /**
   * A pull request row seeds the worktree on its branch. The "fill a default once worktrees load"
   * effect ran in the same commit as the reset, still holding the initial null, and replaced the
   * seed with the first worktree in the list, so the session started on some other branch.
   */
  it("keeps the seeded worktree rather than the first one in the list", async () => {
    spawnAcp.mockClear();
    const first = worktree();
    const seeded = {
      ...worktree(),
      id: 8,
      branch_name: "feature/pr-head",
      path: "C:/repo/.maestro/worktrees/session-43",
    };
    renderDialog(
      { workspaceMode: "ReuseWorkspace", worktree: seeded, sessionName: "Review it" },
      undefined,
      [first, seeded],
    );

    fireEvent.click(await screen.findByRole("button", { name: "Start Session" }));
    await waitFor(() => expect(spawnAcp).toHaveBeenCalled());
    expect(spawnAcp.mock.calls[0]![0]).toMatchObject({
      cwd: "C:/repo/.maestro/worktrees/session-43",
      worktreeBranch: "feature/pr-head",
      nameChosen: true,
    });
  });

  /**
   * A worktree card's "Start session" seeds that worktree even when Maestro does not track it. The
   * dropdown offered tracked worktrees only, so the seed sat in state with nothing shown selected.
   */
  it("shows a seeded untracked worktree as selected", async () => {
    const untracked = {
      ...worktree(),
      id: null,
      is_orphan: true,
      branch_name: "feature/elsewhere",
      path: "C:/repo/.claude/worktrees/elsewhere",
    };
    renderDialog({ workspaceMode: "ReuseWorkspace", worktree: untracked }, undefined, [
      worktree(),
      untracked,
    ]);

    const trigger = await screen.findByRole("combobox", { name: "Workspace" });
    expect(trigger.textContent).toContain("feature/elsewhere");
  });
});

describe("SpawnSessionDialog resuming", () => {
  /**
   * Session History reopens a conversation the agent recorded, so only that agent can take it and
   * a terminal cannot. The seeded workspace is where it reopens, under the seeded name.
   */
  it("offers only the session's agent and reopens it in the seeded worktree", async () => {
    renderDialog(
      { workspaceMode: "ReuseWorkspace", worktree: worktree(), sessionName: "Old chat" },
      { agentId: "claude-acp", acpSessionId: "acp-1" },
    );

    expect(screen.getByText("Resume Session", { selector: "h2" })).toBeInTheDocument();
    expect(screen.queryByText("Terminal")).not.toBeInTheDocument();
    expect(screen.getByDisplayValue("Old chat")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Resume Session" }));
    await waitFor(() => expect(loadAcp).toHaveBeenCalled());
    expect(loadAcp.mock.calls[0]![0]).toMatchObject({
      agentId: "claude-acp",
      acpSessionId: "acp-1",
      cwd: "C:/repo/.maestro/worktrees/session-42",
      sessionName: "Old chat",
      nameChosen: false,
      worktreeBranch: "maestro/other-42",
    });
  });

  it("counts a name as chosen once it is edited", async () => {
    loadAcp.mockClear();
    renderDialog(
      { workspaceMode: "ReuseWorkspace", worktree: worktree(), sessionName: "Old chat" },
      { agentId: "claude-acp", acpSessionId: "acp-1" },
    );
    fireEvent.change(screen.getByDisplayValue("Old chat"), { target: { value: "New name" } });
    fireEvent.click(screen.getByRole("button", { name: "Resume Session" }));
    await waitFor(() => expect(loadAcp).toHaveBeenCalled());
    expect(loadAcp.mock.calls[0]![0]).toMatchObject({ sessionName: "New name", nameChosen: true });
  });
});
