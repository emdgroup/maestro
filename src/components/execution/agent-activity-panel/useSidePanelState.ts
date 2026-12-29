import React, { useState, useEffect, useLayoutEffect, useCallback, useRef } from "react";
import { usePanelRef } from "react-resizable-panels";

// Must match the `minSize` props on the two panels in AgentActivityPanel. The stream's is dropped
// while the group is narrow: with minimums that cannot all be met the library leaves a gap beside
// the strip, and holds on to the split it was asked for, to restore it over the user's later choice.
const STREAM_MIN_REM = 42;
const SIDE_MIN_REM = 22;

/**
 * What a given viewport width allows: too narrow for both panels, or wide enough
 * (twice the stream minimum) that the panel may come back on its own. The band
 * between the two fits both panels but not comfortably, so it keeps what it has.
 */
export function widthVerdict(width: number, rem: number): "collapse" | "may-expand" | "keep" {
  if (width < (STREAM_MIN_REM + SIDE_MIN_REM) * rem) return "collapse";
  return width >= STREAM_MIN_REM * 2 * rem ? "may-expand" : "keep";
}

interface UseSidePanelStateArgs {
  isSelected: boolean;
  isPlanPermWithBody: boolean;
  pendingPermission: { requestId: string; payload: Record<string, unknown> } | null;
  handlePermissionRespond: (requestId: string, optionId: string | null) => Promise<void>;
  setScrollRestoreToken: React.Dispatch<React.SetStateAction<number>>;
}

