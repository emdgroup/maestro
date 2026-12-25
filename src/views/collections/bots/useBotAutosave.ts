import { useEffect, useRef, useState } from "react";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import type { Bot } from "@/types/bindings";

/**
 * What a bot says, to compare two of them. The server leaves out what is null, and a field filled in
 * here lands last, so neither a null nor the order of the fields is a difference.
 */
function contents(bot: Bot): string {
  return JSON.stringify(
    Object.entries(bot)
      .filter(([, value]) => value != null)
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );
}

/** `draft` as the server would store it, or null when that is `bot` already or cannot be saved. */
function unsaved(draft: Bot, stored: string): Bot | null {
  // Trimmed as the server trims it, so a trailing space does not save twice.
  const next = { ...draft, title: draft.title.trim(), purpose: draft.purpose.trim() };
  return contents(next) !== stored && next.agent_id !== "" && next.title !== "" ? next : null;
}

/**
 * Saves `draft` once it has held still for `delay` ms, and on unmount if a change is still waiting,
 * so leaving the tab mid-edit loses nothing.
 */
export function useBotAutosave(draft: Bot, bot: Bot, save: (bot: Bot) => void, delay = 600) {
  const stored = contents(bot);
  const settled = useDebouncedValue(draft, delay);
  const pending = useRef<Bot | null>(null);
  const latestSave = useRef(save);
  useEffect(() => {
    pending.current = unsaved(draft, stored);
    latestSave.current = save;
  });
  useEffect(() => {
    const next = unsaved(settled, stored);
    // `settled` trails the draft: a change that was dropped or replaced since is not to be saved.
    if (next && pending.current) latestSave.current(next);
  }, [settled, stored]);
  useEffect(
    () => () => {
      if (pending.current) latestSave.current(pending.current);
    },
    [],
  );
}

/**
 * A draft of `bot` that autosaves, and follows a change made elsewhere, such as an agent's
 * `update_bot`, while nothing here waits to be saved. Without that the open form would hold the old
 * bot and save it back over the change.
 */
export function useBotDraft(bot: Bot, save: (bot: Bot) => void) {
  const [draft, setDraft] = useState(bot);
  const stored = contents(bot);
  const [seen, setSeen] = useState(stored);
  if (seen !== stored) {
    setSeen(stored);
    if (!unsaved(draft, seen)) setDraft(bot);
  }
  useBotAutosave(draft, bot, save);
  return [draft, setDraft] as const;
}
