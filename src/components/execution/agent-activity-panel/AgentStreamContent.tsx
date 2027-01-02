import { ActivityUserMessage } from "../activity/ActivityUserMessage";
import { AgentResponseSection } from "../activity/AgentResponseSection";
import { AgentStreamItem } from "./AgentStreamItem";
import type { AgentSectionItem, GroupedDisplayItem } from "../activity/utils";
import type { ToolCallItem, AvailableCommand, WaitingPrompt } from "../activity/types";
import { cn } from "@/lib/utils";
import { useSettings } from "@/services/settings.service";
import React, { memo, useMemo, useRef } from "react";
import {
  MessageScroller,
  MessageScrollerViewport,
  MessageScrollerContent,
  MessageScrollerItem,
  useMessageScroller,
} from "@/ui/message-scroller";
import {
  OpenFileContext,
  CommandsContext,
  ImageProxyContext,
} from "@/components/common/markdown/MarkdownBlock";
import { CreateTaskFromTextContext } from "../activity/task-draft";
import type { Bot } from "@/types/bindings";
import { BotNoteCard } from "../activity/BotNoteCard";
import { placeNotes, type BotNote } from "../activity/botNotes";

/* Keys the scroller itself treats as scroll input. */
const SCROLL_KEYS = new Set(["ArrowDown", "ArrowUp", "End", "Home", "PageDown", "PageUp", " "]);

/* How long after a gesture a scroll still counts as that gesture's. */
const GESTURE_WINDOW_MS = 150;

/*
  `data-scrollable` is written synchronously by the scroller's own scroll handler, which runs
  before ours; the `useMessageScrollerScrollable()` snapshot is a render behind and would still
  say "not at the end" here. It also reports the *content's* end, ignoring the anchor spacer,
  which is what makes it the right test — reaching the last message counts as the bottom even
  with dead space still reserved below it.
*/
function isAtEnd(viewport: HTMLElement) {
  return !viewport.getAttribute("data-scrollable")?.includes("end");
}

/*
  Within a section that *did* change, only the row holding the new text should re-render.
  `groupToolCalls` keeps wrapper identity for the rest, so a default shallow compare is enough
  and no custom comparator is warranted.
*/
const MemoAgentStreamItem = memo(AgentStreamItem);

/*
  A user message is a standalone section, rendered straight from the `.map()` below rather than
  through `AgentSectionRow`, so without its own boundary every one of them re-rendered on each
  chunk. Its props are already stable: the reducer keeps the message object, and the panel hands
  down `onOpenFile` from a `useCallback`.
*/
const MemoActivityUserMessage = memo(ActivityUserMessage);

/*
  The stream's bail-out boundary. `groupIntoAgentSections` hands back the *same* section object
  for a section nothing changed in, so a shallow compare here skips the whole subtree: the
  `visibleItems` filter, the key derivation, and every row below. Without it a one-token chunk
  re-rendered the entire transcript, because `AgentStreamContent` re-maps all its sections and
  React has no per-element bail-out of its own.

  The React Compiler does not remove the need for this. It memoizes values *inside* a component;
  what is needed across a `.map()` is a bail-out at the component's prop boundary, which is
  `memo`'s job and only `memo`'s.
*/
const AgentSectionRow = memo(function AgentSectionRow({
  section,
  sectionKey,
  toolCallMap,
  livePlanToolCallId,
  thinkingHidden,
  toolCallsHidden,
  onAuthLogin,
  bot,
}: {
  section: Extract<AgentSectionItem, { type: "agentSection" }>;
  sectionKey: string;
  toolCallMap: Map<string, ToolCallItem>;
  livePlanToolCallId: string | null;
  thinkingHidden: boolean;
  toolCallsHidden: boolean;
  onAuthLogin?: () => void;
  bot?: Bot;
}) {
  const visibleItems = section.items.filter((gi) => {
    if (gi.type === "toolGroup") {
      if (toolCallsHidden) return false;
      return !gi.items.some((tc) => tc.toolCallId === livePlanToolCallId);
    }
    if (gi.item.type === "thinking") return !thinkingHidden;
    return true;
  });
  if (visibleItems.length === 0) return null;

  return (
    <MessageScrollerItem messageId={sectionKey} className="px-3">
      <AgentResponseSection bot={bot}>
        {visibleItems.map((gi, i) => (
          <MemoAgentStreamItem
            key={getItemKey(gi)}
            gi={gi}
            isLastInSection={i === visibleItems.length - 1}
            toolCallMap={toolCallMap}
            onAuthLogin={onAuthLogin}
          />
        ))}
      </AgentResponseSection>
    </MessageScrollerItem>
  );
});

