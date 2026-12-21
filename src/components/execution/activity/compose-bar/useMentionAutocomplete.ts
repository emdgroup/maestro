import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import { searchSessionFiles } from "@/services/execution.service";
import type { Bot } from "@/types/bindings";
import type { MentionEntry } from "./mentionEntry";

interface Params {
  sessionId: string | null | undefined;
  /** Bots the user can mention, listed above the files. */
  bots?: Bot[];
}

/** The bots whose name or title starts with what was typed after `@`. */
export function matchBots(bots: Bot[], query: string): Bot[] {
  const typed = query.toLowerCase();
  return bots.filter(
    (bot) => bot.name.toLowerCase().startsWith(typed) || bot.title.toLowerCase().startsWith(typed),
  );
}

export function useMentionAutocomplete({ sessionId, bots = [] }: Params) {
  const [mentions, setMentions] = useState<MentionEntry[]>([]);
  const [showMentions, setShowMentions] = useState(false);
  const [mentionSuggestions, setMentionSuggestions] = useState<string[]>([]);
  const [mentionHighlight, setMentionHighlight] = useState(0);
  const [mentionQuery, setMentionQuery] = useState("");
  const [mentionTriggerOffset, setMentionTriggerOffset] = useState(0);
  const mentionSearchRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mentionButtonRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  useEffect(() => {
    if (!showMentions || !sessionId) return;
    if (mentionSearchRef.current) clearTimeout(mentionSearchRef.current);
    mentionSearchRef.current = setTimeout(async () => {
      try {
        const results = await searchSessionFiles(sessionId, mentionQuery, 20);
        setMentionSuggestions(results);
        setMentionHighlight(0);
      } catch {
        setMentionSuggestions([]);
      }
    }, 120);
    return () => {
      if (mentionSearchRef.current) clearTimeout(mentionSearchRef.current);
    };
  }, [showMentions, mentionQuery, sessionId]);

  const botSuggestions = useMemo(
    () => (showMentions ? matchBots(bots, mentionQuery) : []),
    [showMentions, bots, mentionQuery],
  );
  // Bots come first, so a highlight below their count is a bot and above it a file.
  const total = botSuggestions.length + mentionSuggestions.length;

  useEffect(() => {
    const button = mentionButtonRefs.current.get(mentionHighlight);
    if (button) button.scrollIntoView({ block: "nearest" });
  }, [mentionHighlight]);

  const closeMentions = useCallback(() => {
    setShowMentions(false);
    setMentionSuggestions([]);
    setMentionQuery("");
    setMentionHighlight(0);
  }, []);

  const onMentionSelected = useCallback(
    (newMention: MentionEntry) => {
      setMentions((prev) => [...prev, newMention]);
      closeMentions();
    },
    [closeMentions],
  );

  // Detects @ trigger in input and updates state
  const onInputChange = useCallback(
    (value: string, cursor: number) => {
      const textToCursor = value.slice(0, cursor);
      const atMatch = textToCursor.match(/(?:^|[\s\n])(@)([^\s]*)$/);
      if (atMatch && sessionId) {
        const triggerPos = textToCursor.lastIndexOf("@");
        const query = atMatch[2];
        setMentionTriggerOffset(triggerPos);
        setMentionQuery(query);
        setShowMentions(true);
      } else {
        closeMentions();
      }
    },
    [sessionId, closeMentions],
  );

  // Returns true if the event was consumed
  const handleKeyDown = useCallback(
    (
      e: React.KeyboardEvent,
      onSelectMention: (filePath: string) => void,
      onSelectBot: (bot: Bot) => void,
    ): boolean => {
      if (!showMentions || total === 0) return false;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setMentionHighlight((i) => (i + 1) % total);
        return true;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setMentionHighlight((i) => (i - 1 + total) % total);
        return true;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        const bot = botSuggestions[mentionHighlight];
        const file = mentionSuggestions[mentionHighlight - botSuggestions.length];
        if (bot) onSelectBot(bot);
        else if (file) onSelectMention(file);
        return true;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        closeMentions();
        return true;
      }
      return false;
    },
    [showMentions, total, botSuggestions, mentionSuggestions, mentionHighlight, closeMentions],
  );

  const reset = useCallback(() => {
    setMentions([]);
    closeMentions();
  }, [closeMentions]);

  return {
    mentions,
    setMentions,
    showMentions,
    botSuggestions,
    mentionSuggestions,
    mentionHighlight,
    mentionTriggerOffset,
    mentionButtonRefs,
    closeMentions,
    onMentionSelected,
    onInputChange,
    handleKeyDown,
    reset,
  };
}
