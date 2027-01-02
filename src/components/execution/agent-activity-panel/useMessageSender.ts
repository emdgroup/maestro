import React, { useCallback, useEffect, useRef, type MutableRefObject } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { toast } from "sonner";
import { useSessionActivityActions } from "@/store/sessionActivityStore";
import {
  interruptAcpTurn,
  respondHostTool,
  sendAcpPrompt,
  sendAcpPromptStructured,
} from "@/services/execution.service";
import { isPlanPermission } from "../activity/PermissionPrompt";
import type { ActivityAction } from "../activity/useAcpActivity";
import type { Value } from "@/types/bindings";
import type { ComposeBarHandle } from "../activity/compose-bar/ComposeBar";
import type { PendingCanvasAwait } from "../activity/canvas/await-matching";

type PendingPermission = { requestId: string; payload: Record<string, unknown> };
type PendingElicitation = { requestId: string; message: string; payload: Record<string, unknown> };

/** How long to wait for a cancelled turn to actually end before prompting anyway. */
const TURN_END_TIMEOUT_MS = 3000;
const TURN_END_POLL_MS = 50;

/**
 * Resolves once the agent reports the turn over, or when the wait runs out.
 *
 * The ceiling matters more than the precision: a wedged agent never answers a cancel, and losing
 * the user's notes to that is worse than sending them a beat early.
 */
function waitForTurnEnd(isTurnActiveRef: React.RefObject<boolean>): Promise<void> {
  if (!isTurnActiveRef.current) return Promise.resolve();
  return new Promise((resolve) => {
    const deadline = Date.now() + TURN_END_TIMEOUT_MS;
    const id = setInterval(() => {
      if (!isTurnActiveRef.current || Date.now() >= deadline) {
        clearInterval(id);
        resolve();
      }
    }, TURN_END_POLL_MS);
  });
}

