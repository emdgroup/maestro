import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { useNavigate } from "@/store/navigationStore";
import { formatTimeOfDay, plural } from "@/lib/format-utils";
import type { Bot, Suggestion } from "@/types/bindings";

/**
 * A suggestion by bot and title. A look-around repeats the open ones still true as new rows, so
 * what is new to the user is a title the bot had not suggested, not a row id.
 */
const keyOf = (s: Suggestion) => `${s.bot_id}\n${s.title.toLowerCase()}`;

/** The suggestions in `next` that `seen` has not had, grouped by bot. */
export function newSuggestionsByBot(
  seen: ReadonlySet<string>,
  next: Suggestion[],
): Map<string, Suggestion[]> {
  const byBot = new Map<string, Suggestion[]>();
  for (const s of next) {
    if (seen.has(keyOf(s))) continue;
    byBot.set(s.bot_id, [...(byBot.get(s.bot_id) ?? []), s]);
  }
  return byBot;
}

/**
 * Raises "Scout has 3 new suggestions" with Open, to the bot's Home, when a look-around ends with
 * suggestions the user has not seen. In-app only, with no OS notification or window flash:
 * suggestions can wait.
 *
 * Only the open project's suggestions are watched. The first load and a project switch seed what is
 * already open without signalling it.
 */
export function useSuggestionNotifications(
  projectId: number | undefined,
  suggestions: Suggestion[] | undefined,
  bots: Bot[] | undefined,
) {
  const navigate = useNavigate();
  const seen = useRef<{ projectId: number | undefined; keys: Set<string> } | null>(null);
  const botsRef = useRef(bots);
  useEffect(() => {
    botsRef.current = bots;
  });

  useEffect(() => {
    if (!suggestions) return;
    const known = seen.current;
    if (!known || known.projectId !== projectId) {
      seen.current = { projectId, keys: new Set(suggestions.map(keyOf)) };
      return;
    }
    const fresh = newSuggestionsByBot(known.keys, suggestions);
    for (const s of suggestions) known.keys.add(keyOf(s));
    for (const [botId, list] of fresh) {
      const name = botsRef.current?.find((bot) => bot.id === botId)?.name ?? "A bot";
      toast.info(`${name} has ${plural(list.length, "new suggestion")}`, {
        description: `From the look-around at ${formatTimeOfDay(list[0].created_at)}`,
        action: { label: "Open", onClick: () => navigate({ botId }) },
      });
    }
  }, [projectId, suggestions, navigate]);
}
