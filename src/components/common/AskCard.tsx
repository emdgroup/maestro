import { ElicitationPrompt } from "@/components/execution/activity/ElicitationPrompt";
import type { ElicitationField } from "@/components/execution/activity/elicitation-utils";
import { useAnswerAskMutation } from "@/services/bot.service";
import type { Ask } from "@/types/bindings";

/** The key "Other" takes, so a typed answer can stand in for any question's options. */
const OTHER = { key: "own_words", title: "Other", description: "Answer in your own words" };

/** What the daemon is sent for a question the user submitted past without answering. */
export const NO_ANSWER = "No answer";

/**
 * An ask as the fields of an elicitation, so it is answered with the same card a live question is.
 * An option's detail and the recommended mark ride in its title, which is all a row shows.
 */
export function askFields(ask: Ask): { message: string; fields: ElicitationField[] } {
  const single = ask.questions.length === 1;
  const fields = ask.questions.map((question, index): ElicitationField => {
    const options = (question.options ?? []).map((option) => ({
      const: option.label,
      title:
        option.label +
        (option.label === question.recommended ? " (recommended)" : "") +
        (option.detail ? ` · ${option.detail}` : ""),
    }));
    const base = {
      key: `q${index}`,
      title: single ? undefined : question.prompt,
      description: index === 0 ? (ask.context ?? undefined) : undefined,
    };
    if (options.length === 0) return { ...base, type: "string" };
    if (question.multi) return { ...base, type: "array", items: { anyOf: options } };
    return { ...base, type: "string", oneOf: options };
  });
  const message = single ? ask.questions[0].prompt : `${ask.questions.length} questions`;
  return { message, fields };
}

/** One answer per question, in order, from what the card submitted. */
export function askAnswers(ask: Ask, values: Record<string, unknown>): string[] {
  return ask.questions.map((_, index) => {
    const value = values[`q${index}`];
    const text = Array.isArray(value) ? value.join(", ") : typeof value === "string" ? value : "";
    return text.trim() || NO_ANSWER;
  });
}

/**
 * A question an agent left with `leave_question`, answered with the elicitation card. Decline
 * dismisses it, and the agent is told so. The sheet around it comes from where it is drawn.
 */
export function AskCard({ ask, projectId }: { ask: Ask; projectId: number }) {
  const answer = useAnswerAskMutation();
  const { message, fields } = askFields(ask);
  return (
    <ElicitationPrompt
      requestId={String(ask.id)}
      message={message}
      fields={fields}
      otherField={fields.some((field) => field.oneOf || field.items) ? OTHER : null}
      onSubmit={(_, values) =>
        answer.mutate({ projectId, askId: ask.id, answers: askAnswers(ask, values) })
      }
      onDecline={() => answer.mutate({ projectId, askId: ask.id, answers: null })}
    />
  );
}
