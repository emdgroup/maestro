import { useContext, useState } from "react";
import { Reveal } from "@/components/common/Reveal";
import {
  ArrowRightLeft,
  Bot,
  Box,
  Brain,
  ChevronRight,
  FileText,
  FilePlus,
  GitBranch,
  Layers,
  Globe,
  Pencil,
  Search,
  Settings2,
  ShieldAlert,
  Terminal,
  Trash2,
} from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { McpIcon } from "@/components/common/icons/McpIcon";
import { cn } from "@/lib/utils";
import { formatTokens, plural } from "@/lib/format-utils";
import { basename } from "@/lib/path-utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/ui/tooltip";
import { CommandLabel } from "./CommandLabel";
import { MarkdownBlock, OpenFileContext } from "@/components/common/markdown/MarkdownBlock";
import {
  ContentErrorBoundary,
  isRenderableContent,
  ToolCallContentBlock,
} from "./ToolCallContentBlock";
import { isGitCommand, isMcpToolName, isTerminalKind, rowLabel } from "./tool-call-labels";
import type { ToolCallItem } from "./types";
import { SubagentNamesContext, revealSubagent } from "./subagent-controls";

export const KIND_ICON: Record<string, React.ElementType> = {
  // ACP SDK ToolKind values
  read: FileText,
  edit: Pencil,
  delete: Trash2,
  move: ArrowRightLeft,
  search: Search,
  execute: Terminal,
  think: Brain,
  fetch: Globe,
  switch_mode: Settings2,
  // Maestro's own: a context compaction, drawn as a row (see `upsertCompaction`)
  compact: Layers,
  // legacy/custom kinds
  read_file: FileText,
  write_file: Pencil,
  edit_file: Pencil,
  create_file: Pencil,
  run_terminal: Terminal,
  bash: Terminal,
  shell: Terminal,
};

/**
 * Keyed by the agent's own tool name, which `kind` cannot express: a new file and
 * an in-place edit both arrive as `edit`, and every MCP tool as a bare kind with
 * no icon of its own.
 */
const TOOL_ICON: Record<string, React.ElementType> = {
  Read: FileText,
  Write: FilePlus,
  Edit: Pencil,
  NotebookEdit: Pencil,
  Bash: Terminal,
  Grep: Search,
  Glob: Search,
  Task: Bot,
  Agent: Bot,
  WebFetch: Globe,
  WebSearch: Globe,
};

export function rowIcon(tc: ToolCallItem): React.ElementType {
  const meta = tc.meta;
  if (meta?.blocked) return ShieldAlert;
  if (meta?.git) return GitBranch;
  // Before the tool lookup: `Bash` and every terminal kind map to a terminal,
  // which is true of the process and useless as a description of the row.
  if (isTerminalKind(tc.kind) && isGitCommand(tc.title)) return GitBranch;
  const byTool = meta?.toolName ? TOOL_ICON[meta.toolName] : undefined;
  if (byTool) return byTool;
  // The title as well as the tool name: an agent that sends no `_meta` still
  // names the tool, and that is the only place the `mcp__` prefix shows up.
  if (isMcpToolName(meta?.toolName) || isMcpToolName(tc.title)) return McpIcon;
  return KIND_ICON[tc.kind] ?? Box;
}

/**
 * Whether an open row should swap its label for the syntax-coloured command.
 * Only when no description took that slot — with one, the command lives in the
 * card below instead, and the row never shows the same string twice.
 */
export function labelBecomesCommand(tc: ToolCallItem): boolean {
  return isTerminalKind(tc.kind) && Boolean(tc.title) && !tc.meta?.description;
}

/** A call refused by policy never ran — that is not the same as one that crashed. */
export function isBlocked(tc: ToolCallItem): boolean {
  return tc.status === "error" && tc.meta?.blocked === true;
}

export function isReadKind(kind: string): boolean {
  return kind === "read" || kind === "read_file";
}

/**
 * A row is worth opening when it has content to show, or failed and owes an
 * explanation. Reads used to be excluded outright; they carry the excerpt the
 * agent actually saw, and the row never opens on its own, so the dump is opt-in.
 */
