import { useRef, useState } from "react";
import { Bot, User } from "lucide-react";
import { Button } from "@/ui/button";
import { Textarea } from "@/ui/textarea";
import { cn } from "@/lib/utils";
import type { Bot as BotRecord, TaskComment } from "@/types/bindings";
import { useTaskCommentsQuery, useAddTaskNoteMutation } from "@/services/task.service";
import { useBotsQuery, useHandOffMutation, useHandOffsQuery } from "@/services/bot.service";
import { BotAvatar } from "@/components/common/BotAvatar";
import { MarkdownBlock } from "@/components/common/markdown/MarkdownBlock";
import { useSelectedProject } from "@/store/projectStore";

/**
 * What each kind of entry is called on screen. Unknown kinds render as themselves rather than
 * being dropped: the pipeline gains kinds as roles land, and a thread written by a newer build
 * must still be readable by an older one.
 */
const KIND_LABELS: Record<string, string> = {
  proposal: "Proposal",
  plan: "Plan",
  verdict: "Review verdict",
  outcome: "Outcome",
  note: "Note",
  digest: "Review digest",
  steer: "Note for the next iteration",
};

function entryLabel(comment: TaskComment): string {
  const kind = KIND_LABELS[comment.kind] ?? comment.kind;
  return comment.phase ? `${kind} · ${comment.phase}` : kind;
}

/** The bots named with `@` in a note: each is handed the note. */
export function mentionedBots<B extends { name: string }>(body: string, bots: readonly B[]): B[] {
  return bots.filter((bot) => {
    const name = bot.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`@${name}(?![\\w-])`, "i").test(body);
  });
}

