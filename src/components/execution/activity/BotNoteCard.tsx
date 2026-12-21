import { Button } from "@/ui/button";
import { BotAvatar } from "@/components/common/BotAvatar";
import { MarkdownBlock } from "@/components/common/markdown/MarkdownBlock";
import type { BotNote } from "./botNotes";

const firstLine = (text: string) => text.split("\n").find((line) => line.trim()) ?? "";

const STANDS = {
  working: "Working",
  replied: null,
  failed: "Could not finish",
  canceled: "Cancelled",
} as const;

/**
 * What Send to agent says. The reply itself goes with it: the daemon puts every reply the agent
 * has not seen ahead of the user's next prompt in the session.
 */
export function forwardText(note: BotNote): string {
  const name = note.bot?.name ?? "A bot";
  return `${name} replied to "${firstLine(note.handoff.brief)}".`;
}

/**
 * A bot mentioned in this session, and its reply when it comes. The reply never prompts the
 * session's agent on its own: it reaches it with the user's next prompt, or Send to agent.
 */
export function BotNoteCard({
  note,
  projectId,
  onForward,
  forwardDisabled,
}: {
  note: BotNote;
  projectId?: number;
  onForward?: (text: string) => void;
  forwardDisabled?: boolean;
}) {
  const { handoff, bot } = note;
  const working = handoff.status === "working";
  return (
    <div className="rounded-[10px] border border-foreground/7 bg-background/40 px-3 py-2 text-xs">
      <div className="flex items-center gap-2">
        {bot && <BotAvatar bot={bot} size="xs" mood={working ? "working" : undefined} />}
        <span className="flex-1 font-medium">{bot?.name ?? "A deleted bot"}</span>
        {STANDS[handoff.status] && (
          <span className="shrink-0 text-[10px] uppercase tracking-wide text-muted-foreground">
            {STANDS[handoff.status]}
          </span>
        )}
      </div>
      {handoff.reply && (
        <div className="mt-2 text-sm">
          <MarkdownBlock text={handoff.reply} projectId={projectId} />
        </div>
      )}
      {handoff.status === "replied" && handoff.delivered_at == null && onForward && (
        <div className="mt-2 flex justify-end">
          <Button
            variant="outline"
            size="xs"
            className="text-xs"
            disabled={forwardDisabled}
            onClick={() => onForward(forwardText(note))}
          >
            Send to agent
          </Button>
        </div>
      )}
    </div>
  );
}
