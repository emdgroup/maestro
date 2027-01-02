import { useEffect, useState } from "react";
import { Activity, Bot, ChevronRight, Square, Terminal, Wrench } from "lucide-react";
import { ToolCallContentBlock } from "@/components/execution/activity/ToolCallContentBlock";
import { AgentTerminalBlock } from "@/components/execution/activity/v2/AgentTerminalBlock";
import type { BackgroundRow } from "@/components/execution/activity/v2/background";
import { useNow } from "@/hooks/useNow";
import { formatElapsedCompact } from "@/lib/format-utils";
import { cn } from "@/lib/utils";
import type { InterruptTarget } from "@/types/bindings";
import { Card } from "./OverviewCard";

/** A stop the agent never answers must not leave the row without its button for good. */
const STOP_TIMEOUT_MS = 10_000;

interface BackgroundCardProps {
  rows: BackgroundRow[];
  /** Absent once the session has ended. */
  onStop?: (target: InterruptTarget) => void;
  onOpenSubagent: (sessionId: string) => void;
}

/** What the agent left running, each with its own Stop: the composer's Stop does not reach it. */
export function BackgroundCard({ rows, onStop, onOpenSubagent }: BackgroundCardProps) {
  const now = useNow(1000);
  return (
    <Card
      available
      icon={<Activity className="w-3.5 h-3.5 text-accent" />}
      iconBg="bg-accent/15"
      label="Background"
      sub="Keeps running when the agent stops"
      badge={String(rows.length)}
      badgeClass="bg-accent/15 text-accent"
    >
      <div className="-mx-1.5 flex flex-col gap-0.5">
        {rows.map((row) => (
          <Row
            key={row.key}
            row={row}
            elapsed={formatElapsedCompact(now - row.since)}
            onStop={onStop}
            onOpenSubagent={onOpenSubagent}
          />
        ))}
      </div>
    </Card>
  );
}

function Row({
  row,
  elapsed,
  onStop,
  onOpenSubagent,
}: { row: BackgroundRow; elapsed: string } & Omit<BackgroundCardProps, "rows">) {
  const { title, target, terminal, call, subagentSessionId } = row;
  const [open, setOpen] = useState(false);
  const [stopping, setStopping] = useState(false);
  useEffect(() => {
    if (!stopping) return;
    const id = setTimeout(() => setStopping(false), STOP_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [stopping]);

  const Icon = terminal ? Terminal : subagentSessionId ? Bot : Wrench;
  const expandable = !!terminal || !!call;
  return (
    <div>
      <div className="flex items-center gap-1.5 rounded-md px-1.5 text-xs text-muted-foreground hover:bg-foreground/7">
        <Icon className="size-3.5 shrink-0" />
        <button
          type="button"
          disabled={!expandable && !subagentSessionId}
          aria-expanded={expandable ? open : undefined}
          onClick={() =>
            subagentSessionId ? onOpenSubagent(subagentSessionId) : setOpen((v) => !v)
          }
          className="flex min-w-0 flex-1 items-center gap-1 py-1 text-left"
        >
          <span className={cn("truncate text-foreground/85", terminal && "font-mono text-[11px]")}>
            {title}
          </span>
          {(expandable || subagentSessionId) && (
            <ChevronRight
              className={cn("size-3 shrink-0 transition-transform", open && "rotate-90")}
            />
          )}
        </button>
        <span className="shrink-0 text-[10px] tabular-nums">
          {stopping ? "Stopping…" : elapsed}
        </span>
        {onStop && target && (
          <button
            type="button"
            aria-label={`Stop ${title}`}
            disabled={stopping}
            onClick={() => {
              setStopping(true);
              onStop(target);
            }}
            className="grid size-5 shrink-0 place-items-center rounded hover:bg-destructive/10 hover:text-destructive disabled:opacity-30"
          >
            <Square className="size-2.5 fill-current" />
          </button>
        )}
      </div>
      {open && expandable && (
        <div className="my-1 ml-3 border-l border-border pl-3 text-muted-foreground">
          {terminal?.output ? (
            <AgentTerminalBlock output={terminal.output} exit={terminal.exit} />
          ) : call?.content.length ? (
            call.content.map((content, i) => <ToolCallContentBlock key={i} content={content} />)
          ) : (
            <p className="text-[11px]">No output yet</p>
          )}
        </div>
      )}
    </div>
  );
}
