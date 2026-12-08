import { ArrowRight, History, Plus } from "lucide-react";
import { BrandIcon, hasBrandIcon } from "@/components/common/brand-icon/BrandIcon";
import { formatTimeAgoCompact } from "@/lib/format-utils";
import { Button } from "@/ui/button";
import { Kbd } from "@/ui/kbd";
import { getShortcutById } from "@/shortcuts/registry";
import { useSessionListQuery } from "@/services/execution.service";
import { useProjectSettings } from "@/services/project.service";
import type { ConnectionKey, DiscoveredAgent, SessionListEntryDto } from "@/types/bindings";

const RECENT_COUNT = 3;

interface AgentsEmptyStateProps {
  agents: DiscoveredAgent[];
  projectId: number;
  repoPath: string;
  connection: ConnectionKey;
  onNewSession: () => void;
  onOpenHistory: () => void;
  onResume: (agentId: string, entry: SessionListEntryDto) => void;
}

/** What the Agents tab shows while the project has no session open. */
export function AgentsEmptyState({
  agents,
  projectId,
  repoPath,
  connection,
  onNewSession,
  onOpenHistory,
  onResume,
}: AgentsEmptyStateProps) {
  const { data: projectSettings } = useProjectSettings(projectId);
  const agent = agents.find((a) => a.id === projectSettings?.default_agent) ?? agents[0] ?? null;
  const { data } = useSessionListQuery(agent?.id ?? null, repoPath, connection, projectId);
  const recent = [...(data?.sessions ?? [])]
    .sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""))
    .slice(0, RECENT_COUNT);

  return (
    <div className="relative flex flex-1 items-center justify-center overflow-y-auto p-8">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(520px_280px_at_50%_32%,color-mix(in_oklab,var(--accent)_8%,transparent),transparent_70%)]"
      />
      <div className="relative flex w-full max-w-md flex-col items-center text-center">
        <Illustration />
        <h2 className="mt-5 text-lg font-semibold tracking-tight text-foreground">
          No agents running
        </h2>
        <p className="mt-1.5 max-w-xs text-sm text-muted-foreground">
          Start a session to work with an agent in this project, or pick up where you left off.
        </p>
        <div className="mt-5 flex gap-2">
          <Button size="sm" className="h-8 gap-1.5 rounded-xl px-4 text-xs" onClick={onNewSession}>
            <Plus className="size-3.5" />
            New session
            <ShortcutKbd id="agents-new" />
          </Button>
          {agents.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="home-pane h-8 gap-1.5 rounded-xl px-3.5 text-xs font-medium"
              onClick={onOpenHistory}
            >
              <History className="size-3.5" />
              Browse history
              <ShortcutKbd id="agents-history" />
            </Button>
          )}
        </div>

        {agent && recent.length > 0 && (
          <div className="mt-9 w-full text-left">
            <div className="flex items-baseline justify-between px-1 pb-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Recent with {agent.name}
              </span>
              <button
                type="button"
                onClick={onOpenHistory}
                className="text-xs font-medium text-primary hover:underline"
              >
                See all
              </button>
            </div>
            <div className="flex flex-col gap-1.5">
              {recent.map((entry) => (
                <button
                  key={entry.session_id}
                  type="button"
                  onClick={() => onResume(agent.id, entry)}
                  className="home-pane group flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left"
                >
                  <AgentIcon agent={agent} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-foreground">
                      {entry.title || entry.session_id}
                    </span>
                    {entry.folder != null && (
                      <span className="block truncate text-[11.5px] text-muted-foreground">
                        {entry.folder || "Project root"}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-[11.5px] text-muted-foreground group-hover:hidden">
                    {entry.updated_at ? formatTimeAgoCompact(entry.updated_at) : ""}
                  </span>
                  <span className="hidden shrink-0 items-center gap-1 text-[11.5px] text-primary group-hover:flex">
                    Resume
                    <ArrowRight className="size-3" />
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ShortcutKbd({ id }: { id: string }) {
  const label = getShortcutById(id)?.label;
  if (!label) return null;
  return <Kbd className="ml-1 h-4 bg-current/15 px-1 text-[10px] text-inherit">{label}</Kbd>;
}

function AgentIcon({ agent }: { agent: DiscoveredAgent }) {
  return (
    <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-foreground/5">
      {hasBrandIcon(agent.id) ? (
        <BrandIcon slug={agent.id} className="size-4" />
      ) : agent.icon ? (
        <img src={agent.icon} alt="" className="size-4 rounded-sm dark:[filter:invert(1)]" />
      ) : null}
    </span>
  );
}

/** Two conversation bubbles: the prompt, and the agent's answer in the accent colour. */
function Illustration() {
  return (
    <svg width="132" height="96" viewBox="0 0 132 96" fill="none" aria-hidden>
      <ellipse cx="66" cy="88" rx="46" ry="5" className="fill-primary/10" />
      <rect x="8" y="10" width="72" height="34" rx="12" className="fill-card stroke-border" />
      <rect x="20" y="21" width="40" height="5" rx="2.5" className="fill-muted-foreground/30" />
      <rect x="20" y="30" width="28" height="5" rx="2.5" className="fill-muted-foreground/20" />
      <rect x="46" y="46" width="78" height="34" rx="12" className="fill-primary" />
      <rect x="58" y="57" width="46" height="5" rx="2.5" className="fill-primary-foreground/85" />
      <rect x="58" y="66" width="30" height="5" rx="2.5" className="fill-primary-foreground/55" />
      <circle cx="112" cy="18" r="3" className="fill-primary/60" />
      <circle cx="120" cy="30" r="2" className="fill-primary/40" />
      <circle cx="14" cy="62" r="2.5" className="fill-primary/40" />
    </svg>
  );
}
