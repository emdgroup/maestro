import type { ToolCallContent } from "../types";
import { patchFiles } from "./patch";
import type { AgentTerminal } from "./terminal";

type Terminals = Map<string, AgentTerminal>;

/** A terminal's id is unique in its session, and subagents have sessions of their own. */
export const terminalKey = (child: string | undefined, id: unknown) =>
  child ? `${child}/${String(id)}` : String(id);

/** The content of a v2 tool call, as the rows and the permission prompt draw it. */
export function toolCallContent(
  blocks: unknown,
  title: string,
  terminals: Terminals,
  child?: string,
): ToolCallContent[] {
  return (Array.isArray(blocks) ? blocks : []).map((block) => {
    if (block?.type === "diff") {
      return { type: "patch", files: patchFiles(block.changes, block.patch) };
    }
    if (block?.type === "terminal") {
      return terminalContent(terminalKey(child, block.terminalId), title, terminals);
    }
    return block as ToolCallContent;
  });
}

export function terminalContent(id: string, title: string, terminals: Terminals): ToolCallContent {
  const { command, output, exit } = terminals.get(id) ?? { output: "" };
  return {
    type: "terminal",
    terminalId: id,
    output,
    exit,
    command: command?.trim() === title.trim() ? undefined : command,
  };
}
