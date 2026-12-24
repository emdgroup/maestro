import { useEffect } from "react";
import { describe, it, expect, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { DiscoveredAgent, WorktreeWithStatus } from "@/types/bindings";
import { resumeWorkspace, useSessionHistory } from "./useSessionHistory";

/** The agents whose sessions were asked for. Recorded on commit, which is when a query fetches. */
const listed = vi.hoisted(() => [] as (string | null)[]);
vi.mock("@/services/execution.service", () => ({
  useSessionListQuery: (
    agentId: string | null,
    _repoPath: string,
    _connection: unknown,
    _projectId: number,
    open: boolean,
  ) => {
    useEffect(() => {
      if (open) listed.push(agentId);
    }, [agentId, open]);
    return { data: undefined };
  },
  useRenameAcpSessionMutation: () => ({}),
  useDeleteAcpSessionMutation: () => ({}),
}));

const REPO = "/home/me/proj";
const worktrees = [
  { path: "/home/me/proj", branch_name: "main" },
  { path: "/home/me/proj/.maestro/worktrees/task-7", branch_name: "feat/seven" },
] as WorktreeWithStatus[];

describe("useSessionHistory", () => {
  it("reopens on the default agent without listing the one last looked at", () => {
    const props = {
      agents: [{ id: "claude" }, { id: "codex" }] as DiscoveredAgent[],
      defaultAgentId: "claude",
      repoPath: REPO,
      connection: { type: "local" as const },
      projectId: 1,
      worktrees,
    };
    const { result, rerender } = renderHook(({ open }) => useSessionHistory({ ...props, open }), {
      initialProps: { open: true },
    });
    act(() => result.current.setAgentId("codex"));
    // Still the user's pick while the dialog stays open.
    rerender({ open: true });
    expect(result.current.agentId).toBe("codex");

    rerender({ open: false });
    listed.length = 0;
    rerender({ open: true });
    expect(result.current.agentId).toBe("claude");
    expect(listed).toEqual(["claude"]);
  });
});

describe("resumeWorkspace", () => {
  it("offers a new worktree when no folder was ever recorded", () => {
    expect(resumeWorkspace(null, REPO, worktrees)).toEqual({ workspaceMode: "NewWorktree" });
    expect(resumeWorkspace(undefined, REPO, worktrees)).toEqual({ workspaceMode: "NewWorktree" });
  });

  it("uses the project directory for a session recorded in the root", () => {
    expect(resumeWorkspace("", REPO, worktrees)).toEqual({ workspaceMode: "RepositoryDirectory" });
  });

  it("uses the project directory even when git does not list the root as a worktree", () => {
    expect(resumeWorkspace("", REPO, [worktrees[1]!])).toEqual({
      workspaceMode: "RepositoryDirectory",
    });
  });

  it("reuses the recorded worktree, resolved against the current root", () => {
    expect(resumeWorkspace(".maestro/worktrees/task-7", REPO, worktrees)).toEqual({
      workspaceMode: "ReuseWorkspace",
      worktree: worktrees[1],
    });
  });

  it("offers a new worktree when the recorded one no longer exists", () => {
    expect(resumeWorkspace(".maestro/worktrees/task-99", REPO, worktrees)).toEqual({
      workspaceMode: "NewWorktree",
    });
  });

  it("matches across separator styles", () => {
    const wt = {
      path: "C:\\dev\\proj\\.maestro\\worktrees\\task-7\\",
      branch_name: "feat/seven",
    } as WorktreeWithStatus;
    expect(resumeWorkspace(".maestro/worktrees/task-7", "C:/dev/proj", [wt])).toEqual({
      workspaceMode: "ReuseWorkspace",
      worktree: wt,
    });
  });
});
