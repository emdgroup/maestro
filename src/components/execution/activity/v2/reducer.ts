import type { ActivityItem, ActivityState, ToolCallItem } from "../types";
import { extractAgentMeta } from "../agentMeta";
import {
  extractPlanTitle,
  finalizeStreaming,
  hidesToolCall,
  replaceToolCall,
} from "../reducerUtils";
import { childCallId, ensureCard, replaceCard, withReport } from "../subagentReducer";
import { backgroundEntries } from "./background";
import { terminalContent, terminalKey, toolCallContent } from "./content";
import { countLines } from "./patch";
import { appendOutput, updateTerminal, type AgentTerminal } from "./terminal";

/*
  The updates ACP v2 has and v1 does not. In v1 a stream is appended to, and what a chunk belongs to
  is read off its place in it. In v2 messages, tool calls and terminals are records with an id, and
  an update patches one: a field it omits stays, `null` clears it, and a value replaces it. The first
  update about an id makes the record. So there is no frame for "a new tool call", and a message can
  be rewritten after it was streamed.

  Everything else, plans, usage, notices, compactions, options, is the same in both versions and goes
  on to the shared reducers. The daemon marks v2's updates with `protocolVersion`.
*/

type Raw = Record<string, unknown>;

/** Returns null for an update that is the same in both versions. */
export function applyV2Event(state: ActivityState, raw: Raw): ActivityState | null {
  if (raw.protocolVersion !== 2) return null;
  const child = str(raw.childSessionId);
  switch (raw.sessionUpdate) {
    case "user_message":
    case "user_message_chunk":
      return child ? state : applyMessage(state, "userMessage", raw);
    case "agent_thought":
    case "agent_thought_chunk":
      return child ? state : applyMessage(state, "thinking", raw);
    case "agent_message":
    case "agent_message_chunk":
      return child ? applyReport(state, child, raw) : applyMessage(state, "message", raw);
    case "tool_call_update":
      return applyToolCall(state, child, raw);
    case "tool_call_content_chunk": {
      const known = state.toolCallMap.get(callId(child, raw))?.source?.content;
      const content = [...list(known), raw.content];
      return applyToolCall(state, child, { toolCallId: raw.toolCallId, content });
    }
    case "terminal_update":
      return applyTerminal(state, child, raw, (known) => updateTerminal(known, raw));
    case "terminal_output_chunk":
      return applyTerminal(state, child, raw, (known) => appendOutput(known, raw.data));
    case "background_update":
      return { ...state, background: backgroundEntries(raw.background, state.background) };
    default:
      return null;
  }
}

type TextItem = Extract<ActivityItem, { type: "message" | "thinking" | "userMessage" }>;

/**
 * Creates, extends or rewrites the message an update is about. It stays where it first appeared,
 * since an agent may stream several at once. One with no text is not shown: agents open a replayed
 * message empty and then fill it, and take one back by emptying it.
 */
function applyMessage(state: ActivityState, type: TextItem["type"], raw: Raw): ActivityState {
  const isChunk = !Array.isArray(raw.content) && raw.content != null;
  if (raw.content === undefined) return state;
  const messageId = str(raw.messageId);
  let at = state.items.length - 1;
  while (at >= 0 && !isMessage(state.items[at], type, messageId)) at--;
  const known = at < 0 ? undefined : (state.items[at] as TextItem);

  const before = isChunk ? known : undefined;
  const added = isChunk ? [raw.content] : list(raw.content);
  const entry =
    type === "userMessage"
      ? userMessage(known, before, added, messageId)
      : agentText(type, known, before, added, messageId, isChunk);
  if (!entry) {
    return known ? { ...state, items: state.items.filter((_, i) => i !== at) } : state;
  }
  if (known) {
    return { ...state, items: [...state.items.slice(0, at), entry, ...state.items.slice(at + 1)] };
  }
  const next = { ...state, items: [...finalizeStreaming(state.items), entry] };
  return type === "userMessage" ? { ...next, lastUserMessageId: entry.item.id } : next;
}

function isMessage(entry: ActivityItem, type: TextItem["type"], messageId?: string): boolean {
  return entry.type === type && (entry as TextItem).item.messageId === messageId;
}

function agentText(
  type: "message" | "thinking",
  known: TextItem | undefined,
  before: TextItem | undefined,
  added: unknown[],
  messageId: string | undefined,
  isStreaming: boolean,
): TextItem | null {
  const text = ((before?.item as { text?: string })?.text ?? "") + textOf(added);
  if (!text) return null;
  const item = {
    ...(known?.item ?? { id: `${type}-${crypto.randomUUID()}`, messageId, sentAt: Date.now() }),
    text,
    isStreaming,
  };
  return { type, item } as TextItem;
}

function userMessage(
  known: TextItem | undefined,
  before: TextItem | undefined,
  added: unknown[],
  messageId: string | undefined,
): TextItem | null {
  const blocks = [...((before?.item as { blocks?: unknown[] })?.blocks ?? []), ...added];
  const isText = blocks.every((block) => obj(block)?.type === "text");
  // `parseUserContent` reads either: plain text, or the blocks as JSON.
  const content = isText ? textOf(blocks) : JSON.stringify(blocks);
  if (!content) return null;
  const item = {
    ...(known?.item ?? { id: `user-${crypto.randomUUID()}`, messageId, sentAt: Date.now() }),
    content,
    blocks,
  };
  return { type: "userMessage", item } as TextItem;
}

