import { useCallback } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, ChevronUp, User } from "lucide-react";
import { ComposeBar } from "../activity/compose-bar/ComposeBar";
import type { ComposeBarHandle } from "../activity/compose-bar/ComposeBar";
import { parseUserContent } from "../activity/ActivityUserMessage";
import { parseCanvasPrompt } from "../activity/canvas/canvas-prompt";
import { basename } from "@/lib/path-utils";

/** The pinned bar says what the message was, and a canvas prompt was a click, not its own text. */
function summariseUserMessage(content: string): string {
  const text = parseUserContent(content).text;
  const canvas = parseCanvasPrompt(text);
  if (!canvas) return text;
  switch (canvas.kind) {
    case "restored":
      return `${canvas.surfaces.length} canvas surfaces restored`;
    case "imported":
      return `imported ${canvas.surfaces.join(", ")}`;
    case "convert":
      return `imported ${basename(canvas.path)}`;
    default:
      return `${canvas.componentId || canvas.surfaceId} ${canvas.eventKind} on ${canvas.surfaceId}`;
  }
}
import type {
  ConfigOption,
  UsageState,
  AvailableCommand,
  UserMessageItem,
} from "../activity/types";
import type { Bot, Value } from "@/types/bindings";
import { useSettings } from "@/services/settings.service";
import type { AcpPromptCapabilities } from "../activity/useAcpSessionLifecycle";
import {
  useMessageScroller,
  useMessageScrollerScrollable,
  useMessageScrollerVisibility,
} from "@/ui/message-scroller";

/*
  Rendered only while the session is selected, which is what keeps the pin working.

  The scroller builds its IntersectionObserver once, from the first subscriber to
  `useMessageScrollerVisibility`, and gives up silently if the viewport element does not
  exist yet — it never retries. AgentActivityPanel only mounts the viewport for the
  selected session, so a subscription that outlives selection either never gets an
  observer (subscribed while hidden) or keeps one rooted at a detached viewport
  (subscribed, then deselected and reselected). Either way `visibleMessageIds` stays
  empty and the pin silently never appears.

  Mounting the only subscriber alongside the viewport drives the subscriber count 0 → 1
  → 0 across selection changes, so the scroller tears the observer down and rebuilds it
  against the live viewport each time. Keep this separate from AgentScrollOverlays: that
  component must stay mounted so the centered ComposeBar keeps its unsent draft.
*/
function PinnedUserMessage({
  userMessages,
  orderedSectionIds,
}: {
  userMessages: UserMessageItem[];
  orderedSectionIds: string[];
}) {
  const { scrollToMessage } = useMessageScroller();
  const visibility = useMessageScrollerVisibility();

  const pinnedUserMessage = (() => {
    if (!userMessages.length) return null;
    // Any user message visible → no pin
    if (userMessages.some((m) => visibility.visibleMessageIds.includes(m.id))) return null;
    // Index of first visible section
    const firstVisibleIdx = visibility.visibleMessageIds.reduce<number>((min, id) => {
      const idx = orderedSectionIds.indexOf(id);
      return idx !== -1 && idx < min ? idx : min;
    }, Infinity);
    if (firstVisibleIdx === Infinity) return null;
    // Last user message whose section is before the first visible section
    let result: UserMessageItem | null = null;
    for (const msg of userMessages) {
      const idx = orderedSectionIds.indexOf(msg.id);
      if (idx !== -1 && idx < firstVisibleIdx) result = msg;
    }
    return result;
  })();

  const scrollToPinnedMsg = useCallback(() => {
    if (pinnedUserMessage) {
      scrollToMessage(pinnedUserMessage.id, { align: "start", behavior: "smooth" });
    }
  }, [pinnedUserMessage, scrollToMessage]);

  return (
    <AnimatePresence>
      {pinnedUserMessage && (
        <motion.button
          key="pinned-user-msg"
          type="button"
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.15 }}
          onClick={scrollToPinnedMsg}
          className="absolute top-2 left-2 right-2 z-20 flex items-center gap-2 px-3 py-1.5 rounded-xl bg-card/25 backdrop-blur-[24px] backdrop-saturate-150 border border-foreground/10 shadow-pop cursor-pointer hover:bg-card/40 transition-colors"
          aria-label="Scroll to last message"
        >
          <div className="w-5 h-5 rounded-full bg-gradient-to-br from-accent/60 to-accent/15 flex items-center justify-center shrink-0">
            <User className="w-2.5 h-2.5 text-accent/70" />
          </div>
          <span className="text-xs text-foreground/80 truncate flex-1 min-w-0 text-left">
            {summariseUserMessage(pinnedUserMessage.content)}
          </span>
          <ChevronUp className="w-3 h-3 text-muted-foreground shrink-0 opacity-50" />
        </motion.button>
      )}
    </AnimatePresence>
  );
}

