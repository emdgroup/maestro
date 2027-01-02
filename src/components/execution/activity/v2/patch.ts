import { unquoteGitPath } from "@/lib/diff-utils";

/** One file of a v2 diff, as the row shows it. */
export type PatchFile = {
  path: string;
  /** What happened to the file, when it was not simply edited. */
  note?: string;
  /** Its hunks, line by line. Empty when the agent sent no text for this file. */
  lines: string[];
};

type DiffChange = { operation: string; path?: string; oldPath?: string; fileType?: string | null };

type Section = { path?: string; lines: string[] };

/**
 * The files of a v2 `diff` block. `changes` says which files and what happened to them; `patch` is
 * optional, and carries the text of some or all of them in `git diff` form with absolute paths.
 */
export function patchFiles(changes: unknown, patch: unknown): PatchFile[] {
  const sections = sectionsOf(patch);
  const files = (Array.isArray(changes) ? (changes as DiffChange[]) : []).map((change) => {
    const at = sections.findIndex((s) => s.path !== undefined && s.path === change.path);
    const lines = at < 0 ? [] : sections.splice(at, 1)[0].lines;
    return { path: change.path ?? "", note: noteOf(change, lines), lines };
  });
  // Text about a file `changes` does not name is still something the agent did.
  for (const { path, lines } of sections) {
    if (lines.length > 0) files.push({ path: path ?? "", note: undefined, lines });
  }
  return files;
}

function noteOf(change: DiffChange, lines: string[]): string | undefined {
  const what = {
    add: "New file",
    delete: "Deleted",
    move: `Moved from ${change.oldPath}`,
    copy: `Copied from ${change.oldPath}`,
  }[change.operation];
  const kind = change.fileType !== "text" && change.fileType;
  const note = [what, kind].filter(Boolean).join(", ") || (lines.length ? "" : "no text to show");
  return note ? note[0].toUpperCase() + note.slice(1) : undefined;
}

function sectionsOf(patch: unknown): Section[] {
  const { format, text } = (patch ?? {}) as { format?: unknown; text?: unknown };
  if (format !== "git_patch" || typeof text !== "string") return [];
  // Inside a hunk every line starts with one of ` +-\`, so this starts a file wherever it stands.
  return text
    .split(/^(?=diff --git )/m)
    .filter((section) => section.startsWith("diff --git "))
    .map((section) => {
      const lines = section.replace(/\r?\n$/, "").split(/\r?\n/);
      const firstHunk = lines.findIndex((line) => line.startsWith("@@"));
      const header = firstHunk < 0 ? lines : lines.slice(0, firstHunk);
      return { path: pathOf(header), lines: firstHunk < 0 ? [] : lines.slice(firstHunk) };
    });
}

/** The file's path after the change, or before it for one that was deleted. */
function pathOf(header: string[]): string | undefined {
  for (const prefix of ["+++ ", "--- ", "rename to ", "copy to "]) {
    const line = header.find((l) => l.startsWith(prefix));
    // Git ends a path that has spaces in it with a tab.
    const path = line && unquoteGitPath(line.slice(prefix.length).replace(/\t$/, ""));
    if (path && path !== "/dev/null") return path;
  }
  return undefined;
}

export function countLines(files: PatchFile[]): { added: number; removed: number } {
  const lines = files.flatMap((file) => file.lines);
  return {
    added: lines.filter((line) => line.startsWith("+")).length,
    removed: lines.filter((line) => line.startsWith("-")).length,
  };
}
