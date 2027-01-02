/** A command's output as v2 reports it: the agent runs the command and only shows it. */
export type AgentTerminal = {
  command?: string;
  /** Raw bytes, one per character: a chunk can end in the middle of a UTF-8 sequence. */
  output: string;
  /** Set once the command is over, even when neither value is known. */
  exit?: { exitCode?: number | null; signal?: string | null };
  /** The agent says it can stop this one by itself. */
  canCancel?: boolean;
};

/** A row is where this output is read, so it keeps what a person might scroll through. */
const KEEP_BYTES = 200_000;

type TerminalUpdate = {
  command?: string | null;
  output?: { data?: unknown } | null;
  exitStatus?: AgentTerminal["exit"] | null;
  capabilities?: { cancel?: unknown } | null;
};

/** An omitted field stays as it was, and `null` clears it. */
export function updateTerminal(known: AgentTerminal, update: TerminalUpdate): AgentTerminal {
  return {
    command: update.command === undefined ? known.command : (update.command ?? undefined),
    output: update.output === undefined ? known.output : trim(bytesOf(update.output?.data)),
    exit: update.exitStatus === undefined ? known.exit : (update.exitStatus ?? undefined),
    canCancel:
      update.capabilities === undefined ? known.canCancel : update.capabilities?.cancel != null,
  };
}

export function appendOutput(known: AgentTerminal, data: unknown): AgentTerminal {
  return { ...known, output: trim(known.output + bytesOf(data)) };
}

function bytesOf(base64: unknown): string {
  if (typeof base64 !== "string") return "";
  try {
    return atob(base64);
  } catch {
    return "";
  }
}

/** Cut well below the limit, so that it does not happen again on the next chunk. */
function trim(output: string): string {
  if (output.length <= KEEP_BYTES) return output;
  const from = output.length - KEEP_BYTES / 2;
  return output.slice(output.indexOf("\n", from) + 1 || from);
}

// oxlint-disable-next-line no-control-regex
const ESCAPES = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[@-Z\\^_])/g;

/**
 * The output as plain text: no colours, and only the last state of a line that a progress bar
 * rewrites.
 */
export function terminalText(output: string): string {
  const bytes = Uint8Array.from(output, (c) => c.charCodeAt(0));
  return new TextDecoder()
    .decode(bytes)
    .replace(ESCAPES, "")
    .split("\n")
    .map((line) => line.replace(/\r+$/, ""))
    .map((line) => line.slice(line.lastIndexOf("\r") + 1))
    .join("\n")
    .trimEnd();
}

/** How a command ended, when it did not simply succeed. */
export function exitNote(exit: AgentTerminal["exit"]): string | null {
  if (exit?.signal) return `Stopped by ${exit.signal}`;
  return exit?.exitCode ? `Exit code ${exit.exitCode}` : null;
}
