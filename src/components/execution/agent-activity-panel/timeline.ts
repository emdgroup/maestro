import type { ReactNode } from "react";
import type { UserMessageItem } from "../activity/types";

/** Something shown in a conversation that is not part of it: a bot's run, in its Home chat. */
export interface TimelineEntry {
  key: string;
  /** Epoch milliseconds. */
  at: number;
  /** Shown whatever its time, even from before the conversation began: a run still going. */
  pinned?: boolean;
  node: ReactNode;
}

/**
 * When each user message was sent. A transcript replayed by `session/load` carries no times, so
 * its messages are dated by the turns the daemon recorded, one per prompt and oldest first, matched
 * from the newest back. The message of a turn still running has no recorded turn yet and keeps its
 * own time, as does any message older than the recorded turns.
 */
export function messageTimes(
  messages: readonly Pick<UserMessageItem, "id" | "sentAt">[],
  turnStarts: readonly number[],
  turnActive: boolean,
): { id: string; at: number }[] {
  const done = messages.length - (turnActive && messages.length > 0 ? 1 : 0);
  const offset = turnStarts.length - done;
  return messages.map((message, i) => ({
    id: message.id,
    at: (i < done ? turnStarts[offset + i] : undefined) ?? message.sentAt,
  }));
}

/**
 * Where each entry goes: before the first message sent after it, or after the last one. Entries
 * from before `since`, the conversation's start, are left out unless pinned.
 */
export function placeTimeline(
  messages: readonly { id: string; at: number }[],
  entries: readonly TimelineEntry[],
  since: number,
): { before: Map<string, TimelineEntry[]>; tail: TimelineEntry[] } {
  const before = new Map<string, TimelineEntry[]>();
  const tail: TimelineEntry[] = [];
  const shown = entries.filter((e) => e.pinned || e.at >= since).sort((a, b) => a.at - b.at);
  for (const entry of shown) {
    const next = messages.find((m) => m.at > entry.at);
    if (!next) tail.push(entry);
    else before.set(next.id, [...(before.get(next.id) ?? []), entry]);
  }
  return { before, tail };
}
