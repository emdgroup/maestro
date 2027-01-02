import { useState } from "react";
import {
  User,
  MousePointerClick,
  BookmarkPlus,
  Bot,
  ChevronDown,
  Clock,
  Undo2,
} from "lucide-react";
import type { UserMessageItem } from "./types";
import { parseCanvasPrompt } from "./canvas/canvas-prompt";
import type { CanvasPrompt } from "./canvas/canvas-prompt";
import { MarkdownBlock } from "@/components/common/markdown/MarkdownBlock";
import { ZoomableContent } from "@/ui/zoomable-content";
import { Message, MessageContent } from "@/ui/message";
import {
  Attachment,
  AttachmentMedia,
  AttachmentContent,
  AttachmentTitle,
  AttachmentDescription,
} from "@/ui/attachment";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/ui/tooltip";
import { fileIcon } from "./fileTypeUtils";
import { MessageActionBar } from "./MessageActionBar";
import { basename } from "@/lib/path-utils";
import { formatBytes, plural } from "@/lib/format-utils";
import { Button } from "@/ui/button";
import { usePromptsQuery } from "@/services/prompt.service";
import { PromptEditorDialog } from "@/components/common/PromptEditorDialog";
import { deriveTaskDraft } from "./task-draft";
import { PREAMBLE_END, splitBotPreamble, type BotPreamble } from "./botPreamble";
import { cn } from "@/lib/utils";

function fileTypeLabel(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  const labels: Record<string, string> = {
    pdf: "PDF",
    json: "JSON",
    md: "Markdown",
    mdx: "MDX",
    ts: "TypeScript",
    tsx: "TypeScript",
    js: "JavaScript",
    jsx: "JavaScript",
    mjs: "JavaScript",
    rs: "Rust",
    py: "Python",
    go: "Go",
    rb: "Ruby",
    java: "Java",
    c: "C",
    cpp: "C++",
    cs: "C#",
    swift: "Swift",
    kt: "Kotlin",
    yaml: "YAML",
    yml: "YAML",
    toml: "TOML",
    xml: "XML",
    html: "HTML",
    css: "CSS",
    sh: "Shell",
    bash: "Shell",
    zsh: "Shell",
    txt: "Text",
    csv: "CSV",
    xlsx: "Excel",
    xls: "Excel",
    docx: "Word",
    doc: "Word",
    pptx: "PowerPoint",
    ppt: "PowerPoint",
    zip: "ZIP",
    tar: "TAR",
    gz: "Gzip",
  };
  return labels[ext] ?? (ext.toUpperCase() || "File");
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function stripContextBlocks(text: string): string {
  return text.replace(/<context(?:\s[^>]*)?>[\s\S]*?<\/context>/g, "");
}

function buildTextMarkdown(blocks: ParsedContentBlock[]): string {
  return blocks
    .filter((b) => b.type === "text" || b.type === "attachment")
    .map((block) => {
      if (block.type === "text") {
        return block.text.replace(/^([2-9]\d*|[1-9]\d+)\./m, "$1\\.");
      }
      if (!block.uri) {
        return `<span class="text-accent/80 font-mono text-xs">@${escapeHtml(block.name)}</span>`;
      }
      return `<a data-open-file-uri="${escapeHtml(block.uri)}" class="text-accent underline underline-offset-2 hover:text-accent/80 cursor-pointer font-mono text-xs">@${escapeHtml(block.name)}</a>`;
    })
    .join("");
}

interface ActivityUserMessageProps {
  message: UserMessageItem;
  onOpenFile?: (uri: string) => void;
  /** Project whose prompt collection the message can be saved to. Omitted: the action is hidden. */
  projectId?: number;
  /** The agent has not read this one. Its way back is offered while there is a live agent. */
  waiting?: { onTakeBack?: () => void };
}

export type ParsedContentBlock =
  | { type: "text"; text: string }
  | { type: "attachment"; name: string; uri?: string }
  | { type: "image"; data: string; mimeType: string; name: string }
  | { type: "file"; name: string; uri?: string; mimeType?: string; size?: number };

export interface ParsedUserContent {
  text: string;
  attachments: string[];
  blocks: ParsedContentBlock[];
}

export function parseUserContent(raw: string): ParsedUserContent {
  try {
    const parsed = Array.isArray(raw as unknown) ? (raw as unknown as unknown[]) : JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      const stripped = stripContextBlocks(raw).trim();
      return { text: stripped, attachments: [], blocks: [{ type: "text", text: stripped }] };
    }
    const textParts: string[] = [];
    const attachments: string[] = [];
    const blocks: ParsedContentBlock[] = [];
    let seenText = false;
    for (const block of parsed) {
      if (block.type === "text" && typeof block.text === "string") {
        seenText = true;
        const text = stripContextBlocks(block.text);
        textParts.push(text);
        blocks.push({ type: "text", text });
      } else if (block.type === "image" && typeof block.data === "string") {
        const name = block.uri ? basename(block.uri as string) : "image";
        blocks.push({
          type: "image",
          data: block.data,
          mimeType: (block.mimeType as string) ?? "image/png",
          name,
        });
      } else if (!seenText && block.type === "resource" && block.resource?.uri) {
        const uri: string = block.resource.uri;
        const name = basename(uri);
        blocks.push({
          type: "file",
          name,
          uri,
          mimeType: block.resource.mimeType as string | undefined,
        });
      } else if (!seenText && block.type === "resource_link" && block.name) {
        blocks.push({
          type: "file",
          name: block.name as string,
          uri: block.uri as string | undefined,
          mimeType: block.mimeType as string | undefined,
          size: block.size as number | undefined,
        });
      } else if (seenText && block.type === "resource" && block.resource?.uri) {
        const uri: string = block.resource.uri;
        const name = basename(uri);
        attachments.push(name);
        blocks.push({ type: "attachment", name, uri });
      } else if (seenText && block.type === "resource_link" && block.name) {
        attachments.push(block.name);
        blocks.push({ type: "attachment", name: block.name, uri: block.uri as string | undefined });
      }
    }
    return { text: textParts.join(""), attachments, blocks };
  } catch {
    const stripped = stripContextBlocks(raw).trim();
    return { text: stripped, attachments: [], blocks: [{ type: "text", text: stripped }] };
  }
}

