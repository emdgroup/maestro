import { MarkdownBlock } from "@/components/common/markdown/MarkdownBlock";
import { CommandLabel } from "../CommandLabel";
import { isRenderableContent, ToolCallContentBlock } from "../ToolCallContentBlock";
import {
  extractCommandText,
  extractTitle,
  toolCallItemFromPayload,
} from "../permission-prompt-utils";
import { rowLabel } from "../tool-call-labels";
import { toolCallContent } from "./content";

/**
 * What a v2 permission request is about, below its heading: the agent's explanation, then the
 * command, the changes, or at least the file or call in question.
 */
export function PermissionDetails({ payload }: { payload: Record<string, unknown> }) {
  const description = typeof payload.description === "string" ? payload.description : "";
  const item = toolCallItemFromPayload(payload);
  const command = extractCommandText(payload);
  const content = (item ? toolCallContent(item.content, item.title, new Map()) : []).filter(
    isRenderableContent,
  );
  const label =
    item && !command && content.length === 0 ? (item.meta?.filePath ?? rowLabel(item)) : "";
  return (
    <>
      {description && (
        <div className="max-h-[160px] overflow-y-auto text-xs text-muted-foreground">
          <MarkdownBlock text={description} />
        </div>
      )}
      {command && (
        <div className="px-2.5 py-2 bg-muted/50 rounded-md border border-border/50 max-h-[260px] overflow-y-auto">
          <CommandLabel command={command} />
        </div>
      )}
      {label && !extractTitle(payload).includes(label) && (
        <div className="font-mono text-xs break-all text-muted-foreground">{label}</div>
      )}
      {content.length > 0 && (
        <div className="max-h-[260px] space-y-1.5 overflow-y-auto">
          {content.map((c, i) => (
            <ToolCallContentBlock key={i} content={c} />
          ))}
        </div>
      )}
    </>
  );
}
