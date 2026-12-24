import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Task } from "@/types/bindings";
import type { LoopDraft } from "@/components/kanban/loop/loop-draft";
import { TaskDetailModal } from "./TaskDetailModal";

const update = vi.hoisted(() => vi.fn(() => Promise.resolve()));
const tasks = vi.hoisted(() => ({ current: [] as unknown[] }));
const noChecks = vi.hoisted(() => [] as unknown[]);

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => new Promise(() => {})) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(() => Promise.resolve(() => {})) }));
vi.mock("@/hooks/useTaskHold", () => ({ useTaskHold: () => {} }));
vi.mock("@/components/kanban/shared/useFileInput", () => ({
  useDraggableFileInput: () => ({ pickFiles: vi.fn(), isDragging: false }),
}));
vi.mock("@/contexts/BoardActionsContext", () => ({
  useBoardActionsContext: () => ({ execute: vi.fn(), canPrepare: false, executingTaskId: null }),
  useTaskSession: () => null,
}));
vi.mock("@/services/task.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/task.service")>()),
  useTasksQuery: () => ({ data: tasks.current }),
  useUpdateTask: () => ({ mutate: vi.fn(), mutateAsync: update, isPending: false }),
}));
vi.mock("@/services/loop.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/loop.service")>()),
  useLoopChecksQuery: () => ({ data: noChecks }),
  useSetLoopChecksMutation: () => ({ mutateAsync: () => Promise.resolve() }),
}));
vi.mock("@/components/kanban/loop/LoopActions", () => ({ LoopActions: () => null }));
// Down to what the test drives: an edit, a save, and the draft on screen.
vi.mock("@/components/kanban/loop/LoopTab", () => ({
  LoopTab: (props: {
    draft: LoopDraft;
    onDraftChange: (draft: LoopDraft) => void;
    onSave: () => Promise<void>;
  }) => (
    <>
      <output>{JSON.stringify(props.draft)}</output>
      <button
        type="button"
        onClick={() => props.onDraftChange({ ...props.draft, maxIterations: "42" } as LoopDraft)}
      >
        edit loop
      </button>
      <button type="button" onClick={() => void props.onSave()}>
        save loop
      </button>
    </>
  ),
}));

function loop(id: number): Task {
  return {
    id,
    project_id: 1,
    title: `Loop ${id}`,
    description: "",
    status: "Queue",
    priority: "None",
    run_mode: "Loop",
    labels: [],
    base_branch: "main",
    workspace_mode: "NewWorktree",
    workspace_branch_mode: "Create",
    loop_config: { max_iterations: id },
  } as unknown as Task;
}

describe("TaskDetailModal", () => {
  // The "Open" of a task-created toast goes from one task to the next without closing the modal.
  it("does not carry one loop's unsaved edits into the next one", async () => {
    tasks.current = [loop(5), loop(6)];
    const client = new QueryClient();
    const modal = (taskId: number) => (
      <QueryClientProvider client={client}>
        <TaskDetailModal taskId={taskId} />
      </QueryClientProvider>
    );
    const { rerender } = render(modal(5));
    fireEvent.click(await screen.findByRole("button", { name: "edit loop" }));
    expect(screen.getByRole("status")).toHaveTextContent('"42"');

    rerender(modal(6));
    await waitFor(() => expect(screen.getByRole("status")).not.toHaveTextContent('"42"'));
    fireEvent.click(screen.getByRole("button", { name: "save loop" }));
    expect(update).not.toHaveBeenCalled();
  });
});
