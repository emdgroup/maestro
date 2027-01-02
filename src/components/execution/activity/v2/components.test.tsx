import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/providers/ThemeProvider", () => ({ useTheme: () => ({ theme: "dark" }) }));
vi.mock("katex/dist/katex.min.css", () => ({}));

import { PermissionPrompt } from "../PermissionPrompt";
import { extractTitle } from "../permission-prompt-utils";
import { isRenderableContent, ToolCallContentBlock } from "../ToolCallContentBlock";

describe("v2 tool call content", () => {
  it("draws each file of a diff with what happened to it", () => {
    const files = [
      { path: "/p/a.sql", lines: ["@@ -1 +1 @@", "--- old", "+new"] },
      { path: "/p/b.png", note: "New file, binary", lines: [] },
    ];
    const { container } = render(<ToolCallContentBlock content={{ type: "patch", files }} />);
    expect(screen.getByText("--- old").className).toContain("bg-diff-del-bg");
    expect(screen.getByText("+new").className).toContain("bg-diff-add-bg");
    expect(screen.getByText("New file, binary")).toBeTruthy();
    expect(container.textContent).toContain("/p/b.png");
  });

  it("shows a command's output in place, and how it failed", () => {
    const content = { type: "terminal" as const, terminalId: "x", output: "a\r\nb" };
    const { container } = render(
      <ToolCallContentBlock content={{ ...content, exit: { exitCode: 2 } }} />,
    );
    expect(container.querySelector("pre")?.textContent).toBe("a\nb");
    expect(container.textContent).toContain("Exit code 2");
    expect(container.textContent).not.toContain("see terminal tab");
  });

  it("offers nothing to open for a command that printed nothing", () => {
    const silent = { type: "terminal" as const, terminalId: "x", output: "" };
    expect(isRenderableContent({ ...silent, exit: { exitCode: 0 } })).toBe(false);
    expect(isRenderableContent({ ...silent, exit: { signal: "SIGKILL" } })).toBe(true);
    expect(isRenderableContent({ type: "terminal", terminalId: "x" })).toBe(true);
  });
});

describe("v2 permission prompt", () => {
  const options = [
    { optionId: "yes", name: "Allow", kind: "allow_once" },
    { optionId: "no", name: "Reject", kind: "reject_once" },
  ];
  const ask = (payload: Record<string, unknown>) => {
    const onRespond = vi.fn();
    const all = { protocolVersion: 2, options, ...payload };
    const { container } = render(
      <PermissionPrompt requestId="r" payload={all} onRespond={onRespond} />,
    );
    return { container, onRespond, all };
  };

  it("shows the agent's question, its reason, and the command as it will run", () => {
    const { container, onRespond, all } = ask({
      title: "Run a cleanup?",
      description: "It needs **space**.",
      toolCall: {
        toolCallId: "t",
        kind: "execute",
        title: "rm …",
        rawInput: { command: "rm -rf build", description: "Clean" },
      },
    });
    expect(extractTitle(all)).toBe("Run a cleanup?");
    expect(container.textContent).toContain("Run a cleanup?");
    expect(container.querySelector("strong")?.textContent).toBe("space");
    expect(container.textContent).toContain("rm -rf build");
    screen.getByText("Allow").click();
    expect(onRespond).toHaveBeenCalledWith("r", "yes");
  });

  it("heads a question that is only the command with what the agent says it does", () => {
    const command = "git --version && node build.js";
    const { container, all } = ask({
      title: command,
      toolCall: {
        toolCallId: "t",
        kind: "execute",
        title: command,
        rawInput: { command, description: "Build it" },
        content: [{ type: "terminal", terminalId: "x" }],
      },
    });
    expect(extractTitle(all)).toBe("Build it");
    expect(container.textContent!.split(command)).toHaveLength(2);
  });

  it("shows the file and the change an edit asks for", () => {
    const { container } = ask({
      title: "Allow this edit?",
      toolCall: {
        toolCallId: "t",
        kind: "edit",
        title: "Edit a.ts",
        rawInput: { file_path: "/p/a.ts" },
        content: [
          {
            type: "diff",
            changes: [{ operation: "modify", path: "/p/a.ts" }],
            patch: {
              format: "git_patch",
              text: "diff --git /p/a.ts /p/a.ts\n--- /p/a.ts\n+++ /p/a.ts\n@@ -1 +1 @@\n-x\n+y\n",
            },
          },
        ],
      },
    });
    expect(container.textContent!.split("/p/a.ts")).toHaveLength(2);
    expect(container.textContent).toContain("+y");
  });

  it("asks a question that is about no tool call", () => {
    const { container } = ask({ title: "Continue without the network?" });
    expect(container.textContent).toContain("Continue without the network?");
    expect(screen.getByText("Reject")).toBeTruthy();
  });
});
