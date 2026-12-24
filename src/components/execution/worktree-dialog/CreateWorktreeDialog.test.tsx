import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CreateWorktreeDialog } from "./CreateWorktreeDialog";

const create = vi.hoisted(() => vi.fn());
/** The project's default branch, empty until its settings and branches have loaded. */
const defaultBranch = vi.hoisted(() => ({ current: "" }));

vi.mock("@/hooks/useDefaultBaseBranch", () => ({
  useDefaultBaseBranch: () => defaultBranch.current,
}));
vi.mock("@/services/project.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/project.service")>()),
  useProjectBranchesQuery: () => ({ data: undefined }),
}));
vi.mock("@/services/worktree.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/worktree.service")>()),
  useWorktreesQuery: () => ({ data: [] }),
  useCreateWorktreeMutation: () => ({ mutate: create, isPending: false }),
}));
vi.mock("@/components/common/workspace-mode/NewWorktreeFields", () => ({
  NewWorktreeFields: (props: { branch: string; onBranchChange: (branch: string) => void }) => (
    <button type="button" onClick={() => props.onBranchChange("release")}>
      base: {props.branch}
    </button>
  ),
}));

const client = new QueryClient();
const dialog = (open = true) => (
  <QueryClientProvider client={client}>
    <CreateWorktreeDialog open={open} onOpenChange={vi.fn()} projectId={1} repoPath="C:/repo" />
  </QueryClientProvider>
);
const createButton = () => screen.getByRole("button", { name: /^create/i });

describe("CreateWorktreeDialog base branch", () => {
  beforeEach(() => {
    create.mockClear();
    defaultBranch.current = "";
  });

  // Opened before a slow connection has listed its branches, it used to settle on "main" for good.
  it("starts from the project's default once that is known", () => {
    const { rerender } = render(dialog());
    expect(createButton()).toBeDisabled();

    defaultBranch.current = "develop";
    rerender(dialog());
    fireEvent.click(createButton());
    expect(create.mock.calls[0]?.[0]).toMatchObject({ baseBranch: "develop" });
  });

  it("keeps the branch the user picked, until the dialog is opened again", () => {
    defaultBranch.current = "develop";
    const { rerender } = render(dialog());
    fireEvent.click(screen.getByRole("button", { name: /base:/ }));
    defaultBranch.current = "main";
    rerender(dialog());
    expect(screen.getByText("base: release")).toBeInTheDocument();

    rerender(dialog(false));
    rerender(dialog());
    expect(screen.getByText("base: main")).toBeInTheDocument();
  });
});
