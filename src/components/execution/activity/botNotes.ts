import type { Bot, Handoff } from "@/types/bindings";
import type { ActivityItem } from "./types";

/** A bot mentioned in this session, with how its hand-off stands. */
export interface BotNote {
  handoff: Handoff;
  bot?: Bot;
}

const TURNS = 6;
const TURN_CAP = 600;

/**
 * The session's last turns as text, for a bot mentioned in it: it cannot read another agent's
 * transcript, so the brief carries what the user and the agent last said.
 */
export function recentTurns(items: ActivityItem[]): string {
  return items
    .flatMap((entry) => {
      if (entry.type === "userMessage") return [`User: ${entry.item.content}`];
      if (entry.type === "message") return [`Agent: ${entry.item.text}`];
      return [];
    })
    .slice(-TURNS)
    .map((turn) => (turn.length > TURN_CAP ? `${turn.slice(0, TURN_CAP)}…` : turn))
    .join("\n");
}

/**
 * Where each note goes among the user's messages: index `i` holds the notes made before the
 * `i`th message was sent, and the last entry those made after every one. A note stands where it
 * was made, so a mention sits after the turn it was made in.
 *
 * ponytail: a replayed transcript stamps its messages with the time of the replay, so after a
 * reload older notes gather above the first message. Stamping replayed messages would fix it.
 */
export function placeNotes(notes: BotNote[], sentAt: number[]): BotNote[][] {
  const slots: BotNote[][] = Array.from({ length: sentAt.length + 1 }, () => []);
  for (const note of notes) {
    const made = Date.parse(note.handoff.created_at);
    const before = sentAt.findIndex((at) => made < at);
    slots[before === -1 ? sentAt.length : before].push(note);
  }
  return slots;
}
