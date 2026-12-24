import type { Bot } from "@/types/bindings";

/** Where a bot's files are. Forward slashes work on every host, Windows included. */
export function botHome(projectPath: string, bot: Bot): string {
  return `${projectPath.replace(/[\\/]+$/, "")}/.maestro/bots/${bot.slug ?? ""}`;
}

/** One line of `MEMORY.md` as `remember` writes it: `- <date> · <text> · <where>`. */
export interface MemoryLine {
  /** The line as it is in the file, to remove it by. */
  raw: string;
  date: string | null;
  text: string;
  source: string | null;
}

/**
 * The lines of a memory file. A line written by hand, not in the `remember` shape, is kept whole as
 * its text: any edit stands, so the page shows what is there rather than what should be.
 */
export function memoryLines(contents: string): MemoryLine[] {
  return contents
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((raw) => {
      const match = /^- (\d{4}-\d{2}-\d{2}) · (.*) · ([^·]+)$/.exec(raw.trim());
      return match
        ? { raw, date: match[1], text: match[2], source: match[3] }
        : { raw, date: null, text: raw.replace(/^- /, ""), source: null };
    });
}

/** `contents` without the one line `raw`, for the Memory tab's remove button. */
export function withoutLine(contents: string, raw: string): string {
  const lines = contents.split("\n");
  const index = lines.indexOf(raw);
  if (index >= 0) lines.splice(index, 1);
  return lines.join("\n");
}

/**
 * A skill's text with the `name:` of its frontmatter set to `name`, so the name agents read follows
 * the folder after a rename. Text without frontmatter, or without a `name:` in it, is returned as
 * it was.
 */
export function withSkillName(contents: string, name: string): string {
  return contents.replace(
    /^(---\r?\n)([\s\S]*?)(\r?\n---)/,
    (_all, open: string, front: string, close: string) =>
      open + front.replace(/^name:.*$/m, `name: ${name}`) + close,
  );
}
