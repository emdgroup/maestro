import type { ElementType } from "react";
import { ShieldCheck, ShieldEllipsis, ShieldAlert, ShieldOff } from "lucide-react";
import type {
  ToolCallContent,
  ToolCallItem,
  ToolCallLocation,
} from "@/components/execution/activity/types";
import { isTerminalKind, rowLabel } from "@/components/execution/activity/tool-call-labels";
import { extractAgentMeta } from "@/components/execution/activity/agentMeta";

export interface PermissionOption {
  optionId: string;
  name: string;
  kind: "allow_once" | "allow_always" | "reject_once" | "reject_always" | string;
}

/**
 * What an accept option means, for the ones we recognise. The agent sends the name, so this only
 * adds an icon, a gloss and a running order — and `getAcceptMeta` falls back for an id we have
 * never seen, which is what lets a harness other than Claude Code send its own option set.
 */
type AcceptMeta = { icon: ElementType; description: string; order: number };

const OPTION_META: Record<string, AcceptMeta> = {
  default: { icon: ShieldCheck, description: "Approve each tool use", order: 0 },
  acceptEdits: { icon: ShieldEllipsis, description: "File ops auto-approved", order: 1 },
  auto: { icon: ShieldAlert, description: "All tools, full session", order: 2 },
  bypassPermissions: { icon: ShieldOff, description: "No safety checks", order: 3 },
};

export function getAcceptMeta(option: PermissionOption): AcceptMeta {
  return OPTION_META[option.optionId] ?? { icon: ShieldCheck, description: "", order: 99 };
}

export function isBypassOption(optionId: string): boolean {
  return optionId === "bypassPermissions";
}

/**
 * The options split into the two things a card does with them: the accepts, in the order they
 * should be offered, and the single option that declines. An agent may send several rejects — the
 * first is the one taken, because a card has one decline button and answering `null` instead would
 * report the turn as cancelled rather than as a decision.
 */
export function splitPermissionOptions(options: PermissionOption[] | null): {
  acceptOptions: PermissionOption[];
  rejectOption: PermissionOption | null;
} {
  if (!options) return { acceptOptions: [], rejectOption: null };
  return {
    acceptOptions: options
      .filter((o) => isAllowKind(o.kind))
      .sort((a, b) => getAcceptMeta(a).order - getAcceptMeta(b).order),
    rejectOption: options.find((o) => !isAllowKind(o.kind)) ?? null,
  };
}

export function extractPlanToolCallId(payload: Record<string, unknown>): string | null {
  const toolCall = payload.toolCall as Record<string, unknown> | undefined;
  return typeof toolCall?.toolCallId === "string" ? (toolCall.toolCallId as string) : null;
}

export function extractBodyTextFromToolCallItem(item: ToolCallItem): string | null {
  if (typeof item.rawInput?.plan === "string" && (item.rawInput.plan as string).length > 0) {
    return item.rawInput.plan as string;
  }
  const texts = item.content.flatMap((c) =>
    c.type === "content" && c.content.type === "text" ? [c.content.text] : [],
  );
  return texts.length > 0 ? texts.join("\n\n") : null;
}

export function isAllowKind(kind: string): boolean {
  return kind === "allow_once" || kind === "allow_always";
}

export function isV2(payload: Record<string, unknown>): boolean {
  return payload.protocolVersion === 2;
}

export function extractOptions(payload: Record<string, unknown>): PermissionOption[] | null {
  const opts = payload.options;
  if (!Array.isArray(opts) || opts.length === 0) return null;
  return opts as PermissionOption[];
}

/**
 * The payload's `toolCall` is an ACP ToolCallUpdate — the same object the stream
 * renders a row from. Rebuilding a `ToolCallItem` out of it lets the card reuse
 * `rowLabel` and `rowIcon` rather than keep a second, worse copy of that logic.
 */
