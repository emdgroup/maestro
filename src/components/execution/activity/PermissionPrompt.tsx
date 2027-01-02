import { Shield, Pencil, Terminal, Eye, Trash2 } from "lucide-react";
import { Button } from "@/ui/button";
import { DynamicIcon } from "@/ui/dynamic-icon";
import { CommandLabel } from "./CommandLabel";
import { rowIcon } from "./ToolCallTimeline";
import {
  isAllowKind,
  extractOptions,
  extractTitle,
  extractBodyText,
  extractDetailText,
  extractCommandText,
  isPlanPermission,
  isPlanToolCallItem,
  isV2,
  toolCallItemFromPayload,
} from "./permission-prompt-utils";
import { PermissionDetails } from "./v2/PermissionDetails";
import type { PermissionOption } from "./permission-prompt-utils";

export { isAllowKind, extractBodyText, isPlanPermission, isPlanToolCallItem };
export type { PermissionOption };

interface PermissionPromptProps {
  requestId: string;
  payload: Record<string, unknown>;
  onRespond: (requestId: string, optionId: string | null) => void;
}

function LegacyButtons({
  requestId,
  onRespond,
}: {
  requestId: string;
  onRespond: (requestId: string, optionId: string | null) => void;
}) {
  return (
    <div className="flex gap-2">
      <Button variant="ghost" size="sm" onClick={() => onRespond(requestId, null)}>
        Deny
      </Button>
      <Button size="sm" onClick={() => onRespond(requestId, "allow")}>
        Allow
      </Button>
    </div>
  );
}

const TOOL_ICON_MAP: Record<string, React.ElementType> = {
  write_file: Pencil,
  edit_file: Pencil,
  create_file: Pencil,
  execute_command: Terminal,
  bash: Terminal,
  shell: Terminal,
  read_file: Eye,
  delete_file: Trash2,
};

export function PermissionPrompt({ requestId, payload, onRespond }: PermissionPromptProps) {
  const title = extractTitle(payload);
  const v2 = isV2(payload);
  const detailText = v2 ? null : extractDetailText(payload);
  const command = v2 ? null : extractCommandText(payload);
  const options = extractOptions(payload);

  // Same icon the stream row for this call will carry — `rowIcon` keys off kind, the
  // agent's tool name and the `mcp__` prefix, none of which the map below can see.
  // That map is the fallback for a legacy payload that sends `tool` and no `toolCall`.
  const item = toolCallItemFromPayload(payload);
  const toolName = payload.tool as string | undefined;
  const icon = item ? rowIcon(item) : (TOOL_ICON_MAP[toolName ?? ""] ?? Shield);

  // Declining sits to the left of accepting, as it does on the plan card. Agents send their
  // options allow-first, which would otherwise put the rejection under the cursor's landing spot.
  const ordered = options
    ? [...options].sort((a, b) => Number(isAllowKind(a.kind)) - Number(isAllowKind(b.kind)))
    : null;

  return (
    // The sheet around this comes from the slot it renders in — see `AgentBottomBar`.
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center gap-2.5">
        <div className="w-7 h-7 rounded-[7px] bg-accent/10 border border-accent/30 flex items-center justify-center shrink-0">
          <DynamicIcon icon={icon} className="w-4 h-4 text-accent" />
        </div>
        <div className="text-sm font-semibold text-foreground">{title}</div>
      </div>

      {v2 && <PermissionDetails payload={payload} />}

      {/* Tall enough to read a heredoc: 80px cut one off after three lines. */}
      {command && (
        <div className="px-2.5 py-2 bg-muted/50 rounded-md border border-border/50 max-h-[260px] overflow-y-auto">
          <CommandLabel command={command} />
        </div>
      )}

      {detailText && (
        <div className="px-2.5 py-2 bg-muted/50 rounded-md border border-border/50 text-xs text-muted-foreground font-mono break-all whitespace-pre-wrap max-h-[160px] overflow-y-auto">
          {detailText}
        </div>
      )}

      <div className="flex flex-wrap gap-2 justify-end">
        {ordered ? (
          ordered.map((opt) => (
            <Button
              key={opt.optionId}
              variant={isAllowKind(opt.kind) ? "default" : "ghost"}
              size="sm"
              onClick={() => onRespond(requestId, opt.optionId)}
            >
              {opt.name}
            </Button>
          ))
        ) : (
          <LegacyButtons requestId={requestId} onRespond={onRespond} />
        )}
      </div>
    </div>
  );
}
