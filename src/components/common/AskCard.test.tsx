import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { Ask } from "@/types/bindings";

const mutate = vi.fn();
vi.mock("@/services/bot.service", () => ({
  useAnswerAskMutation: () => ({ mutate, isPending: false }),
}));

import { AskCard, NO_ANSWER, askAnswers, askFields } from "./AskCard";
import { newAsks } from "@/hooks/useAskNotifications";

const ask: Ask = {
  id: 7,
  project_path: "/p",
  session_id: "s1",
  context: "export.test.ts fails in the same case.",
  questions: [
    {
      prompt: "Which zone should the fix assume?",
      options: [{ label: "UTC", detail: "What the server stores." }, { label: "Local" }],
      recommended: "UTC",
      multi: false,
    },
  ],
  created_at: new Date().toISOString(),
};

describe("askFields", () => {
  it("makes each question a field, marks the recommended option, and keeps free answers free", () => {
    const { message, fields } = askFields(ask);
    expect(message).toBe("Which zone should the fix assume?");
    expect(fields[0].oneOf).toEqual([
      { const: "UTC", title: "UTC (recommended) · What the server stores." },
      { const: "Local", title: "Local" },
    ]);
    expect(fields[0].description).toBe(ask.context);

    const two = askFields({
      ...ask,
      questions: [...ask.questions, { prompt: "Why?", options: [], multi: false }],
    });
    expect(two.message).toBe("2 questions");
    expect(two.fields[1]).toMatchObject({ key: "q1", type: "string", title: "Why?" });
    expect(two.fields[1].oneOf).toBeUndefined();
  });
});

describe("askAnswers", () => {
  it("gives one answer per question, joining picks and filling a skipped one", () => {
    const three = { ...ask, questions: [ask.questions[0], ask.questions[0], ask.questions[0]] };
    expect(askAnswers(three, { q0: "UTC", q1: ["a", "b"] })).toEqual(["UTC", "a, b", NO_ANSWER]);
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

  it("answers with the option picked, through the elicitation card", () => {
    render(<AskCard ask={ask} projectId={1} />);
    fireEvent.click(screen.getByText("UTC (recommended) · What the server stores."));
    fireEvent.click(screen.getByText("Submit"));
    expect(mutate).toHaveBeenCalledWith({ projectId: 1, askId: 7, answers: ["UTC"] });
  });

  it("answers in the user's own words through Other", () => {
    render(<AskCard ask={ask} projectId={1} />);
    fireEvent.click(screen.getByText("Other"));
    fireEvent.change(screen.getByPlaceholderText("Answer in your own words"), {
      target: { value: "Whatever the user set" },
    });
    fireEvent.click(screen.getByText("Submit"));
    expect(mutate).toHaveBeenCalledWith({
      projectId: 1,
      askId: 7,
      answers: ["Whatever the user set"],
    });
  });

  it("dismisses on Decline", () => {
    render(<AskCard ask={ask} projectId={1} />);
    fireEvent.click(screen.getByText("Decline"));
    expect(mutate).toHaveBeenCalledWith({ projectId: 1, askId: 7, answers: null });
  });
});
