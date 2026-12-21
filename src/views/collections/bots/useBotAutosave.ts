import { useEffect, useRef } from "react";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import type { Bot } from "@/types/bindings";

/** `draft` as the server would store it, or null when that is `bot` already or cannot be saved. */
function unsaved(draft: Bot, stored: string): Bot | null {
  // Trimmed as the server trims it, so a trailing space does not save twice.
  const next = { ...draft, title: draft.title.trim(), purpose: draft.purpose.trim() };
  return JSON.stringify(next) !== stored && next.agent_id !== "" && next.title !== "" ? next : null;
}

/**
 * Saves `draft` once it has held still for `delay` ms, and on unmount if a change is still waiting,
 * so leaving the tab mid-edit loses nothing.
 */
export function useBotAutosave(draft: Bot, bot: Bot, save: (bot: Bot) => void, delay = 600) {
  const stored = JSON.stringify(bot);
  const settled = useDebouncedValue(draft, delay);
  const pending = useRef<Bot | null>(null);
  const latestSave = useRef(save);
  useEffect(() => {
    pending.current = unsaved(draft, stored);
    latestSave.current = save;
  });
  useEffect(() => {
    const next = unsaved(settled, stored);
    if (next) latestSave.current(next);
  }, [settled, stored]);
  useEffect(
    () => () => {
      if (pending.current) latestSave.current(pending.current);
    },
    [],
  );
}
