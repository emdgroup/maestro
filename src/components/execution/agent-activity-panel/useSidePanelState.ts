import React, { useState, useEffect, useLayoutEffect, useCallback, useRef } from "react";
import { usePanelRef } from "react-resizable-panels";

// Must match the `minSize` props on the two panels in AgentActivityPanel.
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
   * The panel's last expanded size, in percent, for when expand() cannot restore it. Starts at
   * the panel's `defaultSize` in AgentActivityPanel; only recorded while the group has a width.
   */
  const expandedSizeRef = useRef(40);
  const didMountRef = useRef(false);
  const [maximized, setMaximized] = useState(false);
  const [sidePanelPlan, setSidePanelPlan] = useState<{
    requestId: string;
    payload: Record<string, unknown>;
  } | null>(null);

  // The Panel's own collapse API owns the width. A CSS override would land on the
  // Panel's inner div and leave the outer flex child at its dragged size, so the
  // stream would not reclaim the space. collapse() also remembers that size, which
  // is what expand() restores.
  //
  // Animate only the changes we drive: when the panel is already where the state
  // says, the user dragged it there and a transition would lag behind the pointer.
  // The first-mount collapse is not animated either — it would play a slide on
  // every session open.
  useLayoutEffect(() => {
    const panel = sidePanelRef.current;
    const needsSync = panel != null && panel.isCollapsed() !== sidePanelCollapsed;

    // Both panels animate: their flex-grow values are fractions of the group, and while one moves
    // alone they sum to less than 1 on expand, which leaves a gap the side panel visibly fills.
    const els = [sidePanelElementRef.current, streamPanelElementRef.current];
    if (needsSync && didMountRef.current) {
      for (const el of els) if (el) el.style.transition = "flex-grow 200ms ease";
    }
    didMountRef.current = true;

    if (needsSync) {
      if (sidePanelCollapsed) {
        if (groupElementRef.current?.clientWidth) {
          expandedSizeRef.current = panel.getSize().asPercentage;
        }
        panel.collapse();
      } else {
        panel.expand();
        // ponytail: react-resizable-panels 4.25.1+ overwrites the size expand() restores when the
        // group is resized while the panel is collapsed (the collapsed percentage moves, and it
        // records the old one as the pre-collapse size), so expand() lands back on collapsed.
        // Drop this fallback once the library compares against the previous constraints.
        if (panel.isCollapsed()) {
          panel.resize(`${expandedSizeRef.current}%`);
        }
      }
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
  }, [sidePanelCollapsed, sidePanelRef, setScrollRestoreToken]);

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
    if (currentVerdict() == null) return;
    setSidePanelCollapsed(sidePanelRef.current?.isCollapsed() ?? false);
  }, [sidePanelRef, currentVerdict]);

  // Under the two panels' combined minimum the side panel has to collapse. The
  // opposite rule is not mirrored here: a cached "there is room" flag went stale
  // whenever the group was last measured hidden, so auto-expand asks for the width
  // itself, at the moment it wants to expand.
  useEffect(() => {
    const el = groupElementRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width === 0) return;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      if (widthVerdict(entry.contentRect.width, rem) === "collapse") setSidePanelCollapsed(true);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Collapsing by hand opts out of auto-expand until the user expands by hand again.
  const setCollapsedByUser = useCallback((v: boolean) => {
    manuallyCollapsedRef.current = v;
    setSidePanelCollapsed(v);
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
  const sweepNextRef = useRef(false);

  function handleMaximizedChange(v: boolean) {
    sweepNextRef.current = !document.documentElement.classList.contains("reduce-motion");
    setMaximized(v);
    if (v) setSidePanelCollapsed(false);
  }

  // Runs after the commit, so the layout is already the final one: the panel's column (the
  // outer panel element, which keeps its slot while maximized) says where the edge sweeps from
  // or to, and everything pinned is pinned at the width it ends at. The agent pane is cut off at
  // the edge rather than drawn under the panel, whose tab bar has no surface of its own. Session
  // switches reset `maximized` without sweeping.
  useLayoutEffect(() => {
    if (!sweepNextRef.current) return;
    sweepNextRef.current = false;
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
    if (!maximized) pinned.push([panel, { position: "absolute", inset: "0", "z-index": "20" }]);
    const saved = pinned.map(([el, style]) =>
      Object.keys(style).map((name) => [el, name, el.style.getPropertyValue(name)] as const),
    );
    for (const [el, style] of pinned)
      for (const [name, value] of Object.entries(style)) el.style.setProperty(name, value);

    const [from, to] = maximized ? [`${edge}px`, "0px"] : ["0px", `${edge}px`];
    const timing = { duration: 260, easing: "cubic-bezier(0.2, 0, 0, 1)" };
    const sweep = panel.animate({ left: [from, to] }, timing);
    // The agent pane is `invisible` while maximized; it stays on screen until the panel covers it.
    const cut = stream.animate(
      maximized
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
  }, [maximized, sidePanelElementRef, groupElementRef]);

  // A plan permission arriving from the agent opens the panel on it. Adjusted during
  // render rather than from an effect so the plan is on screen in the same frame the
  // request lands, instead of one frame later.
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
      setSidePanelCollapsed(false);
    }
  }

  const handleOpenPlanOverlaySplit = useCallback(() => {
    if (!pendingPermission || !isPlanPermWithBody) return;
    setSidePanelPlan({
      requestId: pendingPermission.requestId,
      payload: pendingPermission.payload,
    });
    setSidePanelCollapsed(false);
  }, [pendingPermission, isPlanPermWithBody]);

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
    maximized,
    sidePanelPlan,
    handleMaximizedChange,
    handleOpenPlanOverlaySplit,
    handlePlanRespond,
  };
}
