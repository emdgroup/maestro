import { motion } from "framer-motion";
import { Fragment, useEffect } from "react";
import {
  LayoutDashboard,
  Bot,
  BotMessageSquare,
  SquarePlay,
  FileDiff,
  ScrollText,
  Paperclip,
  FileText,
  Terminal,
  ChevronRight,
  Maximize2,
  Minimize2,
  Plus,
  X,
} from "lucide-react";
import { useHorizontalScrollFade } from "@/hooks/useHorizontalScrollFade";
import { cn } from "@/lib/utils";
import { Popover, PopoverTrigger } from "@/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/ui/tooltip";
import type { SidePanelTab, TabKind } from "./useSidePanelTabs";

export const KIND_ICON: Record<TabKind, React.ElementType> = {
  bot: BotMessageSquare,
  overview: LayoutDashboard,
  plan: ScrollText,
  subagents: Bot,
  canvas: SquarePlay,
  review: FileDiff,
  artifacts: Paperclip,
  files: FileText,
  terminal: Terminal,
};

/** Width of a sliver of the neighbouring tab left visible, matching the edge fade. */
const EDGE_PEEK = 48;

/**
 * Scroll `tab` far enough into `strip` that a peek of its neighbour stays visible,
 * so a tab reached at the edge still reads as "there are more tabs this way".
 * A no-op when the tab already sits clear of both edges; `scrollTo` clamps at the ends.
 */
export function scrollTabIntoView(strip: HTMLElement, tab: HTMLElement) {
  const stripBox = strip.getBoundingClientRect();
  const tabBox = tab.getBoundingClientRect();
  const pastLeft = stripBox.left + EDGE_PEEK - tabBox.left;
  const pastRight = tabBox.right - (stripBox.right - EDGE_PEEK);
  const delta = pastLeft > 0 ? -pastLeft : pastRight > 0 ? pastRight : 0;
  if (delta !== 0) strip.scrollTo({ left: strip.scrollLeft + delta, behavior: "smooth" });
}

interface SidePanelTabBarProps {
  tabs: SidePanelTab[];
  activeTabId: string;
  onTabChange: (id: string) => void;
  onTabClose: (id: string) => void;
  onCollapsedChange: (c: boolean) => void;
  onMaximizedChange?: (v: boolean) => void;
  maximized: boolean;
  addTabContent: (side: "bottom" | "left") => React.ReactNode;
  /** Per-tab hover text, keyed by tab id — the open file of a Files tab, whose label is generic. */
  tabTitles?: Readonly<Record<string, string>>;
}

export function SidePanelTabBar({
  tabs,
  activeTabId,
  onTabChange,
  onTabClose,
  onCollapsedChange,
  onMaximizedChange,
  maximized,
  addTabContent,
  tabTitles,
}: SidePanelTabBarProps) {
  const { ref: scrollRef, maskStyle } = useHorizontalScrollFade<HTMLDivElement>(tabs.length);

  useEffect(() => {
    const strip = scrollRef.current;
    const tab = strip?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(activeTabId)}"]`);
    if (strip && tab) scrollTabIntoView(strip, tab);
  }, [activeTabId, scrollRef]);

  return (
    <div className="flex items-center shrink-0 px-2 py-1.5 gap-2">
      {/* Maximized steps back through Restore, unless there is no split to restore to. */}
      {(!maximized || !onMaximizedChange) && (
        <Tooltip>
          <TooltipTrigger
            type="button"
            onClick={() => onCollapsedChange(true)}
            className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-foreground/7 transition-colors shrink-0"
          >
            <ChevronRight className="w-4 h-4" />
          </TooltipTrigger>
          <TooltipContent>Collapse panel</TooltipContent>
        </Tooltip>
      )}
      <div className="flex items-center rounded-xl border border-foreground/10 bg-background/45 p-0.75 gap-1 flex-1 min-w-0">
        <div
          ref={scrollRef}
          style={maskStyle}
          onFocus={(e) => {
            // Keyboard focus lands a tab flush against the edge — re-scroll it with a peek.
            const strip = scrollRef.current;
            const tab = (e.target as HTMLElement).closest<HTMLElement>("[data-tab-id]");
            if (strip && tab) scrollTabIntoView(strip, tab);
          }}
          className="flex items-center gap-1 flex-1 overflow-x-auto scrollbar-none min-w-0"
        >
          {tabs.map(({ id, kind, label, closeable }) => {
            const Icon = KIND_ICON[kind];
            const isActive = activeTabId === id;
            const title = tabTitles?.[id];
            const tab = (
              <button
                type="button"
                data-tab-id={id}
                onClick={() => onTabChange(id)}
                className={cn(
                  "relative flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-[9px] whitespace-nowrap transition-colors shrink-0 z-10",
                  isActive
                    ? "text-accent hover:bg-transparent"
                    : "text-muted-foreground hover:bg-background/50",
                )}
              >
                {isActive && (
                  <motion.span
                    layoutId="side-panel-tab-pill"
                    className="absolute inset-0 rounded-[9px] bg-background shadow-sm"
                    transition={{ type: "spring", stiffness: 400, damping: 35 }}
                  />
                )}
                <span className="relative z-10 flex items-center gap-1.5">
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </span>
                {closeable && (
                  <span
                    role="button"
                    tabIndex={-1}
                    onKeyDown={(e) => e.key === "Enter" && onTabClose(id)}
                    onClick={(e) => {
                      e.stopPropagation();
                      onTabClose(id);
                    }}
                    className={cn(
                      "relative z-10 ml-0.5 w-3.5 h-3.5 flex items-center justify-center rounded hover:bg-foreground/7 transition-colors",
                      isActive ? "opacity-50 hover:opacity-100" : "opacity-20 hover:opacity-60",
                    )}
                  >
                    <X className="w-2.5 h-2.5" />
                  </span>
                )}
              </button>
            );
            // Only tabs whose label does not say what they hold — a Files tab with a file open.
            return title ? (
              <Tooltip key={id}>
                <TooltipTrigger render={tab} />
                <TooltipContent className="max-w-md break-all">{title}</TooltipContent>
              </Tooltip>
            ) : (
              <Fragment key={id}>{tab}</Fragment>
            );
          })}
        </div>
        <Popover>
          <Tooltip>
            <TooltipTrigger
              render={
                <PopoverTrigger className="p-1.5 rounded-[9px] text-muted-foreground hover:text-foreground hover:bg-background/50 transition-colors shrink-0" />
              }
            >
              <Plus className="w-3.5 h-3.5" />
            </TooltipTrigger>
            <TooltipContent>Add tab</TooltipContent>
          </Tooltip>
          {addTabContent("bottom")}
        </Popover>
      </div>
      {onMaximizedChange && (
        <Tooltip>
          <TooltipTrigger
            type="button"
            onClick={() => onMaximizedChange(!maximized)}
            className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-foreground/7 transition-colors shrink-0"
          >
            {maximized ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </TooltipTrigger>
          <TooltipContent>{maximized ? "Restore panel" : "Maximize panel"}</TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}