export function toolCallItemFromPayload(payload: Record<string, unknown>): ToolCallItem | null {
  const toolCall = payload.toolCall;
  if (toolCall == null || typeof toolCall !== "object" || Array.isArray(toolCall)) return null;
  const tc = toolCall as Record<string, unknown>;
  return {
    toolCallId: typeof tc.toolCallId === "string" ? tc.toolCallId : "",
    title: typeof tc.title === "string" ? tc.title : "",
    kind: typeof tc.kind === "string" ? tc.kind : "other",
    // Nothing has run yet — this prompt is what it is waiting on.
    status: "pending",
    content: Array.isArray(tc.content) ? (tc.content as ToolCallContent[]) : [],
    locations: Array.isArray(tc.locations) ? (tc.locations as ToolCallLocation[]) : [],
    rawInput: tc.rawInput as Record<string, unknown> | undefined,
    meta: extractAgentMeta(tc),
  };
}

/**
 * The heading the stream row would use for the same call: the agent's own
 * description of a shell command, whose ACP title is the command line and is
 * unreadable as a heading. Falls back to the title, so an agent that sends no
 * description is no worse off than before.
 */
export function extractTitle(payload: Record<string, unknown>): string {
  const item = toolCallItemFromPayload(payload);
  // A v2 request asks in its own words, unless it only repeats the title of its tool call.
  if (isV2(payload) && typeof payload.title === "string" && payload.title !== item?.title) {
    return payload.title;
  }
  const label = item ? rowLabel(item) : "";
  if (label) return label;
  const tool = payload.tool as string | undefined;
  if (!tool) return "Action";
  const map: Record<string, string> = {
    write_file: "Write file",
    read_file: "Read file",
    execute_command: "Run command",
    bash: "Run command",
    shell: "Run command",
    edit_file: "Edit file",
    delete_file: "Delete file",
    create_file: "Create file",
  };
  return map[tool] ?? tool;
}

export function extractBodyText(payload: Record<string, unknown>): string | null {
  const toolCall = payload.toolCall as Record<string, unknown> | undefined;

  // ExitPlanMode sends plan text in rawInput.plan
  const rawInput = toolCall?.rawInput as Record<string, unknown> | undefined;
  if (typeof rawInput?.plan === "string" && (rawInput.plan as string).length > 0) {
    return rawInput.plan as string;
  }

  const content = toolCall?.content as Array<Record<string, unknown>> | undefined;
  if (!content) return null;
  const texts: string[] = [];
  for (const c of content) {
    // Direct text block (legacy/simplified format)
    if (c.type === "text" && typeof c.text === "string") {
      texts.push(c.text as string);
    }
    // ACP ToolCallContent::Content format: {type:"content", content:{type:"text", text:"..."}}
    if (c.type === "content") {
      const inner = c.content as Record<string, unknown> | undefined;
      if (inner?.type === "text" && typeof inner.text === "string") {
        texts.push(inner.text as string);
      }
    }
  }
  return texts.length > 0 ? texts.join("\n\n") : null;
}

/**
 * The command a shell prompt is deciding on, for the card to show below the
 * heading. Null when the heading *is* the command, so the card never prints the
 * same string twice — the rule `labelBecomesCommand` applies to a stream row.
 */
export function extractCommandText(payload: Record<string, unknown>): string | null {
  const item = toolCallItemFromPayload(payload);
  if (!item || !isTerminalKind(item.kind)) return null;
  if (isV2(payload)) {
    // The title is for reading and may be shortened, so the command as it will run comes first.
    const command = item.rawInput?.command;
    const text = typeof command === "string" ? command : item.title;
    return text && text !== extractTitle(payload) ? text : null;
  }
  return item.meta?.description && item.title ? item.title : null;
}

/**
 * The body text, or null when it only repeats the heading or the command. A
 * shell call's `toolCall.content` is often the same description the heading
 * uses, which the card was printing a second time below the command.
 */
export function extractDetailText(payload: Record<string, unknown>): string | null {
  const body = extractBodyText(payload);
  if (!body) return null;
  const shown = [extractTitle(payload), extractCommandText(payload)];
  const normalize = (text: string) => text.trim().replace(/\s+/g, " ");
  return shown.some((text) => text && normalize(text) === normalize(body)) ? null : body;
}

export function isPlanPermission(payload: Record<string, unknown>): boolean {
  const toolCall = payload.toolCall as ToolCallItem | undefined;
  return !!toolCall && isPlanToolCallItem(toolCall);
}

export function isPlanToolCallItem(tc: ToolCallItem): boolean {
  return tc.kind === "switch_mode";
}