export function hasRowContent(tc: ToolCallItem): boolean {
  if (tc.status === "error") return true;
  return showsCommandHeader(tc) || tc.content.some(isRenderableContent) || tc.meta?.output != null;
}

/** The label is the description, so the command itself is only shown in the open card. */
function showsCommandHeader(tc: ToolCallItem): boolean {
  return isTerminalKind(tc.kind) && Boolean(tc.meta?.description) && Boolean(tc.title);
}

export function isRunning(tc: ToolCallItem): boolean {
  return tc.status === "pending" || tc.status === "in_progress";
}

/**
 * Renders the first word in bold. Titles are agent-supplied free text and
 * conventionally lead with the action ("Read foo.ts", "Grep KIND_ICON"), so the
 * split is on the title itself rather than a verb derived from `kind`.
 */
export function ToolCallTitle({ title, className }: { title: string; className?: string }) {
  const space = title.indexOf(" ");
  if (space < 1) return <span className={className}>{title}</span>;
  return (
    <span className={className}>
      <span className="font-semibold">{title.slice(0, space)}</span>
      {title.slice(space)}
    </span>
  );
}

/**
 * Splits a title around the path it names — "Read src/a/b.ts (60 - 89)" becomes
 * `Read `, `src/a/b.ts`, ` (60 - 89)`. Titles are agent-supplied free text, so
 * the file token is located by its basename rather than assumed to sit anywhere
 * in particular; a title that never names the file yields null and is left alone.
 */
export function splitTitleAroundPath(
  title: string,
  path: string,
): { before: string; file: string; after: string } | null {
  const base = basename(path);
  const at = title.lastIndexOf(base);
  if (at < 0) return null;
  let start = at;
  while (start > 0 && !/\s/.test(title[start - 1])) start--;
  let end = at + base.length;
  while (end < title.length && !/\s/.test(title[end])) end++;
  return { before: title.slice(0, start), file: title.slice(start, end), after: title.slice(end) };
}

/**
 * A file row's label: the bare file name until the row is open, the path it came
 * from once it is. The name is its own control — clicking it opens the file in
 * the side panel rather than expanding the row.
 *
 * Whatever the title said after the file name — a line range — is left out and
 * shown by `RowMeta` instead, so every row's trailing detail is on one edge.
 */
export function FileLabel({
  tc,
  expanded,
  className,
  onOpenFile,
}: {
  tc: ToolCallItem;
  expanded: boolean;
  className?: string;
  onOpenFile: (uri: string) => void;
}) {
  const path = tc.meta!.filePath!;
  const split = splitTitleAroundPath(tc.title, path);
  const before = split ? split.before : `${tc.title.split(" ")[0]} `;
  // The title's own token is usually project-relative; `meta.filePath` is absolute.
  const shown = expanded ? (split?.file ?? path) : basename(path);

  return (
    <span className={cn("flex min-w-0 items-center", className)}>
      {before && <span className="shrink-0 font-semibold">{before.trimEnd()}&nbsp;</span>}
      <Tooltip trackCursorAxis="x">
        <TooltipTrigger
          render={
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenFile(path);
              }}
              className="truncate rounded-sm underline decoration-dotted underline-offset-2 hover:text-foreground hover:decoration-solid"
            />
          }
        >
          {shown}
        </TooltipTrigger>
        <TooltipContent className="max-w-md break-all">{path}</TooltipContent>
      </Tooltip>
    </span>
  );
}

/** The tail of a file title — "(60 - 89)" — which `FileLabel` drops. */
export function titleSuffix(tc: ToolCallItem): string | null {
  const path = tc.meta?.filePath;
  if (!path) return null;
  const after = splitTitleAroundPath(tc.title, path)?.after.trim();
  return after ? after : null;
}

/**
 * A row is a `div` rather than a `button` so the file name — and the PR chip —
 * can be real controls inside it while the rest of the label still toggles it.
 */
export function rowKeyDown(toggle: () => void) {
  return (e: React.KeyboardEvent) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    toggle();
  };
}

/**
 * The file's length, not the slice that was read: agents already put the range in
 * the title ("Read foo.ts (60 - 89)"), so repeating it here would say nothing new.
 */
function readRange(meta: NonNullable<ToolCallItem["meta"]>): string | null {
  return meta.fileTotalLines == null ? null : `${meta.fileTotalLines} lines`;
}

