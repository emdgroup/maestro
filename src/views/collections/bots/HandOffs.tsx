import { Button } from "@/ui/button";
import { useBotsQuery, useCancelHandOffMutation, useHandOffsQuery } from "@/services/bot.service";
import { useNavigate } from "@/store/navigationStore";
import { relativeAge } from "@/lib/format-utils";
import type { Bot, Handoff } from "@/types/bindings";

const BOX = "rounded-[10px] border border-foreground/7 bg-background/40";
const SECTION = "text-[11px] font-medium uppercase tracking-wide text-muted-foreground";

const firstLine = (text: string) => text.split("\n").find((line) => line.trim()) ?? "";

/** Where a hand-off stands, said from the side of the bot whose Home it is on. */
function stands(handoff: Handoff, sent: boolean): string {
  switch (handoff.status) {
    case "working":
      return sent ? "Waiting" : "Working";
    case "replied":
      return "Replied";
    case "failed":
      return "Failed";
    case "canceled":
      return "Cancelled";
  }
}

/**
 * A bot's hand-offs on its Home: work given to it, by the user or another bot, and work it handed
 * to other bots, each with where it stands and the first line of the reply. One still working can
 * be cancelled, which stops its run.
 */
export function HandOffsSection({
  bot,
  projectId,
  now,
}: {
  bot: Bot;
  projectId: number;
  now: number;
}) {
  const { data: handoffs = [] } = useHandOffsQuery(projectId);
  const { data: bots = [] } = useBotsQuery(projectId);
  const cancel = useCancelHandOffMutation();
  const navigate = useNavigate();
  const own = handoffs.filter((h) => h.bot_id === bot.id || h.from_bot_id === bot.id).slice(0, 8);
  if (own.length === 0) return null;
  const name = (id: string) => bots.find((b) => b.id === id)?.name ?? "a deleted bot";
  const working = own.filter((h) => h.status === "working").length;
  return (
    <div className="mb-5 space-y-2">
      <div className={SECTION}>
        Hand-offs <span className="font-normal">{working} working</span>
      </div>
      <div className={`${BOX} divide-y divide-foreground/7`}>
        {own.map((handoff) => {
          const sent = handoff.from_bot_id === bot.id;
          const who = sent
            ? `Handed to ${name(handoff.bot_id)}`
            : handoff.from_bot_id
              ? `From ${name(handoff.from_bot_id)}`
              : "From you";
          const taskId = handoff.task_id;
          return (
            <div key={handoff.id} className="px-3 py-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="shrink-0 font-medium">{who}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">
                  {firstLine(handoff.brief)}
                </span>
                <span className="shrink-0 text-[11px] text-muted-foreground">
                  {relativeAge(handoff.created_at, now)} ago
                </span>
                <span className="shrink-0 text-[10px] uppercase tracking-wide text-muted-foreground">
                  {stands(handoff, sent)}
                </span>
                {taskId != null && (
                  <Button
                    variant="outline"
                    size="xs"
                    className="text-xs"
                    onClick={() => navigate({ taskId })}
                  >
                    task-{taskId}
                  </Button>
                )}
                {handoff.status === "working" && (
                  <Button
                    variant="ghost"
                    size="xs"
                    className="text-xs"
                    disabled={cancel.isPending}
                    onClick={() => cancel.mutate({ projectId, handoffId: handoff.id })}
                  >
                    Cancel
                  </Button>
                )}
              </div>
              {handoff.reply && (
                <p className="mt-1 truncate text-[11px] text-muted-foreground">
                  {firstLine(handoff.reply)}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
