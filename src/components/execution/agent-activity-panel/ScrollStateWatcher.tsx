import { useEffect, useLayoutEffect, useRef } from "react";
import { useMessageScroller, useMessageScrollerScrollable } from "@/ui/message-scroller";

/** Keeps the conversation scrolled where the user expects it, and marks an idle session seen. */
export function ScrollStateWatcher({
  isSelected,
  activeTab,
  activityStatus,
  activitySeen,
  sessionId,
  markSeen,
  userMessageCount,
  lastUserMessageId,
  isTurnActive,
}: {
  isSelected: boolean;
  activeTab: string;
  activityStatus: string | undefined;
  activitySeen: boolean | undefined;
  sessionId: string;
  markSeen: (sessionId: string) => void;
  userMessageCount: number;
  lastUserMessageId: string | null;
  isTurnActive: boolean;
}) {
  const { scrollToEnd, scrollToMessage } = useMessageScroller();
  const scrollable = useMessageScrollerScrollable();

  const prevCountRef = useRef(userMessageCount);
  useEffect(() => {
    if (userMessageCount > prevCountRef.current) {
      scrollToEnd({ behavior: "instant" });
    }
    prevCountRef.current = userMessageCount;
  }, [userMessageCount, scrollToEnd]);

  const prevIsSelectedRef = useRef(isSelected);
  useLayoutEffect(() => {
    const wasSelected = prevIsSelectedRef.current;
    prevIsSelectedRef.current = isSelected;
    if (!isSelected || wasSelected) return;
    scrollToEnd({ behavior: "instant" });
  }, [isSelected, scrollToEnd]);

  /*
    Returning to a session lands at the end, which for a long reply is its last line. When the
    last prompt would be out of view there, start the view at that prompt instead so the reply
    reads from the top. Only on selection, and only once the turn is over: a reply still streaming
    is better followed at the end.

    Decided from the layout rather than the scroll position: the list mounts with the selection,
    and the scroller only reaches the end a frame or two later, from its resize observer. Jumping
    to the message first switches the scroller out of following the bottom, so that late scroll
    to the end no longer happens.
  */
  useEffect(() => {
    if (!isSelected || !lastUserMessageId || isTurnActive) return;
    const id = requestAnimationFrame(() => {
      const el = document.querySelector(`[data-message-id="${CSS.escape(lastUserMessageId)}"]`);
      const viewport = el?.closest('[data-slot="message-scroller-viewport"]');
      if (!el || !viewport) return;
      const top =
        el.getBoundingClientRect().top - viewport.getBoundingClientRect().top + viewport.scrollTop;
      if (viewport.scrollHeight - top > viewport.clientHeight) {
        scrollToMessage(lastUserMessageId, { align: "start", behavior: "instant" });
      }
    });
    return () => cancelAnimationFrame(id);
    // Selection only: a new prompt or the turn ending must not pull the view back up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSelected]);

  useEffect(() => {
    if (
      isSelected &&
      activeTab === "agents" &&
      !scrollable.end &&
      activityStatus === "idle" &&
      !activitySeen
    ) {
      markSeen(sessionId);
    }
  }, [isSelected, activeTab, scrollable.end, activityStatus, activitySeen, sessionId, markSeen]);
  return null;
}