/** What a subagent says is its report, which its card shows. */
function applyReport(state: ActivityState, child: string, raw: Raw): ActivityState {
  if (raw.content === undefined) return state;
  const [next, card] = ensureCard(state, child, undefined);
  const isChunk = !Array.isArray(raw.content) && raw.content !== null;
  const text = textOf(isChunk ? [raw.content] : list(raw.content));
  return replaceCard(next, { ...card, content: withReport(card, text, isChunk) });
}

const callId = (child: string | undefined, raw: Raw) =>
  child ? childCallId(child, String(raw.toolCallId)) : String(raw.toolCallId);

function applyToolCall(state: ActivityState, child: string | undefined, raw: Raw): ActivityState {
  const id = callId(child, raw);
  const known = state.toolCallMap.get(id);
  const tc = buildToolCall(state, child, id, known, patched(known?.source ?? {}, raw));
  if (child) return applyChildCall(state, child, known, tc);
  const planTitle = extractPlanTitle(tc) ?? state.planTitle;
  if (known) return { ...replaceToolCall(state, tc), planTitle };
  const toolCallMap = new Map(state.toolCallMap).set(id, tc);
  const items = finalizeStreaming(state.items);
  return {
    ...state,
    planTitle,
    toolCallMap,
    items: hidesToolCall(tc) ? items : [...items, { type: "toolCall", item: tc }],
  };
}

function applyChildCall(
  state: ActivityState,
  child: string,
  known: ToolCallItem | undefined,
  tc: ToolCallItem,
): ActivityState {
  const [next, card] = ensureCard(state, child, undefined);
  const toolCallMap = new Map(next.toolCallMap);
  toolCallMap.set(tc.toolCallId, { ...tc, parentToolCallId: card.toolCallId });
  const ids = card.childToolCallIds ?? [];
  const childToolCallIds = known ? ids : [...ids, tc.toolCallId];
  // A new card object, so the rows drawing it see the change.
  return replaceCard({ ...next, toolCallMap }, { ...card, childToolCallIds });
}

/** `_meta` is patched key by key, and every other field as a whole. */
function patched(source: Raw, update: Raw): Raw {
  const next = { ...source };
  for (const [field, value] of Object.entries(update)) {
    if (field === "sessionUpdate" || field === "protocolVersion" || field === "childSessionId") {
      continue;
    }
    if (value === null) delete next[field];
    else if (field === "_meta") next._meta = patched(obj(next._meta) ?? {}, obj(value) ?? {});
    else if (value !== undefined) next[field] = value;
  }
  // Only read when there is no content, and as large as a whole file.
  if (list(next.content).length > 0) delete next.rawOutput;
  return next;
}

const STATUS: Record<string, ToolCallItem["status"]> = {
  pending: "pending",
  in_progress: "in_progress",
  paused: "paused",
  completed: "completed",
  failed: "error",
  cancelled: "interrupted",
};

function buildToolCall(
  state: ActivityState,
  child: string | undefined,
  toolCallId: string,
  known: ToolCallItem | undefined,
  source: Raw,
): ToolCallItem {
  const title = str(source.title) ?? str(source.name) ?? "Tool call";
  const content = toolCallContent(source.content, title, state.agentTerminals, child);
  const meta = extractAgentMeta(source);
  const { added, removed } = countLines(
    content.flatMap((c) => (c.type === "patch" ? c.files : [])),
  );
  if (added || removed) {
    meta.linesAdded = added;
    meta.linesRemoved = removed;
  }
  return {
    ...known,
    toolCallId,
    title,
    kind: str(source.kind) ?? "other",
    // A status from a later version of the protocol is a call still under way.
    status: STATUS[str(source.status) ?? "pending"] ?? "in_progress",
    content,
    locations: list(source.locations) as ToolCallItem["locations"],
    rawInput: obj(source.rawInput),
    meta,
    source,
  };
}

/** A terminal is its own record, and the calls that show it get a copy so that their rows redraw. */
function applyTerminal(
  state: ActivityState,
  child: string | undefined,
  raw: Raw,
  change: (known: AgentTerminal) => AgentTerminal,
): ActivityState {
  const id = terminalKey(child, raw.terminalId);
  const terminal = change(state.agentTerminals.get(id) ?? { output: "" });
  const agentTerminals = new Map(state.agentTerminals).set(id, terminal);
  let next: ActivityState = { ...state, agentTerminals };
  const shows = (c: ToolCallItem["content"][number]) =>
    c.type === "terminal" && c.terminalId === id;
  for (const tc of state.toolCallMap.values()) {
    if (!tc.content.some(shows)) continue;
    const content = tc.content.map((c) =>
      shows(c) ? terminalContent(id, tc.title, agentTerminals) : c,
    );
    next = replaceCard(next, { ...tc, content });
  }
  return next;
}

// ponytail: an image or a link in a message is left out. Draw them when an agent sends one.
function textOf(blocks: unknown[]): string {
  return blocks.map((block) => str(obj(block)?.text) ?? "").join("");
}

const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown) =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : undefined;