/** What goes back in the composer from a message the agent never read, and whether that is all. */
export function draftOf(content: string): { text: string; complete: boolean } {
  const { blocks } = parseUserContent(content);
  const text = blocks
    .map((b) => (b.type === "text" ? b.text : b.type === "attachment" ? `@${b.name}` : ""))
    .join("");
  return { text, complete: blocks.every((b) => b.type === "text") };
}

function WaitingBar({ onTakeBack }: { onTakeBack?: () => void }) {
  const [asked, setAsked] = useState(false);
  return (
    <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
      <Clock className="size-3 shrink-0" />
      {onTakeBack ? "Waiting for the agent" : "Not read by the agent"}
      {onTakeBack && (
        <button
          type="button"
          disabled={asked}
          onClick={() => {
            setAsked(true);
            onTakeBack();
          }}
          className="flex items-center gap-1 rounded px-1 hover:bg-foreground/7 hover:text-foreground disabled:opacity-40"
        >
          <Undo2 className="size-3" />
          Take back
        </button>
      )}
    </div>
  );
}

/**
 * A canvas prompt is a click, not a sentence, so it is not drawn as one.
 *
 * It travels as a prompt because ACP offers nothing else that wakes an idle agent, but rendering
 * it as the user's own message would put words in their mouth — a paragraph of instructions they
 * never wrote. One line saying what was touched is the honest version, and it is also the only
 * part of it they could act on.
 */
function CanvasPromptRow({ prompt }: { prompt: CanvasPrompt }) {
  return (
    <div className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
      <MousePointerClick className="size-3 shrink-0" />
      {prompt.kind === "restored" ? (
        <span>
          {plural(prompt.surfaces.length, "canvas surface")} restored — asked the agent to listen
        </span>
      ) : prompt.kind === "imported" ? (
        <span>
          imported <span className="font-mono">{prompt.surfaces.join(", ")}</span> — asked the agent
          to listen
        </span>
      ) : prompt.kind === "convert" ? (
        <span>
          imported <span className="font-mono">{basename(prompt.path)}</span> — asked the agent to
          make it a canvas
        </span>
      ) : (
        <span>
          <span className="font-mono">{prompt.componentId || prompt.surfaceId}</span>{" "}
          {prompt.eventKind} on <span className="font-mono">{prompt.surfaceId}</span>
        </span>
      )}
    </div>
  );
}

