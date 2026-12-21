import React, {
  useState,
  useRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
} from "react";
import { flushSync } from "react-dom";
import { cn } from "@/lib/utils";
import {
  prepareExternalAttachments,
  readSessionFile,
  useAcpSessionMeta,
} from "@/services/execution.service";
import type { Value } from "@/types/bindings";
import type { AcpPromptCapabilities } from "../useAcpSessionLifecycle";
import type { AvailableCommand, UsageState, ConfigOption } from "../types";
import { useSettings } from "@/services/settings.service";
import { LiquidContextIndicator } from "../LiquidContextIndicator";
import { ConfigSelector } from "../config-selectors/ConfigSelector";
import { mimeForExtension } from "../fileTypeUtils";
import { useMentionAutocomplete } from "./useMentionAutocomplete";
import { useCommandAutocomplete } from "./useCommandAutocomplete";
import { useAttachments } from "./useAttachments";
import { usePanelPositioner } from "./usePanelPositioner";
import { AttachmentPills } from "./AttachmentPills";
import { SendStopButton } from "./SendStopButton";
import { AttachmentShelf } from "./AttachmentShelf";
import { AddMenu } from "./AddMenu";
import { MentionSuggestionsPanel } from "./MentionSuggestionsPanel";
import { CommandSuggestionsPanel } from "./CommandSuggestionsPanel";
import { basename } from "@/lib/path-utils";
import type { Bot } from "@/types/bindings";

/** Share of its bounds the input may grow to before it scrolls internally. */
const MAX_HEIGHT_RATIO = 0.75;

/**
 * The element the composer is laid out against — marked by the panel that positions it.
 *
 * Measured against the container rather than the window because the composer is absolutely
 * positioned inside a clipping box that is shorter than the viewport: a viewport-relative cap
 * lets the box outgrow that container, and since it grows upward from `bottom-0` what gets cut
 * off is the top — the text the user typed first, unreachable rather than merely scrolled.
 */
const BOUNDS_SELECTOR = "[data-compose-bounds]";

/** The tallest the input may render. Falls back to the window when laid out outside any bounds. */
function maxHeight(el: HTMLTextAreaElement) {
  const bounds = el.closest(BOUNDS_SELECTOR);
  return (bounds?.clientHeight ?? window.innerHeight) * MAX_HEIGHT_RATIO;
}

/**
 * Size the input to its content, capped.
 *
 * A textarea does not grow with its content, so every path that writes into this one has to
 * resize it afterwards — and each has to clamp against the same bound, or the box outgrows its
 * container and the text being typed renders behind the send row.
 */
function autoGrow(el: HTMLTextAreaElement) {
  el.style.height = "auto";
  el.style.height = `${Math.min(el.scrollHeight, maxHeight(el))}px`;
}

export interface ComposeBarHandle {
  focus(): void;
  /**
   * Put `text` in the box and focus it, without sending.
   *
   * The Overview actions that "ask the agent" go through here rather than prompting directly: the
   * user gets to read what is about to be said, edit it, and decide — which is the whole difference
   * between a suggestion and Maestro driving the agent behind their back. Anything already typed is
   * kept, because losing a half-written message to a mis-click is not recoverable.
   */
  seed(text: string): void;
}

interface ComposeBarProps {
  onSend: (content: string, contentBlocks?: Value) => void;
  onCancel: () => void;
  isProcessing: boolean;
  commands: AvailableCommand[];
  embeddedContext?: boolean;
  sessionId?: string | null;
  projectPath?: string | null;
  configOptions: ConfigOption[];
  configValues: Record<string, string>;
  usageState: UsageState | null;
  onConfigChange: (optionId: string, value: string) => void;
  promptCapabilities?: AcpPromptCapabilities | null;
  variant?: "centered" | "docked";
  onContentChange?: (width: number | null) => void;
  ref?: React.Ref<ComposeBarHandle>;
  /** Bots the `@` popup offers above the files. */
  bots?: Bot[];
  /**
   * Hands the whole message to each bot mentioned in it. A message that opens with a mention is
   * the bots' alone; otherwise the session's agent gets it too, without the mentions.
   */
  onMentionBots?: (bots: Bot[], brief: string) => void;
}

/** `text` without the bots' mentions, or `""` when it opens with one and so is theirs alone. */
export function forAgent(text: string, bots: Bot[]): string {
  if (bots.some((bot) => text.startsWith(`@${bot.name}`))) return "";
  let rest = text;
  for (const bot of bots) rest = rest.split(`@${bot.name}`).join("");
  return rest.replace(/[ \t]{2,}/g, " ").trim();
}