export function useMessageSender({
  sessionId,
  isProcessing,
  canJoinTurn = false,
  pendingPermission,
  pendingElicitation,
  handlePermissionRespond,
  liveDispatch,
  isSelected,
  isInitializing,
  sessionEnded,
  composeBarRef,
  isCenteredCompose,
  onCenteredTransition,
  pendingSendRef,
  isTurnActiveRef,
  pendingCanvasAwaitsRef,
}: {
  sessionId: string;
  isProcessing: boolean;
  /** The agent takes a prompt while it works. */
  canJoinTurn?: boolean;
  pendingPermission: PendingPermission | null;
  pendingElicitation: PendingElicitation | null;
  handlePermissionRespond: (requestId: string, optionId: string | null) => Promise<void>;
  liveDispatch: React.Dispatch<ActivityAction>;
  isSelected: boolean;
  isInitializing: boolean;
  sessionEnded: boolean;
  composeBarRef: React.RefObject<ComposeBarHandle | null>;
  isCenteredCompose: boolean;
  onCenteredTransition: () => void;
  pendingSendRef: MutableRefObject<boolean>;
  /** Mirrors `liveState.isTurnActive`, so a send can wait for a cancelled turn to finish. */
  isTurnActiveRef: React.RefObject<boolean>;
  /** Open `canvas_await` calls, so a send can end them rather than be refused as "busy". */
  pendingCanvasAwaitsRef: React.RefObject<PendingCanvasAwait[]>;
}): {
  handleSend: (content: string, contentBlocks?: Value) => Promise<void>;
  handleCancel: () => Promise<void>;
  handleSendWithTransition: (content: string, contentBlocks?: Value) => void;
} {
  const { setActivity } = useSessionActivityActions();
  const cancelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (cancelTimerRef.current != null) clearTimeout(cancelTimerRef.current);
    };
  }, []);

  const handleSend = useCallback(
    async (content: string, contentBlocks?: Value) => {
      // It would end the turn this message is for.
      if (cancelTimerRef.current != null) clearTimeout(cancelTimerRef.current);
      if (isProcessing && canJoinTurn) {
        // The agent reads it at its next step, and the daemon says when. Nothing about the turn
        // that runs changes until then.
        try {
          if (contentBlocks) await sendAcpPromptStructured(sessionId, contentBlocks);
          else await sendAcpPrompt(sessionId, content);
        } catch (e) {
          toast.error("Could not send the message", { description: String(e) });
          composeBarRef.current?.seed(content);
          return;
        }
        // A canvas wait holds the agent at its current step for as long as it stays open. Ended
        // after the send, so that the message is there when the step is over.
        for (const { requestId } of pendingCanvasAwaitsRef.current) {
          await respondHostTool(sessionId, requestId, { timeout: true }).catch(() => {});
        }
        return;
      }
      if (isProcessing) {
        // An agent holding `canvas_await` open is "busy" for as long as the user leaves the
        // surface alone, which without this would mean never being able to type again. Ending
        // the wait is the price of speaking: the turn stops, and the surface goes quiet until
        // the agent arms another one.
        const waiting = pendingCanvasAwaitsRef.current;
        if (waiting.length === 0) return;
        try {
          await interruptAcpTurn(sessionId);
        } catch {
          // Best-effort: answering the waits below still unblocks the agent.
        }
        for (const { requestId } of waiting) {
          await respondHostTool(sessionId, requestId, { timeout: true }).catch(() => {});
        }
        await waitForTurnEnd(isTurnActiveRef);
      }
      // Revising a plan: the agent is blocked inside `session/request_permission`, mid-turn, and
      // ACP only sanctions another `session/prompt` once a turn ends (command_loop.rs races two).
      // So cancel first, answer the request `cancelled`, then wait for the turn to actually end.
      if (pendingPermission && isPlanPermission(pendingPermission.payload)) {
        try {
          await interruptAcpTurn(sessionId);
        } catch {
          // Best-effort: answering the request below still unblocks the agent.
        }
        // `null` is what maestro-server maps to RequestPermissionOutcome::Cancelled.
        await handlePermissionRespond(pendingPermission.requestId, null);
        await waitForTurnEnd(isTurnActiveRef);
      }
      liveDispatch({ type: "finalize_streaming" });
      pendingSendRef.current = true;
      setActivity(sessionId, "thinking");
      try {
        if (contentBlocks) {
          await sendAcpPromptStructured(sessionId, contentBlocks);
        } else {
          await sendAcpPrompt(sessionId, content);
        }
      } catch {
        pendingSendRef.current = false;
        setActivity(sessionId, "idle");
      }
    },
    [
      isProcessing,
      canJoinTurn,
      composeBarRef,
      sessionId,
      liveDispatch,
      setActivity,
      pendingPermission,
      handlePermissionRespond,
      pendingSendRef,
      isTurnActiveRef,
      pendingCanvasAwaitsRef,
    ],
  );

  const handleCancel = useCallback(async () => {
    try {
      await interruptAcpTurn(sessionId);
      // A cancel is only answered if the agent honours it, or if maestro-server
      // is new enough to synthesize a TurnEnded when no turn is in flight. The
      // deployed server binary is per project and can lag the app, and a wedged
      // agent answers nothing at all — so keep a client-side escape hatch.
      // Dispatching turn_ended when isTurnActive is already false is harmless.
      if (cancelTimerRef.current != null) clearTimeout(cancelTimerRef.current);
      cancelTimerRef.current = setTimeout(() => {
        cancelTimerRef.current = null;
        liveDispatch({ type: "turn_ended", stopReason: "cancelled" });
      }, 3000);
    } catch {
      liveDispatch({ type: "turn_ended", stopReason: "cancelled" });
      setActivity(sessionId, "idle");
    }
  }, [sessionId, setActivity, liveDispatch]);

  const handleSendWithTransition = useCallback(
    (content: string, contentBlocks?: Value) => {
      if (isCenteredCompose) onCenteredTransition();
      void handleSend(content, contentBlocks);
    },
    [isCenteredCompose, onCenteredTransition, handleSend],
  );

  // Focus compose bar when panel becomes selected and ready
  useEffect(() => {
    if (isInitializing || pendingPermission || pendingElicitation) return;
    if (!isSelected) return;
    const timer = setTimeout(() => composeBarRef.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, [isSelected, isInitializing, pendingPermission, pendingElicitation, composeBarRef]);

  // Re-focus compose bar when window regains focus
  useEffect(() => {
    if (!isSelected || sessionEnded) return;
    const unlisten = getCurrentWindow().onFocusChanged(({ payload: focused }) => {
      if (!focused || isInitializing || pendingPermission || pendingElicitation) return;
      requestAnimationFrame(() => composeBarRef.current?.focus());
    });
    return () => {
      unlisten.then((fn) => fn());
    };
  }, [
    isSelected,
    sessionEnded,
    isInitializing,
    pendingPermission,
    pendingElicitation,
    composeBarRef,
  ]);

  return { handleSend, handleCancel, handleSendWithTransition };
}