interface AgentStreamContentProps {
  agentSections: AgentSectionItem[];
  toolCallMap: Map<string, ToolCallItem>;
  /**
   * The plan tool call whose request is still open, if any. Its row is left out of the stream
   * because `inlinePermission` renders it at the bottom instead — two of the same card, one of
   * them scrolled away mid-conversation, is worse than one in the place the user is answering from.
   */
  livePlanToolCallId: string | null;
  onOpenFile?: (uri: string) => void;
  bottomPadding?: number;
  onAuthLogin?: () => void;
  commands: AvailableCommand[];
  /** Project the images in this stream are proxied through. Omitted: images stay unproxied. */
  projectId?: number;
  /** The session's own cwd — see the image-proxy contract below. */
  workspacePath?: string;
  /** Drafts a task from a message or a selection inside one. Omitted: the action is hidden. */
  onCreateTaskFromText?: (text: string) => void;
  /** The bot whose session this is: its face stands beside the replies instead of the agent's. */
  bot?: Bot;
  /** Bots mentioned in this session, each shown where it was mentioned. */
  notes?: BotNote[];
  /** Sends a bot's reply on to the session's agent. */
  onForwardNote?: (text: string) => void;
  forwardDisabled?: boolean;
  /** Messages the agent has not read yet. They follow everything else until it does. */
  waitingPrompts?: WaitingPrompt[];
  /** Takes one of those back. Omitted: there is no live agent to ask. */
  onTakeBack?: (waitingId: string) => void;
}

const NO_NOTES: BotNote[] = [];

