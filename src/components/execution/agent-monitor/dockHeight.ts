/** A bot's row in the dock, in pixels. */
export const DOCK_ROW = 48;
/** Room above and below the dock's rows, or the scrolling list cuts off the selected pill's shadow. */
export const DOCK_PAD_TOP = 6;
export const DOCK_PAD = DOCK_PAD_TOP + 10;

/** The height the bots list was given, and how many bots there were at the time. */
export interface DockHeight {
  height: number;
  bots: number;
}

const START: DockHeight = { height: DOCK_ROW * 4 + DOCK_PAD, bots: 4 };

// Per project, since the count of one project says nothing about another's.
const keyOf = (projectId: number) => `maestro.agents.botDock.${projectId}`;

export function readDockHeight(projectId: number): DockHeight {
  const [height, bots] = (localStorage.getItem(keyOf(projectId)) ?? "").split(" ").map(Number);
  return height > 0 && bots > 0 ? { height, bots } : START;
}

export function saveDockHeight(projectId: number, { height, bots }: DockHeight) {
  localStorage.setItem(keyOf(projectId), `${height} ${bots}`);
}

/**
 * The list's `max-height`: a row more for each bot added since the height was set. Growing by
 * itself stops at half the window, which leaves the sessions above their room.
 */
export function dockMaxHeight({ height, bots }: DockHeight, count: number): string {
  const grown = height + Math.max(0, count - bots) * DOCK_ROW;
  return `max(${height}px, min(${grown}px, 50vh))`;
}