/**
 * The right-hand slot: what the call actually did, in the units of its own tool.
 * Sits outside the toggle, so the PR chip can be its own control. `prefix`
 * carries the tail of a file title, which the label dropped so that it would
 * align here with everything else rather than trailing the file name.
 */
export function RowMeta({ tc, prefix }: { tc: ToolCallItem; prefix?: string | null }) {
  const meta = tc.meta;
  if (!meta && !prefix) return null;

  const parts: React.ReactNode[] = [];
  if (prefix) parts.push(<span key="suffix">{prefix}</span>);

  if (meta?.linesAdded || meta?.linesRemoved) {
    parts.push(
      <span key="diff">
        <span className="text-success">+{meta.linesAdded ?? 0}</span>{" "}
        <span className="text-destructive">−{meta.linesRemoved ?? 0}</span>
      </span>,
    );
  } else if (meta) {
    const range = readRange(meta);
    if (range) parts.push(<span key="range">{range}</span>);
    else if (meta.matchFileCount != null) {
      parts.push(<span key="matches">{plural(meta.matchFileCount, "file")}</span>);
    }
  }

  const compaction = meta?.compaction;
  if (compaction) {
    const { tokensBefore: before, tokensAfter: after } = compaction;
    if (compaction.trigger) {
      parts.push(<span key="trigger">{compaction.trigger === "manual" ? "by you" : "auto"}</span>);
    }
    if (before != null && after != null) {
      parts.push(
        <span key="tokens">
          {formatTokens(before)} → {formatTokens(after)} tokens
        </span>,
      );
    } else if (before != null) {
      parts.push(<span key="tokens">{formatTokens(before)} tokens</span>);
    }
  }

  const git = meta?.git;
  if (git?.commitSha) {
    parts.push(
      <span key="sha" className="rounded-full border border-border px-1.5 font-mono">
        {git.commitSha.slice(0, 8)}
      </span>,
    );
  }
  if (git?.branchAction && git.branchRef) {
    parts.push(
      <span key="branch">
        {git.branchAction} {git.branchRef}
      </span>,
    );
  }
  if (git?.prNumber != null) {
    const label = `#${git.prNumber}${git.prAction ? ` ${git.prAction}` : ""}`;
    const url = git.prUrl;
    parts.push(
      url ? (
        <button
          key="pr"
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void openUrl(url);
          }}
          className="rounded-full border border-border px-1.5 text-success hover:bg-foreground/7"
        >
          {label}
        </button>
      ) : (
        <span key="pr" className="rounded-full border border-border px-1.5">
          {label}
        </span>
      ),
    );
  }

  if (parts.length === 0) return null;
  return (
    <span className="ml-auto flex shrink-0 items-center gap-1.5 pl-2 text-[10px] text-muted-foreground">
      {parts}
    </span>
  );
}

/**
 * A call's output belongs to what produced it, so the two share one bordered box
 * — and the box is what gives a long dump or a file excerpt an edge to scroll
 * inside.
 *
 * The header strip appears only when the row label is the *description*: with no
 * description the label is already the command, and repeating it here is the
 * duplication the last redesign removed.
 */
function OutputCard({ tc, children }: { tc: ToolCallItem; children: React.ReactNode }) {
  const failed = tc.status === "error";
  const showCommand = showsCommandHeader(tc);
  return (
    <div
      className={cn(
        "overflow-hidden rounded-md border",
        failed ? "border-destructive/40" : "border-border",
      )}
    >
      {showCommand && (
        <div
          className={cn(
            "flex items-start gap-1.5 px-2 py-1",
            failed ? "bg-destructive/10" : "bg-muted/60",
          )}
        >
          <span className="shrink-0 font-mono text-[11px] leading-relaxed text-muted-foreground/60 select-none">
            $
          </span>
          <CommandLabel command={tc.title} />
        </div>
      )}
      {children && <div className="px-2 py-1.5">{children}</div>}
    </div>
  );
}

/**
 * What an expanded row shows. `content[]` when the agent sent any; otherwise the
 * unstructured `rawOutput` it sent instead, which is the only body ~14% of
 * completed calls ever carry.
 */
