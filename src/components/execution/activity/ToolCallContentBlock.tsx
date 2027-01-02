import { Component } from "react";
import type { ReactNode } from "react";
import { MarkdownBlock } from "@/components/common/markdown/MarkdownBlock";
import { ZoomableContent } from "@/ui/zoomable-content";
import { cn } from "@/lib/utils";
import type { ToolCallContent } from "./types";
import { AgentTerminalBlock } from "./v2/AgentTerminalBlock";
import { exitNote } from "./v2/terminal";

export class ContentErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div className="text-xs text-destructive italic px-2 py-1">
          Failed to render content: {this.state.error.message}
        </div>
      );
    }
    return this.props.children;
  }
}

/**
 * Tool results are machine output — stdout, grep hits, file contents — and
 * markdown mangles them: soft newlines collapse into spaces, `#` becomes a
 * heading, `$` becomes KaTeX. Only text an agent deliberately fenced is treated
 * as markdown.
 *
 * An opening fence at line start is the whole test — no matching
 * close, no streaming-aware state. Output that merely *contains* a fence line
 * (a grep over a markdown file) renders as markdown; tighten to a matched pair
 * if that shows up in practice.
 */
export function hasCodeFence(text: string): boolean {
  return /^ {0,3}(?:`{3,}|~{3,})/m.test(text);
}

/**
 * A fence wrapping the *entire* output is the agent framing its own text, not
 * markdown a human wrote — and rendering it as markdown draws a second box
 * inside the card that already frames it. Returns the text without its fence.
 *
 * The declared language is dropped with it. Tool output labels itself `console`
 * or nothing at all, neither of which is a grammar we bundle, and a read excerpt
 * arrives with line-number prefixes that no grammar parses anyway.
 *
 * Anything else (prose around a fence, several fences) is left to the markdown
 * renderer, where the box is the point.
 */
export function unwrapWholeFence(text: string): string | null {
  const match = /^\s*(`{3,}|~{3,})([^\n`]*)\n([\s\S]*?)\n?\1[ \t]*$/.exec(text);
  if (!match) return null;
  const inner = match[3];
  // A fence *inside* means the outer one was not the agent's own framing.
  return hasCodeFence(inner) ? null : inner;
}

/**
 * Whether `ToolCallContentBlock` draws anything for this block. Rows ask before
 * offering to expand, so a block it cannot draw never opens onto an empty box.
 */
export function isRenderableContent(content: ToolCallContent): boolean {
  switch (content.type) {
    case "content": {
      const block = content.content;
      if (block?.type === "image") return Boolean(block.data);
      const text = block?.text;
      return Boolean(text && (unwrapWholeFence(text) ?? text).trim());
    }
    case "diff":
      return content.newText != null;
    case "terminal":
      return (
        content.output === undefined ||
        Boolean(content.command || content.output.trim() || exitNote(content.exit))
      );
    case "patch":
      return content.files.length > 0;
    default:
      return false;
  }
}

export function ToolCallContentBlock({ content }: { content: ToolCallContent }) {
  if (!isRenderableContent(content)) return null;
  switch (content.type) {
    case "content": {
      if (content.content.type === "image") {
        const src = `data:${content.content.mimeType};base64,${content.content.data}`;
        return (
          <ZoomableContent
            ariaLabel="Tool result image"
            className="w-fit max-w-full"
            lightboxContent={<img src={src} alt="Tool result" />}
          >
            <img src={src} alt="Tool result" className="max-h-64 max-w-full rounded" />
          </ZoomableContent>
        );
      }
      const text = content.content.text;
      const bare = unwrapWholeFence(text);
      // The `[&_pre]:` rules carry the same wrapping into the fenced branch,
      // where the `pre` is the highlighter's and out of reach. `!` because they land on an
      // ancestor of the highlighter's own `[&_pre]:overflow-x-auto`: specificity ties, so
      // stylesheet order would otherwise pick the winner. The cost is column
      // alignment on lines wider than the panel — carets under a compiler error,
      // ASCII tables — which is the cheaper of the two.
      return (
        <div className="max-h-64 overflow-y-auto text-[11px] [&_pre]:overflow-x-visible! [&_pre]:break-words [&_pre]:whitespace-pre-wrap">
          {bare != null ? (
            <pre className="font-mono text-[11px] break-words whitespace-pre-wrap">{bare}</pre>
          ) : hasCodeFence(text) ? (
            <MarkdownBlock text={text} />
          ) : (
            // Wraps rather than scrolling sideways: a horizontal scrollbar nested
            // in this vertical scroller sits below the fold and cannot be reached.
            <pre className="font-mono text-[11px] break-words whitespace-pre-wrap">{text}</pre>
          )}
        </div>
      );
    }
    case "diff":
      return (
        <InlineDiffBlock path={content.path} oldText={content.oldText} newText={content.newText} />
      );
    case "patch":
      return (
        <div className="space-y-1.5">
          {content.files.map(({ path, note, lines }, i) => (
            <DiffLines key={i} path={path} note={note} lines={lines.map(patchLine)} />
          ))}
        </div>
      );
    case "terminal":
      if (content.output !== undefined) {
        const { output, command, exit } = content;
        return <AgentTerminalBlock output={output} command={command} exit={exit} />;
      }
      return (
        <div className="text-[11px] text-muted-foreground font-mono bg-muted/50 rounded px-2 py-1">
          Terminal output, see terminal tab
        </div>
      );
    default:
      return null;
  }
}

const DIFF_LINE_CAP = 200;

type DiffLineItem = { type: "add" | "del" | "ctx" | "truncated"; text: string };

function parseDiffLines(oldText: string | null, newText: string): DiffLineItem[] {
  if (newText == null) return [];

  const lines = newText.split("\n");
  const firstNonEmpty = lines.find((l) => l.trim() !== "") ?? "";

  let result: DiffLineItem[];

  if (
    firstNonEmpty.startsWith("--- ") ||
    firstNonEmpty.startsWith("+++ ") ||
    firstNonEmpty.startsWith("@@ ") ||
    firstNonEmpty.startsWith("diff ")
  ) {
    result = lines
      .filter((l, i) => !(i === lines.length - 1 && l === ""))
      .map((line) => ({
        type: (line.startsWith("+") && !line.startsWith("+++")
          ? "add"
          : line.startsWith("-") && !line.startsWith("---")
            ? "del"
            : "ctx") as DiffLineItem["type"],
        text: line,
      }));
  } else if (oldText == null) {
    result = lines
      .filter((l, i) => !(i === lines.length - 1 && l === ""))
      .map((line) => ({ type: "add" as const, text: `+${line}` }));
  } else {
    result = [
      ...oldText.split("\n").map((line) => ({ type: "del" as const, text: `-${line}` })),
      ...lines
        .filter((l, i) => !(i === lines.length - 1 && l === ""))
        .map((line) => ({ type: "add" as const, text: `+${line}` })),
    ];
  }

  return result;
}

/** One line of a unified diff, whose first character says what it is. */
function patchLine(text: string): DiffLineItem {
  return { type: text.startsWith("+") ? "add" : text.startsWith("-") ? "del" : "ctx", text };
}

function InlineDiffBlock({
  path,
  oldText,
  newText,
}: {
  path: string;
  oldText: string | null;
  newText: string;
}) {
  return <DiffLines path={path} lines={parseDiffLines(oldText, newText)} />;
}

/** One file's change, whichever version of ACP it came by. */
function DiffLines({
  path,
  note,
  lines: all,
}: {
  path: string;
  note?: string;
  lines: DiffLineItem[];
}) {
  const lines =
    all.length > DIFF_LINE_CAP
      ? [
          ...all.slice(0, DIFF_LINE_CAP),
          { type: "truncated" as const, text: `… ${all.length - DIFF_LINE_CAP} more lines` },
        ]
      : all;
  return (
    <div className="rounded overflow-hidden border border-border font-mono text-[11px]">
      {path && (
        <div
          className={cn(
            "flex gap-2 px-2.5 py-0.5 bg-muted text-muted-foreground/70 text-[10px]",
            lines.length > 0 && "border-b border-border",
          )}
        >
          <span className="min-w-0 break-all">{path}</span>
          {note && <span className="ml-auto shrink-0">{note}</span>}
        </div>
      )}
      <div className="overflow-x-auto max-h-52 overflow-y-auto">
        {/*
         * A row's width resolves against the scroll container's *visible* width,
         * so an overflowing line paints its background only as far as the card
         * edge and the rest of the row scrolls in bare. This track is as wide as
         * the longest line (`w-max`) and never narrower than the card
         * (`min-w-full`), so every row stripe spans the full scrollable width.
         */}
        <div className="w-max min-w-full">
          {lines.map((line, i) => (
            <div
              key={i}
              className={
                line.type === "add"
                  ? "bg-diff-add-bg text-diff-add-fg px-2.5 leading-relaxed whitespace-pre"
                  : line.type === "del"
                    ? "bg-diff-del-bg text-diff-del-fg px-2.5 leading-relaxed whitespace-pre"
                    : line.type === "truncated"
                      ? "text-muted-foreground/50 px-2.5 leading-relaxed italic text-[10px]"
                      : "text-muted-foreground/50 px-2.5 leading-relaxed whitespace-pre"
              }
            >
              {line.text}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