export function useSidePanelState({
  isSelected,
  isPlanPermWithBody,
  pendingPermission,
  handlePermissionRespond,
  setScrollRestoreToken,
}: UseSidePanelStateArgs) {
  // A brand new session has nothing to show in the panel — start out of the way.
  const [sidePanelCollapsed, setSidePanelCollapsed] = useState(true);
  const sidePanelElementRef = useRef<HTMLDivElement>(null);
  const streamPanelElementRef = useRef<HTMLDivElement>(null);
  const sidePanelRef = usePanelRef();
  const groupElementRef = useRef<HTMLDivElement>(null);
  const manuallyCollapsedRef = useRef(false);
  /**
   * The panel's last size beside the stream, in percent, which opening it restores. Starts at the
   * panel's `defaultSize` in AgentActivityPanel. Ours rather than the library's expand(), which
   * restores what it squeezed the panel to while the group shrank, or nothing at all when the
   * group was resized with the panel collapsed.
   */
  const expandedSizeRef = useRef(40);
  const didMountRef = useRef(false);
  /** The next change of `floating` came from the user and is animated, by the sweep below. */
  const sweepNextRef = useRef(false);
  const [maximized, setMaximized] = useState(false);
  /** The group cannot fit both panels, so an open side panel covers the stream instead. */
  const [narrow, setNarrow] = useState(false);
  const floating = !sidePanelCollapsed && (maximized || narrow);
  // Floating in a narrow group, the panel keeps only its strip's slot in the layout: the library
  // has no room to expand it, and refuses to.
  const layoutCollapsed = sidePanelCollapsed || narrow;
  /** Closed for lack of room and not touched since, so it comes back with the room. */
  const [reopenWhenWide, setReopenWhenWide] = useState(false);
  const [sidePanelPlan, setSidePanelPlan] = useState<{
    requestId: string;
    payload: Record<string, unknown>;
  } | null>(null);

  // The Panel's own collapse API owns the width. A CSS override would land on the
  // Panel's inner div and leave the outer flex child at its dragged size, so the
  // stream would not reclaim the space.
  //
  // Animate only the changes we drive: when the panel is already where the state
  // says, the user dragged it there and a transition would lag behind the pointer.
  // The first-mount collapse is not animated either — it would play a slide on
  // every session open.
  useLayoutEffect(() => {
    const panel = sidePanelRef.current;
    const needsSync = panel != null && panel.isCollapsed() !== layoutCollapsed;

    // Both panels animate: their flex-grow values are fractions of the group, and while one moves
    // alone they sum to less than 1 on expand, which leaves a gap the side panel visibly fills.
    const els = [sidePanelElementRef.current, streamPanelElementRef.current];
    if (needsSync && didMountRef.current) {
      for (const el of els) if (el) el.style.transition = "flex-grow 200ms ease";
    }
    didMountRef.current = true;

    if (needsSync) {
      if (layoutCollapsed) panel.collapse();
      else panel.resize(`${expandedSizeRef.current}%`);
    }

    const clearTransitions = () => {
      for (const el of els) if (el) el.style.transition = "";
    };
    const cleanup = setTimeout(clearTransitions, 220);
    setScrollRestoreToken((v) => v + 1);
    return () => {
      clearTimeout(cleanup);
      clearTransitions();
    };
  }, [layoutCollapsed, sidePanelRef, setScrollRestoreToken]);

  // AgentMonitor keeps every session mounted and hides the unselected ones, so a
  // background group has no box and measures 0. Nothing measured then says anything
  // about the viewport, and acting on it collapsed the panel the user had opened
  // every time they switched sessions.
  const currentVerdict = useCallback(() => {
    const width = groupElementRef.current?.clientWidth ?? 0;
    if (width === 0) return null;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    return widthVerdict(width, rem);
  }, []);

  // Dragging the separator past the panel's minimum collapses it; mirror that back
  // into state so the strip renders instead of a 44px-wide tab bar.
  const syncCollapsedFromPanel = useCallback(() => {
    const verdict = currentVerdict();
    if (verdict == null) return;
    const panel = sidePanelRef.current;
    if (!panel) return;
    // In a narrow group it goes the other way: the panel keeps the strip's slot whether or not
    // the user has it open. The library applies the stream's dropped minimum after our effects
    // ran, and gives the panel its split back when it does.
    if (narrow) {
      if (!panel.isCollapsed()) panel.collapse();
      return;
    }
    // Just turned narrow: the library reports that before the observer below has set the state.
    if (verdict === "collapse") return;
    const collapsed = panel.isCollapsed();
    if (!collapsed) expandedSizeRef.current = panel.getSize().asPercentage;
    setSidePanelCollapsed(collapsed);
  }, [sidePanelRef, currentVerdict, narrow]);

  // Under the two panels' combined minimum the group is narrow. Room to spare is not
  // tracked here: a cached "there is room" flag went stale whenever the group was last
  // measured hidden, so auto-expand asks for the width itself, at the moment it wants to
  // expand.
  useEffect(() => {
    const el = groupElementRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width === 0) return;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setNarrow(widthVerdict(entry.contentRect.width, rem) === "collapse");
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Losing the room for both panels closes an open one rather than dropping it over the stream,
  // until there is room again. Only on the way in: one opened while narrow stays open through
  // further resizes, and a maximized one covers the stream already.
  const [prevNarrow, setPrevNarrow] = useState(narrow);
  if (prevNarrow !== narrow) {
    setPrevNarrow(narrow);
    if (narrow && !maximized && !sidePanelCollapsed) {
      setSidePanelCollapsed(true);
      setReopenWhenWide(true);
    } else if (!narrow && reopenWhenWide) {
      setSidePanelCollapsed(false);
      setReopenWhenWide(false);
    }
  }

  // Collapsing by hand opts out of auto-expand until the user expands by hand again.
  // Keep this callback stable: `useSidePanelAutoOpen` re-opens the panel when it changes.
  const setCollapsedByUser = useCallback((v: boolean) => {
    manuallyCollapsedRef.current = v;
    sweepNextRef.current = !document.documentElement.classList.contains("reduce-motion");
    setSidePanelCollapsed(v);
    setReopenWhenWide(false);
    if (v) setMaximized(false);
  }, []);

  const expandAuto = useCallback(() => {
    if (manuallyCollapsedRef.current) return;
    if (currentVerdict() !== "may-expand") return;
    setSidePanelCollapsed(false);
  }, [currentVerdict]);

  // Selecting a session drops the maximised panel back to split view. Adjusted during
  // render rather than from an effect so the new session never paints maximised first.
  const [prevIsSelected, setPrevIsSelected] = useState(isSelected);
  if (prevIsSelected !== isSelected) {
    setPrevIsSelected(isSelected);
    if (isSelected) setMaximized(false);
  }

  // Maximizing sweeps the panel's left edge across the agent pane and restoring sweeps it back,
  // while its right edge stays put, so it reads as the panel resizing. What moves each frame is
  // the panel's frame (tab bar, well, border), which is cheap. Its contents, a diff that may be
  // very large, are pinned at the width they end at, so they are laid out once when the sweep
  // starts and every frame after that reuses the layout. Nothing fades: the agent pane and the
  // panel are frosted glass, and opacity below 1 would turn the blur behind them off.
  const wasFloatingRef = useRef(false);

  function handleMaximizedChange(v: boolean) {
    sweepNextRef.current = !document.documentElement.classList.contains("reduce-motion");
    setMaximized(v);
    if (v) setSidePanelCollapsed(false);
  }

  // Runs after the commit, so the layout is already the final one: the panel's column (the
  // outer panel element, which keeps its slot while maximized) says where the edge sweeps from
  // or to, and everything pinned is pinned at the width it ends at. The agent pane is cut off at
  // the edge rather than drawn under the panel, whose tab bar has no surface of its own. Session
  // switches reset `maximized` without sweeping. A panel that closes to its strip has no well left
  // to sweep and goes at once.
  useLayoutEffect(() => {
    const sweepNow = sweepNextRef.current && wasFloatingRef.current !== floating;
    sweepNextRef.current = false;
    wasFloatingRef.current = floating;
    if (!sweepNow) return;
    const column = sidePanelElementRef.current;
    const panel = column?.firstElementChild as HTMLElement | null;
    const stream = streamPanelElementRef.current?.firstElementChild as HTMLElement | null;
    const streamBody = stream?.firstElementChild as HTMLElement | null;
    const well = panel?.querySelector<HTMLElement>("[data-side-panel-well]");
    const group = groupElementRef.current;
    if (!column || !panel || !stream || !streamBody || !well || !group) return;
    const edge = column.getBoundingClientRect().left - group.getBoundingClientRect().left;
    if (edge <= 0) return;

    // Inline CSS properties set for the sweep's run only, by property name, and put back after.
    const pinned: Array<[HTMLElement, Record<string, string>]> = [
      ...[...well.children].map((body): [HTMLElement, Record<string, string>] => [
        body as HTMLElement,
        { width: `${well.clientWidth}px`, right: "auto" },
      ]),
      [streamBody, { width: `${streamBody.offsetWidth}px` }],
      // The panel library sets `overflow: auto` inline, which would scroll rather than clip.
      [stream, { overflow: "hidden" }],
    ];
    // Restoring has already put the panel back in its column; it floats over the agent pane, as
    // it does maximized, until the edge gets there.
    if (!floating) pinned.push([panel, { position: "absolute", inset: "0", "z-index": "20" }]);
    const saved = pinned.map(([el, style]) =>
      Object.keys(style).map((name) => [el, name, el.style.getPropertyValue(name)] as const),
    );
    for (const [el, style] of pinned)
      for (const [name, value] of Object.entries(style)) el.style.setProperty(name, value);

    const [from, to] = floating ? [`${edge}px`, "0px"] : ["0px", `${edge}px`];
    const timing = { duration: 260, easing: "cubic-bezier(0.2, 0, 0, 1)" };
    const sweep = panel.animate({ left: [from, to] }, timing);
    // The agent pane is `invisible` while maximized; it stays on screen until the panel covers it.
    const cut = stream.animate(
      floating
        ? { maxWidth: [from, to], visibility: ["visible", "visible"] }
        : { maxWidth: [from, to] },
      timing,
    );

    const settle = () => {
      for (const [el, name, value] of saved.flat()) el.style.setProperty(name, value);
    };
    sweep.finished.then(settle, () => {});
    return () => {
      sweep.cancel();
      cut.cancel();
      settle();
    };
  }, [floating, sidePanelCollapsed, sidePanelElementRef, groupElementRef]);

  // A plan permission arriving from the agent opens the panel on it. Adjusted during
  // render rather than from an effect so the plan is on screen in the same frame the
  // request lands, instead of one frame later. Not over a narrow group's stream, whose own card
  // for the request has a button that opens it.
  const inboundPlanId =
    isPlanPermWithBody && pendingPermission ? pendingPermission.requestId : null;
  const [shownPlanId, setShownPlanId] = useState(inboundPlanId);
  if (shownPlanId !== inboundPlanId) {
    setShownPlanId(inboundPlanId);
    if (inboundPlanId && pendingPermission) {
      setSidePanelPlan({
        requestId: pendingPermission.requestId,
        payload: pendingPermission.payload,
      });
      if (!narrow) setSidePanelCollapsed(false);
    }
  }

  const handleOpenPlanOverlaySplit = useCallback(() => {
    if (!pendingPermission || !isPlanPermWithBody) return;
    setSidePanelPlan({
      requestId: pendingPermission.requestId,
      payload: pendingPermission.payload,
    });
    setCollapsedByUser(false);
  }, [pendingPermission, isPlanPermWithBody, setCollapsedByUser]);

  const handlePlanRespond = useCallback(
    (requestId: string, optionId: string | null) => {
      void handlePermissionRespond(requestId, optionId);
      setSidePanelPlan(null);
    },
    [handlePermissionRespond],
  );

  return {
    sidePanelCollapsed,
    setSidePanelCollapsed: setCollapsedByUser,
    expandAuto,
    sidePanelElementRef,
    sidePanelRef,
    syncCollapsedFromPanel,
    groupElementRef,
    streamPanelElementRef,
    floating,
    narrow,
    sidePanelPlan,
    handleMaximizedChange,
    handleOpenPlanOverlaySplit,
    handlePlanRespond,
  };
}