export function ComposeBar({
  onSend,
  onCancel,
  isProcessing,
  commands,
  embeddedContext = false,
  sessionId,
  projectPath,
  configOptions,
  configValues,
  usageState,
  onConfigChange,
  promptCapabilities,
  variant = "docked",
  onContentChange,
  ref,
  bots,
  onMentionBots,
}: ComposeBarProps) {
  const blocked = isProcessing;
  const [value, setValue] = useState("");
  const [isFocused, setIsFocused] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const sizerRef = useRef<HTMLSpanElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  /** Put `text` in the box below anything already typed, and focus it, without sending. */
  const seed = (text: string) => {
    // Committing the value synchronously is what makes the measurement in `autoGrow` read the
    // seeded text rather than what was there before.
    flushSync(() => {
      setValue((previous) => (previous.trim() ? `${previous.trimEnd()}\n\n${text}` : text));
    });
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    autoGrow(el);
  };

  useImperativeHandle(ref, () => ({
    focus() {
      textareaRef.current?.focus();
    },
    seed,
  }));

  const { data: appSettings } = useSettings();
  const enterKeyBehavior = appSettings?.enter_key_behavior ?? "send_prompt";

  // Mention paths come from a file search rooted at the session's cwd, which for a session
  // spawned into a worktree is not the project root. Joining them onto the project path
  // produced a URI for a file that is not there — the agent could not read it, and clicking
  // the card in the sent message failed with "cannot find the file specified".
  const { data: sessionMeta } = useAcpSessionMeta(sessionId ?? null);

  const mentionAC = useMentionAutocomplete({ sessionId, bots });
  const [botMentions, setBotMentions] = useState<Bot[]>([]);
  const commandAC = useCommandAutocomplete({ commands });
  const attach = useAttachments({ promptCapabilities, sessionId });
  const panelPos = usePanelPositioner(
    mentionAC.showMentions || commandAC.showCommands,
    containerRef,
  );

  useLayoutEffect(() => {
    const sizer = sizerRef.current;
    if (!sizer) return;
    const trimmed = value.trim();
    if (!trimmed) {
      onContentChange?.(null);
      return;
    }
    sizer.textContent = value.split("\n").reduce((a, b) => (b.length > a.length ? b : a), "");
    onContentChange?.(sizer.getBoundingClientRect().width);
  }, [value, onContentChange]);

  // The cap is a share of the container, so it moves when the container does — the window being
  // resized, the side panel dragged, a plan panel opening above. Without this a box grown while
  // the panel was tall keeps that height inside a panel that is now shorter, which is the exact
  // clipping the container bound exists to prevent.
  useEffect(() => {
    const el = textareaRef.current;
    const bounds = el?.closest(BOUNDS_SELECTOR);
    if (!el || !bounds) return;
    const observer = new ResizeObserver(() => autoGrow(el));
    observer.observe(bounds);
    return () => observer.disconnect();
  }, []);

  const resetForm = useCallback(() => {
    setValue("");
    setBotMentions([]);
    mentionAC.reset();
    commandAC.reset();
    attach.reset();
    setSendError(null);
    if (textareaRef.current) textareaRef.current.style.height = "auto";
  }, [mentionAC, commandAC, attach]);

  const selectMention = useCallback(
    (filePath: string) => {
      const newMention = { id: crypto.randomUUID(), displayName: basename(filePath), filePath };
      const before = value.slice(0, mentionAC.mentionTriggerOffset);
      const after = value.slice(textareaRef.current?.selectionStart ?? value.length);
      const insertion = `@${newMention.displayName} `;
      const newValue = `${before}${insertion}${after.trimStart()}`;
      flushSync(() => {
        setValue(newValue);
        mentionAC.onMentionSelected(newMention);
        commandAC.setShowCommands(false);
      });
      if (textareaRef.current) {
        textareaRef.current.focus();
        const cursorPos = before.length + insertion.length;
        textareaRef.current.selectionStart = cursorPos;
        textareaRef.current.selectionEnd = cursorPos;
        autoGrow(textareaRef.current);
      }
    },
    [value, mentionAC, commandAC],
  );

  const selectBot = useCallback(
    (bot: Bot) => {
      const before = value.slice(0, mentionAC.mentionTriggerOffset);
      const after = value.slice(textareaRef.current?.selectionStart ?? value.length);
      const insertion = `@${bot.name} `;
      flushSync(() => {
        setValue(`${before}${insertion}${after.trimStart()}`);
        setBotMentions((prev) => (prev.some((b) => b.id === bot.id) ? prev : [...prev, bot]));
        mentionAC.closeMentions();
      });
      if (textareaRef.current) {
        textareaRef.current.focus();
        const cursorPos = before.length + insertion.length;
        textareaRef.current.setSelectionRange(cursorPos, cursorPos);
        autoGrow(textareaRef.current);
      }
    },
    [value, mentionAC],
  );

  const selectCommand = useCallback(
    (cmd: AvailableCommand) => {
      const before = value.slice(0, commandAC.commandTriggerOffset);
      const after = value.slice(textareaRef.current?.selectionStart ?? value.length);
      const insertion = `/${cmd.name} `;
      const newValue = `${before}${insertion}${after.trimStart()}`;
      flushSync(() => {
        setValue(newValue);
        commandAC.reset();
      });
      if (textareaRef.current) {
        textareaRef.current.focus();
        const cursorPos = before.length + insertion.length;
        textareaRef.current.selectionStart = cursorPos;
        textareaRef.current.selectionEnd = cursorPos;
        autoGrow(textareaRef.current);
      }
    },
    [value, commandAC],
  );

  const handleSend = useCallback(async () => {
    const message = value.trim();
    if (!message || isSending) return;

    if (botMentions.length > 0 && onMentionBots) {
      onMentionBots(botMentions, message);
    }
    const trimmed = onMentionBots ? forAgent(message, botMentions) : message;
    if (!trimmed) {
      resetForm();
      return;
    }

    const { mentions } = mentionAC;
    const { attachments } = attach;

    if (mentions.length === 0 && attachments.length === 0) {
      onSend(trimmed);
      resetForm();
      return;
    }

    if (!sessionId) {
      onSend(trimmed);
      resetForm();
      return;
    }

    setSendError(null);
    setIsSending(true);
    try {
      const attachmentBlocks: Value[] = [];
      if (attachments.length > 0) {
        const prepared = await prepareExternalAttachments(
          sessionId,
          attachments.map((a) => ({ path: a.localAbsPath, is_image: a.isImage })),
          embeddedContext,
        );
        for (const p of prepared) {
          attachmentBlocks.push(p.content_block as Value);
        }
      }

      const fileContents = new Map<string, { text: string; mime: string | undefined } | null>();
      if (mentions.length > 0 && embeddedContext) {
        const results = await Promise.allSettled(
          mentions.map(async (m) => {
            const text = await readSessionFile(sessionId, m.filePath);
            return { path: m.filePath, text, mime: mimeForExtension(m.filePath) };
          }),
        );
        for (const r of results) {
          if (r.status === "fulfilled") {
            fileContents.set(r.value.path, { text: r.value.text, mime: r.value.mime });
          }
        }
      }

      const mentionBlocks: Value[] = [];
      const sortedMentions = [...mentions].sort((a, b) => {
        const idxA = trimmed.indexOf(`@${a.displayName}`);
        const idxB = trimmed.indexOf(`@${b.displayName}`);
        return idxA - idxB;
      });

      const mentionRoot = (sessionMeta?.cwd ?? projectPath ?? "").replace(/[\\/]+$/, "");

      let cursor = 0;
      for (const mention of sortedMentions) {
        const marker = `@${mention.displayName}`;
        const idx = trimmed.indexOf(marker, cursor);
        if (idx === -1) continue;
        const before = trimmed.slice(cursor, idx);
        if (before) mentionBlocks.push({ type: "text", text: before });
        const uri = `file://${mentionRoot}/${mention.filePath}`;
        const fetched = fileContents.get(mention.filePath);
        if (fetched) {
          mentionBlocks.push({
            type: "resource",
            resource: {
              uri,
              text: fetched.text,
              ...(fetched.mime ? { mimeType: fetched.mime } : {}),
            },
          });
        } else {
          mentionBlocks.push({ type: "resource_link", name: mention.displayName, uri });
        }
        cursor = idx + marker.length;
      }

      const trailing = trimmed.slice(cursor);
      if (trailing) mentionBlocks.push({ type: "text", text: trailing });

      onSend(trimmed, [...attachmentBlocks, ...mentionBlocks] as Value);
      resetForm();
    } catch (err) {
      setSendError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSending(false);
    }
  }, [
    value,
    isSending,
    botMentions,
    onMentionBots,
    mentionAC,
    attach,
    sessionId,
    projectPath,
    sessionMeta,
    embeddedContext,
    onSend,
    resetForm,
  ]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const modeOption = configOptions.find((o) => o.category === "mode");
    if (e.key === "Tab" && e.shiftKey && modeOption && modeOption.options.length > 0) {
      e.preventDefault();
      const currentModeValue = configValues[modeOption.id] ?? modeOption.currentValue;
      const idx = modeOption.options.findIndex((o) => o.value === currentModeValue);
      const next = (Math.max(idx, 0) + 1) % modeOption.options.length;
      onConfigChange(modeOption.id, modeOption.options[next].value);
      return;
    }
    if (mentionAC.handleKeyDown(e, selectMention, selectBot)) return;
    if (commandAC.handleKeyDown(e, selectCommand)) return;
    if (e.key === "Escape" && isProcessing) {
      e.preventDefault();
      onCancel();
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      textareaRef.current?.blur();
      return;
    }
    if (enterKeyBehavior === "new_line") {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        if (!blocked && !isSending && value.trim()) void handleSend();
      }
    } else {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        if (!blocked && !isSending && value.trim()) void handleSend();
      }
    }
  };

  const handleInput = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const newValue = e.target.value;
    const cursor = e.target.selectionStart ?? newValue.length;
    setValue(newValue);
    if (sendError) setSendError(null);
    mentionAC.setMentions((prev) => prev.filter((m) => newValue.includes(`@${m.displayName}`)));
    setBotMentions((prev) => prev.filter((bot) => newValue.includes(`@${bot.name}`)));
    const commandDetected = commandAC.onInputChange(newValue, cursor);
    if (commandDetected) mentionAC.closeMentions();
    else mentionAC.onInputChange(newValue, cursor);
    autoGrow(e.target);
  };

  const hasAttachmentErrors = attach.attachments.some((a) => !!a.error);
  const sendDisabled = blocked || isSending || !value.trim() || hasAttachmentErrors;
  const showStop = isProcessing;

  return (
    <>
      <span
        ref={sizerRef}
        aria-hidden
        style={{
          position: "fixed",
          left: "-9999px",
          top: "-9999px",
          visibility: "hidden",
          whiteSpace: "pre",
          fontSize: "0.875rem",
          lineHeight: "1.625",
          fontFamily: "inherit",
          pointerEvents: "none",
        }}
      />
      <MentionSuggestionsPanel
        bots={mentionAC.botSuggestions}
        onSelectBot={selectBot}
        suggestions={mentionAC.mentionSuggestions}
        highlight={mentionAC.mentionHighlight}
        panelPos={mentionAC.showMentions ? panelPos : null}
        buttonRefs={mentionAC.mentionButtonRefs}
        onSelect={selectMention}
      />
      <CommandSuggestionsPanel
        commands={commandAC.filteredCommands}
        highlight={commandAC.commandHighlight}
        panelPos={commandAC.showCommands ? panelPos : null}
        buttonRefs={commandAC.commandButtonRefs}
        onSelect={selectCommand}
      />
      <AttachmentShelf
        attachments={attach.attachments}
        onRemove={(id) => attach.setAttachments((prev) => prev.filter((x) => x.id !== id))}
      />
      <div
        ref={containerRef}
        className={cn(
          "rounded-[25px] border transition-colors duration-200",
          "bg-card/25 backdrop-blur-[24px] backdrop-saturate-150 shadow-pop",
          isFocused ? "border-accent/40" : "border-foreground/10",
          variant === "centered" && "shadow-lg",
        )}
      >
        <div className="relative">
          <AttachmentPills
            mentions={mentionAC.mentions}
            onRemoveMention={(id, filePath) => {
              mentionAC.setMentions((prev) => prev.filter((x) => x.id !== id));
              setValue((v) => v.replace(`@${filePath} `, "").replace(`@${filePath}`, ""));
            }}
          />
          <div className="flex items-center gap-2 px-3.5 pt-2.5 pb-1">
            {sessionId && (
              <AddMenu
                disabled={blocked || isSending}
                projectId={sessionMeta?.project_id ?? null}
                onAttach={() => void attach.handleAttach()}
                onInsertPrompt={seed}
              />
            )}
            <textarea
              ref={textareaRef}
              value={value}
              onChange={handleInput}
              onKeyDown={handleKeyDown}
              onPaste={(e) => void attach.handlePaste(e)}
              onFocus={() => setIsFocused(true)}
              onBlur={() => setIsFocused(false)}
              placeholder={
                sessionId ? "Ask anything, use @ for context, / for commands" : "Send a message…"
              }
              rows={1}
              className="flex-1 bg-transparent border-none outline-none text-sm text-foreground placeholder:text-muted-foreground resize-none min-h-5.5 leading-relaxed"
            />
          </div>
          {sendError && <p className="px-3.5 pb-1 text-xs text-destructive">{sendError}</p>}
          <div className="flex items-center gap-2 pl-2 pr-2 pb-2">
            <div className="w-8 h-8 flex items-center justify-center shrink-0">
              <LiquidContextIndicator
                usage={usageState ?? { used: 0, size: 1, cost: null }}
                onCompact={isProcessing ? undefined : () => onSend("/compact")}
              />
            </div>
            {configOptions.map((opt) => (
              <ConfigSelector
                key={opt.id}
                option={opt}
                value={configValues[opt.id] ?? opt.currentValue}
                onChange={(v) => onConfigChange(opt.id, v)}
              />
            ))}
            <div className="ml-auto">
              <SendStopButton
                stop={showStop}
                disabled={sendDisabled}
                onSend={() => void handleSend()}
                onCancel={onCancel}
              />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
