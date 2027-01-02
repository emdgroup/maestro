import type { InterruptTarget } from "@/types/bindings";
import type { ActivityState, ToolCallItem } from "../types";
import { subagentCardId } from "../subagentReducer";
import { terminalKey } from "./content";
import type { AgentTerminal } from "./terminal";

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** One entry of the agent's list: an id, whose record the window already has. */
export type BackgroundEntry = {
  type: string;
  id: string;
  /** When this window first saw it listed. ACP does not say when the work began. */
  since: number;
};

const ID_FIELD: Record<string, string> = {
  terminal: "terminalId",
  tool_call: "toolCallId",
  subagent: "sessionId",
};

/** The agent's list is complete each time, so it replaces the last one. */
export function backgroundEntries(
  listed: unknown,
  known: BackgroundEntry[] | null,
): BackgroundEntry[] {
  return (Array.isArray(listed) ? listed : []).filter(isRecord).map((item, i) => {
    const type = String(item.type);
    // An entry of a later version still counts as work, though nothing says what it is.
    const id = String(item[ID_FIELD[type]] ?? `${type}-${i}`);
    return known?.find((e) => e.type === type && e.id === id) ?? { type, id, since: Date.now() };
  });
}

/** Whether a call goes on after the turn: it is listed itself, or a command it shows is. */
export function isInBackground(state: ActivityState, tc: ToolCallItem): boolean {
  return (state.background ?? []).some(
    ({ type, id }) =>
      (type === "tool_call" && tc.toolCallId === id) ||
      (type === "terminal" &&
        tc.content.some(
          (c) => c.type === "terminal" && c.terminalId === terminalKey(undefined, id),
        )),
  );
}

export type BackgroundRow = {
  key: string;
  since: number;
  title: string;
  /** What to ask the agent to stop, when it says this can be stopped. */
  target: InterruptTarget | null;
  terminal?: AgentTerminal;
  call?: ToolCallItem;
  subagentSessionId?: string;
};

export function backgroundRows(
  state: Pick<ActivityState, "background" | "agentTerminals" | "toolCallMap">,
): BackgroundRow[] {
  return (state.background ?? []).map(({ type, id, since }) => {
    const row = { key: `${type}/${id}`, since };
    if (type === "terminal") {
      const key = terminalKey(undefined, id);
      const terminal = state.agentTerminals.get(key);
      const shows = (tc: ToolCallItem) =>
        tc.content.some((c) => c.type === "terminal" && c.terminalId === key);
      const title =
        terminal?.command || [...state.toolCallMap.values()].find(shows)?.title || "Command";
      const target = terminal?.canCancel ? { Terminal: id } : null;
      return { ...row, title, target, terminal: terminal ?? { output: "" } };
    }
    if (type === "tool_call") {
      const call = state.toolCallMap.get(id);
      const capabilities = call?.source?.capabilities;
      const canCancel = isRecord(capabilities) && capabilities.cancel != null;
      return {
        ...row,
        title: call?.title ?? "Tool call",
        target: canCancel ? { ToolCall: id } : null,
        call,
      };
    }
    if (type === "subagent") {
      const card = state.toolCallMap.get(subagentCardId(id));
      const target = card?.meta?.subagent?.canCancel ? { Subagent: id } : null;
      return { ...row, title: card?.title ?? "Subagent", target, subagentSessionId: id };
    }
    return { ...row, title: "Background work", target: null };
  });
}