export function RowBody({ tc }: { tc: ToolCallItem }) {
  const meta = tc.meta;
  const blocked = isBlocked(tc);
  // A refusal repeats itself: a paragraph of boilerplate in content[] wrapping the
  // one sentence in `errorText`. Show the sentence.
  const reason = blocked ? meta?.errorText : undefined;

  // A compaction summary is the agent's own prose, not machine output, so it reads as markdown.
  const summary =
    tc.kind === "compact"
      ? tc.content
          .flatMap((c) =>
            c.type === "content" && c.content.type === "text" ? [c.content.text] : [],
          )
          .join("")
      : "";

  const blocks = tc.content.filter(isRenderableContent);
  const failed = tc.status === "error";

  const body = reason ? (
    <pre className="font-mono text-[11px] break-words whitespace-pre-wrap text-warning/80">
      {reason}
    </pre>
  ) : summary ? (
    // Muted like the row's own label: it is a record of the agent's memory, not a reply.
    <div className="max-h-64 overflow-y-auto text-xs text-muted-foreground">
      <MarkdownBlock text={summary} />
    </div>
  ) : blocks.length === 0 && !meta?.output && !failed ? null : (
    <div className="space-y-1.5">
      {blocks.map((c, i) => (
        <ToolCallContentBlock key={i} content={c} />
      ))}
      {blocks.length === 0 && meta?.output && (
        <div className="max-h-64 overflow-y-auto">
          <pre
            className={cn(
              "font-mono text-[11px] break-words whitespace-pre-wrap",
              failed && "text-destructive",
            )}
          >
            {meta.output}
          </pre>
        </div>
      )}
      {failed && blocks.length === 0 && !meta?.output && (
        <span className="text-xs text-destructive italic">
          {meta?.errorText ?? "Tool call failed"}
        </span>
      )}
    </div>
  );

  return (
    <ContentErrorBoundary>
      <div className="pt-1 pb-1.5 pl-1">
        {isTerminalKind(tc.kind) || isReadKind(tc.kind) ? (
          <OutputCard tc={tc}>{body}</OutputCard>
        ) : (
          body
        )}
      </div>
    </ContentErrorBoundary>
  );
}

/** The subagents a call acts on (Codex's `wait` and `closeAgent`), each opening its card. */
function SubagentChips({ tc }: { tc: ToolCallItem }) {
  const names = useContext(SubagentNamesContext);
  const sessions = tc.content.flatMap((c) =>
    c.type === "session" && names.has(c.sessionId) ? [c.sessionId] : [],
  );
  if (sessions.length === 0) return null;
  return sessions.map((sessionId) => (
    <button
      key={sessionId}
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        revealSubagent(sessionId);
      }}
      className="shrink-0 truncate rounded-full border border-accent/35 px-1.5 text-[10px] text-accent hover:bg-accent/10"
    >
      ⇢ {names.get(sessionId)}
    </button>
  ));
}

/** The one word a settled row owes the user when it did not simply succeed. */
export function StatusWord({ tc }: { tc: ToolCallItem }) {
  if (tc.status === "error") {
    return (
      <span
        className={cn(
          "shrink-0 text-[10px]",
          isBlocked(tc) ? "text-warning/70" : "text-destructive",
        )}
      >
        {isBlocked(tc) ? "Blocked" : "Failed"}
      </span>
    );
  }
  if (tc.status === "interrupted") {
    return <span className="shrink-0 text-[10px] text-warning/70">Interrupted</span>;
  }
  if (tc.status === "paused") {
    return <span className="shrink-0 text-[10px] text-muted-foreground">Paused</span>;
  }
  return null;
}

/** The kind icon doubles as the rail's status marker, so it carries the colour. */
function statusIcon(tc: ToolCallItem): string {
  if (isRunning(tc)) return "text-accent animate-pulse";
  if (isBlocked(tc)) return "text-warning/70";
  if (tc.status === "error") return "text-destructive";
  if (tc.status === "interrupted") return "text-warning/60";
  return "text-muted-foreground";
}

/**
 * Vertical rail of tool calls, one fit-content row each, every row expanding to
 * its own content. Shared by ActivityToolCallGroup and SubagentCard — keep it at
 * a single prop; a second one means the seam is in the wrong place.
 *
 * `inline` — when the parent already shows the single item's title as a group
 * header, skip the redundant inner title row and render content directly.
 */
