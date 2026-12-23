import { ArrowRight, Check, X } from "lucide-react";
import { Button } from "@/ui/button";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/ui/tooltip";
import {
  useRejectSessionTitleMutation,
  useRenameAcpSessionMutation,
} from "@/services/execution.service";
import type { ConnectionKey } from "@/types/bindings";

/**
 * A title the agent suggests for the session, beside the name it would replace. It holds nothing
 * up: the header keeps its height, the composer stays, and so does the session's status.
 */
export function SuggestedTitle({
  title,
  projectId,
  agentId,
  acpSessionId,
  connection,
}: {
  title: string;
  projectId: number;
  agentId: string;
  acpSessionId: string;
  connection: ConnectionKey;
}) {
  const rename = useRenameAcpSessionMutation();
  const reject = useRejectSessionTitleMutation();
  const busy = rename.isPending || reject.isPending;

  return (
    <div role="status" className="flex min-w-0 flex-1 items-center gap-2">
      <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="sr-only">Suggested title:</span>
      <Tooltip>
        <TooltipTrigger
          render={<span className="min-w-0 truncate text-sm font-medium text-accent" />}
        >
          {title}
        </TooltipTrigger>
        <TooltipContent>Suggested by the agent: {title}</TooltipContent>
      </Tooltip>
      <div className="-my-1 flex shrink-0">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Use title"
                className="text-accent hover:bg-accent/15 hover:text-accent dark:hover:bg-accent/15"
                disabled={busy}
                onClick={() =>
                  rename.mutate({ projectId, agentId, acpSessionId, displayName: title })
                }
              />
            }
          >
            <Check className="size-3.5" />
          </TooltipTrigger>
          <TooltipContent>Use title</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Keep current"
                className="text-muted-foreground"
                disabled={busy}
                onClick={() => reject.mutate({ connection, agentId, acpSessionId, title })}
              />
            }
          >
            <X className="size-3.5" />
          </TooltipTrigger>
          <TooltipContent>Keep current</TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}
