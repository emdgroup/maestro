import { PencilLine } from "lucide-react";
import { Button } from "@/ui/button";
import {
  useRejectSessionTitleMutation,
  useRenameAcpSessionMutation,
} from "@/services/execution.service";
import type { ConnectionKey } from "@/types/bindings";

/**
 * A title the agent suggests for the session, under its header. Styled as the cards the agent's
 * questions come in, but it holds nothing up: the composer stays, and so does the session's status.
 */
export function SuggestedTitleBar({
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
    <div
      role="status"
      className="flex shrink-0 items-center gap-2.5 border-b border-accent/30 bg-gradient-to-br from-accent/20 to-accent/3 px-4 py-2 dark:from-accent/10 dark:to-transparent"
    >
      <div className="flex size-7 shrink-0 items-center justify-center rounded-[7px] border border-accent/30 bg-accent/10">
        <PencilLine className="size-4 text-accent" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-xs text-muted-foreground">The agent suggests a new title</div>
        <div className="truncate text-sm font-semibold" title={title}>
          {title}
        </div>
      </div>
      <Button
        variant="ghost"
        size="sm"
        disabled={busy}
        onClick={() => reject.mutate({ connection, agentId, acpSessionId, title })}
      >
        Keep current
      </Button>
      <Button
        size="sm"
        disabled={busy}
        onClick={() => rename.mutate({ projectId, agentId, acpSessionId, displayName: title })}
      >
        Use title
      </Button>
    </div>
  );
}