export function ToolCallTimeline({ items, inline }: { items: ToolCallItem[]; inline?: boolean }) {
  // A lone call opens straight to its content, so it stays a one-click read.
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set(items.length === 1 && hasRowContent(items[0]) ? [items[0].toolCallId] : []),
  );
  // Absent outside the stream — the side panel renders this too, with no tabs to
  // open a file into, and those rows stay plain text.
  const openFile = useContext(OpenFileContext);

  // Inline single-item path: parent header is the toggle, render content directly.
  // Must come after all hook calls.
  if (inline && items.length === 1) {
    return <RowBody tc={items[0]} />;
  }

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div>
      {items.map((tc, i) => {
        const Icon = rowIcon(tc);
        const hasContent = hasRowContent(tc);
        const isExpanded = expandedIds.has(tc.toolCallId);
        const running = isRunning(tc);
        const isLast = i === items.length - 1;
        const isFileRow = Boolean(openFile && tc.meta?.filePath);
        // Expanded, the label stops being a truncated summary and becomes the
        // command in full — so the row never shows the same string twice.
        const showCommand = isExpanded && labelBecomesCommand(tc);

        return (
          // The rail is a flex column beside the row rather than a border on the
          // container: that is what lets the line stop at each icon instead of
          // running through it, while still spanning any expanded content.
          <div key={tc.toolCallId} className="flex gap-2">
            <div className="flex shrink-0 flex-col items-center">
              {/* mt-[3px] centres a 14px icon on the 20px title row beside it. */}
              <Icon className={cn("mt-[3px] size-3.5 shrink-0", statusIcon(tc))} />
              {!isLast && <span className="mt-1 w-px flex-1 bg-border" />}
            </div>
            <div className={cn("min-w-0 flex-1", !isLast && "pb-1.5")}>
              <div className={cn("flex max-w-full", showCommand ? "items-start" : "items-center")}>
                {/* One shape for every row: the label and its chevron are the
                    toggle, the detail sits on the right edge. A `div` rather
                    than a `button` because a file name inside is a control of
                    its own, and stops the click. */}
                <div
                  role={hasContent ? "button" : undefined}
                  tabIndex={hasContent ? 0 : undefined}
                  aria-expanded={hasContent ? isExpanded : undefined}
                  onClick={hasContent ? () => toggleExpand(tc.toolCallId) : undefined}
                  onKeyDown={hasContent ? rowKeyDown(() => toggleExpand(tc.toolCallId)) : undefined}
                  className={cn(
                    "flex min-w-0 gap-2 rounded-md px-1 py-0.5 text-xs",
                    showCommand ? "flex-1 items-start" : "items-center",
                    hasContent && "cursor-pointer hover:bg-foreground/7",
                  )}
                >
                  {isFileRow ? (
                    <FileLabel
                      tc={tc}
                      expanded={isExpanded}
                      onOpenFile={openFile!}
                      className={cn(running ? "shimmer-text" : "text-foreground/80")}
                    />
                  ) : showCommand ? (
                    <CommandLabel command={tc.title} />
                  ) : (
                    <ToolCallTitle
                      title={rowLabel(tc)}
                      className={cn(
                        "min-w-0 truncate",
                        running
                          ? "shimmer-text"
                          : isBlocked(tc)
                            ? "text-warning/80"
                            : tc.status === "error"
                              ? "text-destructive"
                              : "text-foreground/80",
                      )}
                    />
                  )}
                  <StatusWord tc={tc} />
                  <SubagentChips tc={tc} />
                  {hasContent && (
                    <ChevronRight
                      className={cn(
                        "size-3 shrink-0 text-muted-foreground transition-transform duration-200",
                        isExpanded && "rotate-90",
                        showCommand && "mt-1",
                      )}
                    />
                  )}
                </div>
                <RowMeta tc={tc} prefix={isFileRow ? titleSuffix(tc) : null} />
              </div>
              <Reveal open={isExpanded}>
                <RowBody tc={tc} />
              </Reveal>
            </div>
          </div>
        );
      })}
    </div>
  );
}
