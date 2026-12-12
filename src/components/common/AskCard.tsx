import { useState } from "react";
import { MessageCircleQuestion } from "lucide-react";
import { Button } from "@/ui/button";
import { Input } from "@/ui/input";
import { cn } from "@/lib/utils";
import { relativeAge } from "@/lib/format-utils";
import { agentDisplayName } from "@/lib/session-notification";
import { useNow } from "@/hooks/useNow";
import { useAnswerAskMutation } from "@/services/bot.service";
import { useActiveSessionsQuery } from "@/services/execution.service";
import type { Ask, AskQuestion } from "@/types/bindings";

/**
 * One question's answer: the user's own words when there are any, else the options picked, else
 * nothing yet. Own words win because typing over a pick is the user correcting it.
 */
export function answerFor(picked: string[], own: string): string | null {
  const words = own.trim();
  if (words) return words;
  return picked.length > 0 ? picked.join(", ") : null;
}

/** Where the answer goes, said before it is sent, since a closed session changes what Send does. */
function destination(ask: Ask, live: boolean): string {
  if (live) return "The session that asked is still open, so the answer goes straight back to it.";
  if (ask.task_id != null)
    return "Its session has closed, so the answer goes into Outcome and a fresh session picks the task up.";
  if (ask.run_id != null)
    return "The run that asked has closed, so the answer starts a new run with the question quoted.";
  return "The session that asked has closed, so the answer is kept on record only.";
}

function Question({
  question,
  index,
  count,
  picked,
  own,
  onPick,
  onOwn,
}: {
  question: AskQuestion;
  index: number;
  count: number;
  picked: string[];
  own: string;
  onPick: (label: string) => void;
  onOwn: (text: string) => void;
}) {
  return (
    <div className={cn(index > 0 && "mt-3 border-t border-amber-500/20 pt-3")}>
      <div className="mb-2 text-[13px] font-semibold">
        {count > 1 && (
          <span className="mr-1.5 text-[11px] font-semibold text-amber-600">
            {index + 1} of {count}
          </span>
        )}
        {question.prompt}
      </div>
      {(question.options ?? []).length > 0 && (
        <div className="flex flex-col gap-1.5">
          {(question.options ?? []).map((option) => {
            const on = picked.includes(option.label);
            return (
              <button
                key={option.label}
                type="button"
                aria-pressed={on}
                onClick={() => onPick(option.label)}
                className={cn(
                  "flex items-start gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors",
                  on
                    ? "border-amber-500 bg-amber-500/12"
                    : "border-foreground/14 bg-foreground/3 hover:border-amber-500/50 hover:bg-amber-500/6",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 size-3.5 shrink-0 border-[1.5px]",
                    question.multi ? "rounded-[4px]" : "rounded-full",
                    on ? "border-amber-500 bg-amber-500" : "border-muted-foreground/60",
                  )}
                />
                <span className="min-w-0">
                  <span className="flex items-center gap-2 text-xs font-medium">
                    {option.label}
                    {option.label === question.recommended && (
                      <span className="rounded border border-amber-500/45 px-1 text-[10px] font-semibold tracking-wide text-amber-600">
                        RECOMMENDED
                      </span>
                    )}
                  </span>
                  {option.detail && (
                    <span className="mt-px block text-[11px] text-muted-foreground">
                      {option.detail}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
      <Input
        value={own}
        onChange={(event) => onOwn(event.target.value)}
        placeholder={
          (question.options ?? []).length > 0 ? "Or answer in your own words" : "Your answer"
        }
        aria-label={`Answer to: ${question.prompt}`}
        className="mt-2 h-8 text-xs"
      />
    </div>
  );
}

/**
 * A question an agent left with `leave_question`: an option or own words for each question, then
 * one Send, disabled until every question has an answer. Dismiss tells the agent it was dismissed.
 *
 * Drawn wherever the ask belongs: the bot's Home, the session that asked and the task's detail.
 * Answered, it leaves the open list and so disappears from all of them at once.
 */
export function AskCard({
  ask,
  projectId,
  who,
  className,
}: {
  ask: Ask;
  projectId: number;
  /** Who asked, when the caller knows better than the session (a bot's name). */
  who?: string;
  className?: string;
}) {
  const now = useNow(30_000);
  const answer = useAnswerAskMutation();
  const { data: sessions } = useActiveSessionsQuery(projectId);
  const session = sessions?.find((s) => s.session_id === ask.session_id);
  const [picked, setPicked] = useState<string[][]>(() => ask.questions.map(() => []));
  const [own, setOwn] = useState<string[]>(() => ask.questions.map(() => ""));

  const answers = ask.questions.map((_, index) => answerFor(picked[index], own[index]));
  const done = answers.filter((value) => value !== null).length;
  const total = ask.questions.length;
  const where =
    ask.task_id != null ? `task-${ask.task_id}` : (session?.session_name ?? session?.task_name);

  const pick = (index: number, label: string) =>
    setPicked((prev) =>
      prev.map((labels, at) => {
        if (at !== index) return labels;
        if (!ask.questions[index].multi) return labels.includes(label) ? [] : [label];
        return labels.includes(label) ? labels.filter((l) => l !== label) : [...labels, label];
      }),
    );

  const send = (value: string[] | null) =>
    answer.mutate({ projectId, askId: ask.id, answers: value });

  return (
    <div
      className={cn(
        "rounded-[11px] border border-amber-500/35 bg-amber-500/8 px-3.5 py-3 text-xs",
        className,
      )}
    >
      <div className="flex items-center gap-2 text-muted-foreground">
        <MessageCircleQuestion className="size-3.5 shrink-0 text-amber-600" />
        <span className="min-w-0 truncate">
          <b className="font-semibold text-foreground">
            {who ?? (session ? agentDisplayName(session) : "The agent")}
          </b>{" "}
          asked {relativeAge(ask.created_at, now)} ago{where && <> in {where}</>}
        </span>
      </div>
      {ask.context && (
        <p className="mb-2.5 mt-2 whitespace-pre-wrap text-[12.5px]">{ask.context}</p>
      )}
      <div className={cn(!ask.context && "mt-2.5")}>
        {ask.questions.map((question, index) => (
          <Question
            key={index}
            question={question}
            index={index}
            count={total}
            picked={picked[index]}
            own={own[index]}
            onPick={(label) => pick(index, label)}
            onOwn={(text) =>
              setOwn((prev) => prev.map((value, at) => (at === index ? text : value)))
            }
          />
        ))}
      </div>
      <div className="mt-3 flex items-center gap-2.5">
        <span className="min-w-0 flex-1 text-[11px] text-muted-foreground/80">
          {destination(ask, session !== undefined)}
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="text-xs"
          disabled={answer.isPending}
          onClick={() => send(null)}
        >
          Dismiss
        </Button>
        <Button
          size="sm"
          className="text-xs"
          disabled={done < total || answer.isPending}
          onClick={() => send(answers as string[])}
        >
          {done < total && total > 1 ? `Send · ${done} of ${total} answered` : "Send"}
        </Button>
      </div>
    </div>
  );
}
