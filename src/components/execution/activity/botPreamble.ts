/** Ends the bot preamble the daemon puts ahead of a first prompt. See `bot_memory.rs`. */
export const PREAMBLE_END = "<!-- maestro:bot-preamble-end -->";

export interface BotPreamble {
  /** The bot's name, from the preamble's first line. */
  name: string;
  /** How many lines of `MEMORY.md` it carried. */
  memoryLines: number;
  /** The preamble itself, without its end marker. */
  text: string;
  /** What the user wrote, after the preamble. */
  rest: string;
}

/**
 * The bot preamble at the start of `text`, split from what follows it. Only an agent with no system
 * prompt gets it in the transcript; everywhere else this finds nothing.
 */
export function splitBotPreamble(text: string): BotPreamble | null {
  const end = text.indexOf(PREAMBLE_END);
  if (end < 0) return null;
  const preamble = text.slice(0, end).trim();
  const name = /^You are (.+?), a bot in Maestro/.exec(preamble)?.[1];
  if (!name) return null;
  const memory = /## MEMORY\.md\n([\s\S]*?)\n## Rules/.exec(preamble)?.[1] ?? "";
  return {
    name,
    memoryLines: memory.split("\n").filter((line) => line.startsWith("- ")).length,
    text: preamble,
    rest: text.slice(end + PREAMBLE_END.length).trim(),
  };
}
