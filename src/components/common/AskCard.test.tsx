import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { Ask } from "@/types/bindings";

const mutate = vi.fn();
vi.mock("@/services/bot.service", () => ({
  useAnswerAskMutation: () => ({ mutate, isPending: false }),
}));
vi.mock("@/services/execution.service", () => ({
  useActiveSessionsQuery: () => ({ data: [] }),
}));

import { AskCard, answerFor } from "./AskCard";
import { newAsks } from "@/hooks/useAskNotifications";

const ask: Ask = {
  id: 7,
  project_path: "/p",
  session_id: "s1",
  task_id: 15,
  questions: [
    {
      prompt: "Quarantine export.test.ts too?",
      options: [{ label: "Yes, in this task" }, { label: "No, only notes-sync" }],
      recommended: "Yes, in this task",
      multi: false,
    },
    { prompt: "Which zone?", options: [], multi: false },
  ],
  created_at: new Date().toISOString(),
};

describe("answerFor", () => {
  it("prefers own words, then the picks, else nothing", () => {
    expect(answerFor(["UTC"], "  local  ")).toBe("local");
    expect(answerFor(["a", "b"], " ")).toBe("a, b");
    expect(answerFor([], "")).toBeNull();
  });
});

describe("newAsks", () => {
  it("returns the asks not seen, oldest first", () => {
    const later = { ...ask, id: 9 };
    expect(newAsks(new Set([7]), [later, ask, { ...ask, id: 8 }]).map((a) => a.id)).toEqual([8, 9]);
  });
});

describe("AskCard", () => {
  beforeEach(() => mutate.mockClear());

  it("sends one answer per question, only once every question has one", () => {
    render(<AskCard ask={ask} projectId={1} />);
    const send = screen.getByRole("button", { name: /Send/ });
    expect(send).toHaveProperty("disabled", true);
    expect(send.textContent).toBe("Send · 0 of 2 answered");
    expect(screen.getByText("RECOMMENDED")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Yes, in this task/ }));
    expect(send.textContent).toBe("Send · 1 of 2 answered");
    fireEvent.change(screen.getByLabelText("Answer to: Which zone?"), {
      target: { value: "UTC" },
    });
    expect(send).toHaveProperty("disabled", false);

    fireEvent.click(send);
    expect(mutate).toHaveBeenCalledWith({
      projectId: 1,
      askId: 7,
      answers: ["Yes, in this task", "UTC"],
    });
  });

  it("dismisses with no answers, and says a closed task session hands over to Outcome", () => {
    render(<AskCard ask={ask} projectId={1} />);
    expect(screen.getByText(/goes into Outcome/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(mutate).toHaveBeenCalledWith({ projectId: 1, askId: 7, answers: null });
  });
});