function Entry({ comment, bots }: { comment: TaskComment; bots: readonly BotRecord[] }) {
  const fromAgent = comment.author === "agent";
  // A bot's note, its reply to a hand-off or a comment from one of its sessions, shows as the bot.
  const bot = comment.author.startsWith("bot:")
    ? bots.find((b) => b.id === comment.author.slice(4))
    : undefined;
  const projectId = useSelectedProject()?.id;

  return (
    <div className="flex gap-2 text-sm">
      {bot ? (
        <BotAvatar bot={bot} size="xs" className="mt-0.5" />
      ) : (
        <div
          className={cn(
            "size-6 rounded-full shrink-0 flex items-center justify-center",
            fromAgent || comment.author.startsWith("bot:")
              ? "bg-accent/20 text-accent"
              : "bg-muted text-muted-foreground",
          )}
        >
          {fromAgent || comment.author.startsWith("bot:") ? (
            <Bot className="size-3.5" />
          ) : (
            <User className="size-3.5" />
          )}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2 text-[10px] uppercase tracking-wide text-muted-foreground">
          {bot && <span className="font-bold normal-case tracking-normal">{bot.name}</span>}
          <span className="font-bold">{entryLabel(comment)}</span>
          <span>{new Date(comment.created_at).toLocaleString()}</span>
        </div>
        {comment.body ? (
          // Agents write markdown — plans and refined descriptions arrive with headings, tables and
          // fenced code. Rendered as preformatted text they read as raw pipes and hashes, which is
          // the opposite of what the gate above them is asking the user to judge.
          <div className="break-words text-foreground/90">
            <MarkdownBlock text={comment.body} projectId={projectId} />
          </div>
        ) : (
          // An entry whose content lives outside the database. Nothing produces these yet; the
          // branch exists so that moving artifacts out later is not also a UI change.
          <p className="italic text-muted-foreground">
            Stored separately{comment.external_ref ? ` (${comment.external_ref})` : ""}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * The task's outcome thread: what each phase concluded, plus the user's own notes.
 *
 * Not a transcript. The live conversation is in the session and reachable by Join while the
 * session lives; this is what is left afterwards, which is why it is the only record a Done or
 * archived task has.
 */
export function OutcomeThread({ projectId, taskId }: { projectId: number; taskId: number }) {
  const { data: comments = [], isLoading } = useTaskCommentsQuery(projectId, taskId);
  const { data: projectBots = [] } = useBotsQuery(projectId);
  // `@` hands work to a bot only once the task has run: before that, the task is given to a bot
  // with Assign, and the thread holds nothing to ask about.
  const ran = comments.some((comment) => comment.author !== "user");
  const bots = ran ? projectBots : [];
  const { data: handOffs = [] } = useHandOffsQuery(projectId);
  const addNote = useAddTaskNoteMutation();
  const handOff = useHandOffMutation();
  const [draft, setDraft] = useState("");
  const [caret, setCaret] = useState(0);
  const [highlight, setHighlight] = useState(0);
  const [closed, setClosed] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const working = projectBots.filter((bot) =>
    handOffs.some((h) => h.bot_id === bot.id && h.task_id === taskId && h.status === "working"),
  );

  // `@` and a name being typed at the caret: the bots it could name.
  const typed = /@([^@\n]*)$/.exec(draft.slice(0, caret));
  const matches =
    typed && !closed
      ? bots.filter((bot) =>
          [bot.name, bot.title].some((s) => s.toLowerCase().startsWith(typed[1].toLowerCase())),
        )
      : [];
  const pickBot = (bot: BotRecord) => {
    if (!typed) return;
    const start = caret - typed[0].length;
    const next = `${draft.slice(0, start)}@${bot.name} ${draft.slice(caret)}`;
    setDraft(next);
    const at = start + bot.name.length + 2;
    setCaret(at);
    requestAnimationFrame(() => input.current?.setSelectionRange(at, at));
  };

  const submit = () => {
    const body = draft.trim();
    if (!body) return;
    addNote.mutate(
      { projectId, taskId, body },
      {
        onSuccess: () => {
          setDraft("");
          for (const bot of mentionedBots(body, bots)) {
            handOff.mutate({ projectId, botId: bot.id, brief: body, taskId });
          }
        },
      },
    );
  };

  return (
    // Fills its tab panel. It no longer shares a column with the description, so it needs neither
    // the height cap that used to ration the two nor a heading of its own — the tab is the heading.
    <div className="flex-1 flex flex-col min-h-0 gap-3">
      {isLoading ? (
        <p className="flex-1 text-sm text-muted-foreground">Loading…</p>
      ) : comments.length === 0 ? (
        <p className="flex-1 text-sm text-muted-foreground">
          Nothing recorded yet. An agent's closing message lands here when a phase finishes.
        </p>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto space-y-3 pr-1">
          {comments.map((comment) => (
            <Entry key={comment.id} comment={comment} bots={projectBots} />
          ))}
        </div>
      )}

      {working.map((bot) => (
        <div key={bot.id} className="flex items-center gap-2 text-xs text-muted-foreground">
          <BotAvatar bot={bot} mood="working" size="xs" />
          {bot.name} is working on it…
        </div>
      ))}

      <div className="relative flex gap-2 items-end">
        {matches.length > 0 && (
          <div
            role="listbox"
            className="absolute bottom-full left-0 z-10 mb-1 min-w-48 rounded-lg border bg-popover p-1 shadow-md"
          >
            {matches.map((bot, index) => (
              <button
                key={bot.id}
                type="button"
                role="option"
                aria-selected={index === highlight % matches.length}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pickBot(bot);
                }}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs",
                  index === highlight % matches.length && "bg-accent/15",
                )}
              >
                <BotAvatar bot={bot} size="xs" />
                <span className="font-medium">{bot.name}</span>
                <span className="truncate text-muted-foreground">{bot.purpose}</span>
              </button>
            ))}
          </div>
        )}
        <Textarea
          ref={input}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setCaret(e.target.selectionStart);
            setHighlight(0);
            setClosed(false);
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={(e) => {
            if (matches.length > 0) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setHighlight((h) => h + (e.key === "ArrowDown" ? 1 : matches.length - 1));
                return;
              }
              if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                pickBot(matches[highlight % matches.length]);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                setClosed(true);
                return;
              }
            }
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder={bots.length > 0 ? "Add a note… @ hands it to a bot" : "Add a note…"}
          rows={2}
          className="text-sm"
        />
        <Button
          size="sm"
          variant="outline"
          onClick={submit}
          disabled={addNote.isPending || draft.trim().length === 0}
        >
          Add
        </Button>
      </div>
    </div>
  );
}