export function AgentStreamContent({
  agentSections,
  toolCallMap,
  livePlanToolCallId,
  onOpenFile,
  bottomPadding,
  onAuthLogin,
  commands,
  projectId,
  workspacePath,
  onCreateTaskFromText,
  bot,
  notes = NO_NOTES,
  onForwardNote,
  forwardDisabled,
  waitingPrompts,
  onTakeBack,
}: AgentStreamContentProps) {
  const { data: appSettings } = useSettings();
  const isCompact = appSettings?.agent_stream_width === "compact";
  const thinkingHidden = appSettings?.thinking_visibility === "hide";
  const toolCallsHidden = appSettings?.tool_call_visibility === "hide";
  const { scrollToEnd } = useMessageScroller();

  /*
    Scrolling to the bottom means the same thing as pressing the scroll-to-bottom FAB: drop the
    anchor spacer's dead space and resume following the stream. The scroller does not do this on
    its own — it re-follows once its own state settles, but leaves the spacer until the next
    chunk arrives, and the trailing ticks of a flick that lands on the bottom scroll nothing, so
    no scroll event follows to settle on and the stream is left unfollowed.

    Gated on a recent gesture and on *crossing* into the end zone, because the scroller's own
    jumps — pinning a newly arrived section to the top of the viewport — also land at the end of
    the content, and turning those into a jump to the bottom would defeat them.
  */
  const lastGestureRef = useRef(0);
  const wasAtEndRef = useRef(true);

  const markGesture = () => {
    lastGestureRef.current = Date.now();
  };

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const atEnd = isAtEnd(e.currentTarget);
    const crossedIntoEnd = atEnd && !wasAtEndRef.current;
    wasAtEndRef.current = atEnd;
    if (crossedIntoEnd && Date.now() - lastGestureRef.current < GESTURE_WINDOW_MS) {
      scrollToEnd({ behavior: "auto" });
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    markGesture();
    // Wheeling further down at the bottom moves nothing, so no scroll event reaches
    // handleScroll — this is the only chance to treat it as hitting the bottom.
    if (e.deltaY > 0 && isAtEnd(e.currentTarget)) scrollToEnd({ behavior: "auto" });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (SCROLL_KEYS.has(e.key)) markGesture();
  };

  /*
    Every markdown body in the stream — agent message, thinking block, tool output, the user's
    own — renders under one image-proxy context, so an image resolves the same way wherever it
    appears and a message that finishes streaming does not swap renderers mid-flight.

    The contract for `baseDir`: a relative src is resolved against the *session's* workspace,
    not the project root. An agent writing `![shot](.maestro/shots/x.png)` means relative to its
    own cwd, and an isolated task's cwd is `<project>/.maestro/worktrees/<name>`. Absolute posix
    paths and http(s) go to the proxy untouched. `file://` and `C:/…` srcs never reach here —
    markdown-sanitize allows only http, https and data protocols on img.

    Memoized because it feeds `MarkdownBlock`'s components object: a fresh value each render
    would re-create it and defeat the memo bail-outs below. The proxy fetch itself is cached by
    `useProxyImageQuery` on (projectId, path), so a re-render never re-fetches either way.
  */
  const noteSlots = useMemo(
    () =>
      placeNotes(
        notes,
        agentSections.flatMap((section) =>
          section.type === "standalone" &&
          section.item.type === "solo" &&
          section.item.item.type === "userMessage"
            ? [section.item.item.item.sentAt]
            : [],
        ),
      ),
    [notes, agentSections],
  );
  let messageIndex = 0;
  // The user's mention is their message like any other, though only the bot got it.
  const renderNotes = (slot: BotNote[]) =>
    slot.flatMap((note) => [
      <MessageScrollerItem
        key={`mention-${note.handoff.id}`}
        messageId={`mention-${note.handoff.id}`}
        className="px-3"
      >
        <MemoActivityUserMessage
          message={{
            id: `mention-${note.handoff.id}`,
            content: note.handoff.brief,
            sentAt: Date.parse(note.handoff.created_at),
          }}
          onOpenFile={onOpenFile}
          projectId={projectId}
        />
      </MessageScrollerItem>,
      <MessageScrollerItem
        key={`handoff-${note.handoff.id}`}
        messageId={`handoff-${note.handoff.id}`}
        className="px-3"
      >
        <BotNoteCard
          note={note}
          projectId={projectId}
          onForward={onForwardNote}
          forwardDisabled={forwardDisabled}
        />
      </MessageScrollerItem>,
    ]);

  const imageProxy = useMemo(
    () =>
      projectId !== undefined ? { projectId, baseDir: workspacePath || undefined } : undefined,
    [projectId, workspacePath],
  );

  return (
    <OpenFileContext.Provider value={onOpenFile}>
      <CreateTaskFromTextContext.Provider value={onCreateTaskFromText}>
        <ImageProxyContext.Provider value={imageProxy}>
          <CommandsContext.Provider value={commands}>
            <MessageScroller className="absolute inset-0">
              {/*
            Reserve the scrollbar's width whether or not it is showing — the content is
            centred, so a scrollbar appearing mid-stream would otherwise nudge every
            message sideways.
          */}
              <MessageScrollerViewport
                className="overflow-x-hidden [scrollbar-gutter:stable]"
                onScroll={handleScroll}
                onWheel={handleWheel}
                onTouchMove={markGesture}
                onKeyDown={handleKeyDown}
              >
                <MessageScrollerContent
                  className={cn("gap-3 pt-3", isCompact && "max-w-3xl mx-auto w-full")}
                  style={bottomPadding ? { paddingBottom: bottomPadding } : undefined}
                >
                  {agentSections.map((section) => {
                    if (section.type === "standalone") {
                      const gi = section.item;
                      if (gi.type !== "solo" || gi.item.type !== "userMessage") return null;
                      const msgId = gi.item.item.id;
                      return [
                        ...renderNotes(noteSlots[messageIndex++]),
                        <MessageScrollerItem key={msgId} messageId={msgId} className="px-3">
                          <MemoActivityUserMessage
                            message={gi.item.item}
                            onOpenFile={onOpenFile}
                            projectId={projectId}
                          />
                        </MessageScrollerItem>,
                      ];
                    }

                    // Derived here rather than in the row because it is also the React key, which
                    // has to be on the element this callback returns.
                    const sectionKey = getItemKey(section.items[0]);

                    return (
                      <AgentSectionRow
                        key={sectionKey}
                        section={section}
                        sectionKey={sectionKey}
                        toolCallMap={toolCallMap}
                        livePlanToolCallId={livePlanToolCallId}
                        thinkingHidden={thinkingHidden}
                        toolCallsHidden={toolCallsHidden}
                        onAuthLogin={onAuthLogin}
                        bot={bot}
                      />
                    );
                  })}
                  {renderNotes(noteSlots[noteSlots.length - 1])}
                  {waitingPrompts
                    ?.filter((p) => !p.dropped)
                    .map(({ waitingId, message }) => (
                      <MessageScrollerItem key={message.id} messageId={message.id} className="px-3">
                        <ActivityUserMessage
                          message={message}
                          onOpenFile={onOpenFile}
                          waiting={{ onTakeBack: onTakeBack && (() => onTakeBack(waitingId)) }}
                        />
                      </MessageScrollerItem>
                    ))}
                </MessageScrollerContent>
              </MessageScrollerViewport>
            </MessageScroller>
          </CommandsContext.Provider>
        </ImageProxyContext.Provider>
      </CreateTaskFromTextContext.Provider>
    </OpenFileContext.Provider>
  );
}

export function getItemKey(gi: GroupedDisplayItem): string {
  if (gi.type === "toolGroup") return `tg-${gi.items[0].toolCallId}`;
  const item = gi.item;
  if (item.type === "toolCall") return item.item.toolCallId;
  if (item.type === "canvas") return item.item.surfaceId;
  return item.item.id;
}