interface AgentScrollOverlaysProps {
  userMessages: UserMessageItem[];
  orderedSectionIds: string[];
  isSelected: boolean;
  isCenteredCompose: boolean;
  /**
   * The height of the request card at the bottom of the panel, or `0` when there is none.
   *
   * Used only in full width, where the card runs nearly the panel's width and would sit under the
   * scroll-to-bottom button; the button moves above it instead. Compact leaves a wide enough
   * gutter for both, so the button stays where it has always been.
   */
  fabLift: number;
  composeBarRef: React.RefObject<ComposeBarHandle | null>;
  onSend: (content: string, contentBlocks?: Value) => void;
  onCancel: () => Promise<void>;
  isProcessing: boolean;
  /** Subagents still working after the turn ended; only the docked composer says so. */
  workingSubagents?: number;
  canJoinTurn?: boolean;
  commands: AvailableCommand[];
  embeddedContext: boolean;
  sessionId: string;
  projectPath: string | null;
  configOptions: ConfigOption[];
  configValues: Record<string, string>;
  usageState: UsageState | null;
  onConfigChange: (optionId: string, value: string) => Promise<void>;
  promptCapabilities: AcpPromptCapabilities | null;
  bots?: Bot[];
  onMentionBots?: (bots: Bot[], brief: string) => void;
}

export function AgentScrollOverlays({
  userMessages,
  orderedSectionIds,
  isSelected,
  isCenteredCompose,
  fabLift,
  composeBarRef,
  onSend,
  onCancel,
  isProcessing,
  canJoinTurn,
  commands,
  embeddedContext,
  sessionId,
  projectPath,
  configOptions,
  configValues,
  usageState,
  onConfigChange,
  promptCapabilities,
  bots,
  onMentionBots,
}: AgentScrollOverlaysProps) {
  const { scrollToEnd } = useMessageScroller();
  const scrollable = useMessageScrollerScrollable();
  const { data: appSettings } = useSettings();
  const lift = appSettings?.agent_stream_width === "compact" ? 0 : fabLift;

  const showScrollFab = scrollable.end;
  const hasUnread = scrollable.end && isProcessing;

  const scrollToBottom = useCallback(() => scrollToEnd({ behavior: "smooth" }), [scrollToEnd]);

  return (
    <>
      <AnimatePresence>
        {isCenteredCompose && (
          <motion.div
            key="centered-compose"
            className="absolute inset-0 z-10 flex items-center justify-center px-8"
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
          >
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 30, scale: 0.97 }}
              transition={{ type: "spring", stiffness: 350, damping: 28 }}
              className="transition-[width] duration-150 ease-out"
              style={{
                width: "min(48rem, calc(100% - 4rem))",
              }}
            >
              <ComposeBar
                ref={composeBarRef}
                onSend={onSend}
                onCancel={onCancel}
                isProcessing={isProcessing}
                canJoinTurn={canJoinTurn}
                commands={commands}
                embeddedContext={embeddedContext}
                sessionId={sessionId}
                projectPath={projectPath}
                configOptions={configOptions}
                configValues={configValues}
                usageState={usageState}
                onConfigChange={onConfigChange}
                promptCapabilities={promptCapabilities}
                bots={bots}
                onMentionBots={onMentionBots}
                variant="centered"
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {isSelected && (
        <PinnedUserMessage userMessages={userMessages} orderedSectionIds={orderedSectionIds} />
      )}

      <AnimatePresence>
        {showScrollFab && (
          <motion.button
            key="scroll-fab"
            type="button"
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8 }}
            transition={{ duration: 0.15 }}
            onClick={() => scrollToBottom()}
            style={lift > 0 ? { bottom: lift + 8 } : undefined}
            className={`absolute bottom-4 right-4 z-20 w-8 h-8 rounded-full border backdrop-blur-[24px] backdrop-saturate-150 shadow-pop flex items-center justify-center transition-colors ${hasUnread ? "bg-accent/15 border-accent/50 hover:bg-accent/25" : "bg-card/25 border-foreground/10 hover:bg-card/40"}`}
            aria-label="Scroll to bottom"
          >
            <ChevronDown
              className={`w-4 h-4 ${hasUnread ? "text-accent" : "text-muted-foreground"}`}
            />
          </motion.button>
        )}
      </AnimatePresence>
    </>
  );
}