/**
 * The bot preamble, folded to one line: the user did not write it, and it can run to hundreds of
 * lines of soul and memory. Opens to show what the bot was told.
 */
function BotPreambleRow({ preamble }: { preamble: BotPreamble }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col items-center gap-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex items-center gap-1.5 text-[11px] text-muted-foreground hover:text-foreground"
      >
        <Bot className="size-3 shrink-0" />
        <span>
          Started as {preamble.name} · soul + memory ({plural(preamble.memoryLines, "line")})
        </span>
        <ChevronDown className={cn("size-3 transition-transform", !open && "-rotate-90")} />
      </button>
      {open && (
        <div className="w-full rounded-[14px] border border-foreground/7 bg-background/40 px-3.5 py-2.5 text-xs">
          <MarkdownBlock text={preamble.text} />
        </div>
      )}
    </div>
  );
}

/** The message without the bot preamble the daemon put ahead of it, and the preamble on its own. */
function withoutBotPreamble(parsed: ParsedUserContent): [ParsedUserContent, BotPreamble | null] {
  const preamble = splitBotPreamble(parsed.text);
  if (!preamble) return [parsed, null];
  const blocks = parsed.blocks.map((block) =>
    block.type === "text" && block.text.includes(PREAMBLE_END)
      ? { type: "text" as const, text: splitBotPreamble(block.text)?.rest ?? "" }
      : block,
  );
  return [{ ...parsed, text: preamble.rest, blocks }, preamble];
}

/** Opens the prompt editor on the message, titled from its first line like a task draft. */
function SaveAsPromptButton({ projectId, text }: { projectId: number; text: string }) {
  const [open, setOpen] = useState(false);
  const { data: prompts } = usePromptsQuery(open ? projectId : null, false);
  const knownTags = [...new Set(prompts?.flatMap((prompt) => prompt.tags))].sort();
  const { title, description } = deriveTaskDraft(text);
  return (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => setOpen(true)}
              aria-label="Save as project prompt"
              className="text-muted-foreground/60 hover:text-foreground"
            />
          }
        >
          <BookmarkPlus className="size-3.5" />
        </TooltipTrigger>
        <TooltipContent>Save as project prompt</TooltipContent>
      </Tooltip>
      <PromptEditorDialog
        open={open}
        onOpenChange={setOpen}
        projectId={projectId}
        editing={null}
        newShared={false}
        knownTags={knownTags}
        draft={{ title, body: description }}
      />
    </>
  );
}

export function ActivityUserMessage(props: ActivityUserMessageProps) {
  const [parsed, preamble] = withoutBotPreamble(parseUserContent(props.message.content));
  if (!preamble) return <UserMessage {...props} parsed={parsed} />;
  return (
    <div className="flex flex-col gap-3">
      <BotPreambleRow preamble={preamble} />
      {(parsed.text.trim() || parsed.blocks.some((b) => b.type !== "text")) && (
        <UserMessage {...props} parsed={parsed} />
      )}
    </div>
  );
}

