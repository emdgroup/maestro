import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { useSettings } from "@/services/settings.service";
import { ComposeBar } from "../activity/compose-bar/ComposeBar";
import type { ComposeBarHandle } from "../activity/compose-bar/ComposeBar";
import type { ConfigOption, UsageState, AvailableCommand } from "../activity/types";
import type { Bot, Value } from "@/types/bindings";
import type { AcpPromptCapabilities } from "../activity/useAcpSessionLifecycle";

interface AgentBottomBarProps {
  isSessionDead: boolean;
  showCompose: boolean;
  /**
   * Takes the composer's place while the agent is waiting on an answer — a permission request, a
   * plan, an elicitation. Rendered in the same box so it lands where the composer was rather than
   * trailing the conversation, and so the stream reserves the same room beneath itself for it.
   *
   * The sheet around it is supplied here rather than by each card: it is the slot that makes one
   * of these a sheet, and only this component knows the stream's width setting.
   */
  replacement?: React.ReactNode;
  composeBarWrapperRef: React.RefObject<HTMLDivElement | null>;
  composeBarRef: React.RefObject<ComposeBarHandle | null>;
  onSend: (content: string, contentBlocks?: Value) => void;
  onCancel: () => Promise<void>;
  isProcessing: boolean;
  /** Subagents still working after the turn ended: the session works on, the composer is free. */
  workingSubagents?: number;
  /** What the agent runs beside its turn, and the way to the list of it. */
  backgroundCount?: number;
  onShowBackground?: () => void;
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

export function AgentBottomBar({
  isSessionDead,
  showCompose,
  replacement,
  composeBarWrapperRef,
  composeBarRef,
  onSend,
  onCancel,
  isProcessing,
  workingSubagents = 0,
  backgroundCount = 0,
  onShowBackground,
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
}: AgentBottomBarProps) {
  const { data: appSettings } = useSettings();
  const isCompact = appSettings?.agent_stream_width === "compact";

  if (isSessionDead) return null;
  if (!showCompose && !replacement) return null;

  return (
    <motion.div
      ref={composeBarWrapperRef}
      className={cn(
        "absolute inset-x-0 bottom-0 z-10",
        // The composer floats clear of the bottom edge. A request does not — it is attached to it,
        // so it reads as the panel changing state rather than as something that landed on top of
        // the conversation. Its gutter goes above instead: the stream reserves room from this
        // box's measured height, so padding here is what keeps the last message off the sheet.
        replacement ? "pt-3" : cn("pb-2.5 pt-1", !isCompact && "px-16"),
      )}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ type: "spring", stiffness: 400, damping: 30 }}
    >
      {replacement && (
        // Width tracks the message stream, so the sheet sits inset from the panel borders.
        <div className={cn("w-full px-3", isCompact && "mx-auto max-w-3xl")}>
          {/* Opaque under the gradient — which is only a background-image — because the stream
              keeps scrolling behind this. No bottom border: that edge is off the panel. */}
          <div className="rounded-t-xl border border-b-0 border-accent/30 bg-background bg-gradient-to-br from-accent/20 to-accent/3 dark:from-accent/10 dark:to-transparent px-3.5 pt-3 pb-2.5">
            {replacement}
          </div>
        </div>
      )}
      {/* Hidden rather than unmounted under a request: ComposeBar holds the unsent draft in local
          state, and a request that lands mid-sentence would otherwise throw it away. */}
      {(showCompose || replacement) && (
        <div
          className={cn(isCompact && "mx-auto w-full px-12", replacement && "hidden")}
          style={isCompact ? { maxWidth: "min(48rem, calc(100% - 2rem))" } : undefined}
        >
          {workingSubagents > 0 && (
            <div className="mb-1.5 flex items-center gap-1.5 px-1 text-[11px] text-muted-foreground">
              <span className="size-1.5 animate-pulse rounded-full bg-accent" />
              <span className="font-medium text-foreground/80">Working</span>
              <span>
                · {workingSubagents} subagent{workingSubagents === 1 ? "" : "s"}
              </span>
            </div>
          )}
          {backgroundCount > 0 && (
            <button
              type="button"
              onClick={onShowBackground}
              className="mb-1.5 flex items-center gap-1.5 rounded-md px-1 py-0.5 text-[11px] font-medium text-foreground/80 transition-colors hover:bg-foreground/7"
            >
              <span className="size-1.5 animate-pulse rounded-full bg-accent" />
              {backgroundCount} in background
            </button>
          )}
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
          />
        </div>
      )}
    </motion.div>
  );
}
