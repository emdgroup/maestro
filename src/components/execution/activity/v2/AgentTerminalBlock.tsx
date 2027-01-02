import { useMemo } from "react";
import { CommandLabel } from "../CommandLabel";
import { exitNote, terminalText, type AgentTerminal } from "./terminal";

/** What a command that a v2 agent runs has printed so far, and how it ended. */
export function AgentTerminalBlock({ output, command, exit }: AgentTerminal) {
  const text = useMemo(() => terminalText(output), [output]);
  const note = exitNote(exit);
  return (
    <div className="space-y-1 text-[11px]">
      {command && <CommandLabel command={command} />}
      {text && (
        <pre className="max-h-64 overflow-y-auto font-mono break-words whitespace-pre-wrap">
          {text}
        </pre>
      )}
      {/* Some agents print it themselves. */}
      {note && !text.includes(note) && <div className="text-muted-foreground">{note}</div>}
    </div>
  );
}