function UserMessage({
  message,
  onOpenFile,
  projectId,
  waiting,
  parsed,
}: ActivityUserMessageProps & { parsed: ParsedUserContent }) {
  const canvasPrompt = parseCanvasPrompt(parsed.text);
  if (canvasPrompt) return <CanvasPromptRow prompt={canvasPrompt} />;
  const hasAttachments = parsed.blocks.some((b) => b.type === "attachment");
  const imageBlocks = parsed.blocks.filter(
    (b): b is Extract<ParsedContentBlock, { type: "image" }> => b.type === "image",
  );
  const fileBlocks = parsed.blocks.filter(
    (b): b is Extract<ParsedContentBlock, { type: "file" }> => b.type === "file",
  );
  const hasCards = imageBlocks.length > 0 || fileBlocks.length > 0;

  function handleClick(e: React.MouseEvent) {
    const a = (e.target as Element).closest("a[data-open-file-uri]");
    const uri = a?.getAttribute("data-open-file-uri");
    if (uri && onOpenFile) {
      e.preventDefault();
      onOpenFile(uri);
    }
  }

  return (
    <Message align="end" className="gap-2.5 items-start group/message-block">
      <div className="p-px rounded-full bg-gradient-to-br from-accent/60 to-accent/15 shrink-0 mt-1.75">
        <div className="w-7 h-7 rounded-full bg-background flex items-center justify-center">
          <User className="w-3.5 h-3.5 text-accent/70" />
        </div>
      </div>
      {/* items-end: without it the bubble stretches to the action bar's width, so a
          two-character message gets a bubble sized for "copy + just now".
          gap-0: the bar is part of the bubble, not a sibling block — the default gap
          would sit it further from the text than the agent side's bar.
          max-w: the 100% is the stream column, of which the avatar and gap take only
          2.375rem — so an inset of just that much let the bubble reach the far edge and
          stop reading as a bubble. 5rem leaves a visible gutter on the left while still
          giving a long message most of the column. */}
      <MessageContent className="w-fit max-w-[calc(100%-5rem)] items-end gap-0">
        {/* max-w-full: the bubble is sized shrink-to-fit on a flex cross axis, where
            min-width:auto does not apply — so a table or an unbreakable token (a long
            path, a code span) grows it past the max-width above and, being right-
            aligned, it overflows off the left edge of the stream. */}
        <div
          className={cn(
            "rounded-[18px] rounded-tr-md border border-accent/20 bg-linear-[160deg] from-accent/22 to-accent/6 shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_8px_22px_-14px_color-mix(in_oklab,var(--accent)_35%,transparent)] backdrop-blur-md backdrop-saturate-150 dark:border-accent/20 dark:from-accent/20 dark:to-accent/5 dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.06),0_10px_28px_-14px_rgb(0_0_0/0.6)] px-3.5 py-2.5 text-sm leading-relaxed text-foreground wrap-break-word max-w-full",
            waiting && "border-dashed border-accent/50 opacity-70 dark:border-accent/50",
          )}
          onClick={handleClick}
        >
          {hasAttachments ? (
            <MarkdownBlock text={buildTextMarkdown(parsed.blocks)} breaks slashCommands />
          ) : (
            <MarkdownBlock text={parsed.text} breaks slashCommands />
          )}
          {hasCards && (
            <div className="flex flex-col gap-1.5 mt-2.5">
              {imageBlocks.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {imageBlocks.map((b, i) => {
                    const src = `data:${b.mimeType};base64,${b.data}`;
                    return (
                      <ZoomableContent
                        key={i}
                        ariaLabel={b.name}
                        className="rounded-[14px]"
                        lightboxContent={<img src={src} alt={b.name} />}
                      >
                        <Attachment orientation="vertical">
                          <AttachmentMedia variant="image">
                            <img
                              src={src}
                              alt={b.name}
                              className="aspect-square w-full object-cover"
                            />
                          </AttachmentMedia>
                          <AttachmentContent>
                            <Tooltip>
                              <TooltipTrigger render={<AttachmentTitle />}>{b.name}</TooltipTrigger>
                              <TooltipContent className="max-w-md break-all">
                                {b.name}
                              </TooltipContent>
                            </Tooltip>
                            <AttachmentDescription>
                              {b.mimeType.split("/").pop()?.toUpperCase()} ·{" "}
                              {formatBytes(Math.round(b.data.length * 0.75))}
                            </AttachmentDescription>
                          </AttachmentContent>
                        </Attachment>
                      </ZoomableContent>
                    );
                  })}
                </div>
              )}
              {fileBlocks.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {fileBlocks.map((b, i) => {
                    const Icon = fileIcon(b.name);
                    const type = fileTypeLabel(b.name);
                    const meta = b.size !== undefined ? `${type} · ${formatBytes(b.size)}` : type;
                    return (
                      <Attachment
                        key={i}
                        size="sm"
                        className="max-w-60 cursor-pointer"
                        onClick={() => b.uri && onOpenFile?.(b.uri)}
                      >
                        <AttachmentMedia>
                          <Icon />
                        </AttachmentMedia>
                        <AttachmentContent>
                          <AttachmentTitle>{b.name}</AttachmentTitle>
                          {meta && <AttachmentDescription>{meta}</AttachmentDescription>}
                        </AttachmentContent>
                      </Attachment>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
        {waiting ? (
          <WaitingBar onTakeBack={waiting.onTakeBack} />
        ) : (
          <MessageActionBar copyText={parsed.text} sentAt={message.sentAt} align="end">
            {projectId !== undefined && parsed.text.trim() && (
              <SaveAsPromptButton projectId={projectId} text={parsed.text} />
            )}
          </MessageActionBar>
        )}
      </MessageContent>
    </Message>
  );
}
