import { BrandIcon, hasBrandIcon } from "@/components/common/brand-icon/BrandIcon";
import { Label } from "@/ui/label";
import { Button } from "@/ui/button";
import { useState } from "react";
import { Bot, Check, LogIn, LogOut } from "lucide-react";
import type { ConnectionKey, DiscoveredAgent, ProjectConfigRequest } from "@/types/bindings";
import {
  accountLabel,
  useAgentAuthInfoQuery,
  useAgentProtocolQuery,
  useAcpLogoutMutation,
} from "@/services/acp-auth.service";
import { cn } from "@/lib/utils";
import { Spinner } from "@/ui/spinner";
import { AgentAuthModal } from "@/components/common/AgentAuthModal";

interface AgentDefaultsSectionProps {
  defaultAgent: string | null;
  /** Persists immediately, this section has no Save button behind it. */
  onChange: (patch: Partial<ProjectConfigRequest>) => void;
  agents: DiscoveredAgent[];
  agentsLoading: boolean;
  connection: ConnectionKey;
}

interface AgentAuthRowProps {
  agent: DiscoveredAgent;
  isDefault: boolean;
  onSetDefault: () => void;
  connection: ConnectionKey;
}

function AgentAuthRow({ agent, isDefault, onSetDefault, connection }: AgentAuthRowProps) {
  const { data: authInfo } = useAgentAuthInfoQuery(agent.id, connection);
  const { data: acpVersion = 1 } = useAgentProtocolQuery(agent.id, connection, !!authInfo);
  const logout = useAcpLogoutMutation();
  const [signingIn, setSigningIn] = useState(false);

  const isAuthenticated = authInfo?.authenticated ?? false;
  const supportsLogout = authInfo?.supportsLogout ?? false;
  const account = accountLabel(authInfo?.status);
  // A sign-in through Maestro marks the agent signed in before its next report arrives.
  const signedOut = authInfo?.status?.state === "unauthenticated" && !isAuthenticated;

  return (
    <>
      <div
        className={cn(
          "group flex items-center gap-2 py-2 px-3 rounded-xl border transition-colors",
          // The same accent treatment `AgentProfilesSection`'s default profile card uses, so the two
          // cards on this page mark "this is the one in force" the same way.
          isDefault
            ? "cursor-default border-accent/60 bg-accent/5"
            : "cursor-pointer border-foreground/7 bg-background/50 hover:bg-background/84 hover:border-foreground/14",
        )}
        onClick={() => {
          if (!isDefault) onSetDefault();
        }}
      >
        <div className="relative shrink-0">
          {hasBrandIcon(agent.id) ? (
            <BrandIcon slug={agent.id} className="w-5 h-5" />
          ) : agent.icon ? (
            <img
              src={agent.icon}
              className="w-5 h-5 rounded-sm dark:filter-[invert(1)]"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = "none";
              }}
              alt={agent.name}
            />
          ) : (
            <Bot className="w-5 h-5 text-muted-foreground" />
          )}
          {isAuthenticated && (
            <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-success border-2 border-card" />
          )}
        </div>

        <span className="flex-1 min-w-0 flex items-baseline gap-2">
          <span className="text-sm font-medium truncate">{agent.name}</span>
          {account && <span className="text-[11px] text-muted-foreground truncate">{account}</span>}
          {acpVersion >= 2 && (
            <span className="text-[11px] text-muted-foreground shrink-0">ACP v{acpVersion}</span>
          )}
          {signedOut && <span className="text-[11px] text-warning shrink-0">Signed out</span>}
        </span>

        {!isDefault && (
          // Not while a button in the row is hovered: clicking that does not set the default.
          <span className="text-[11px] text-muted-foreground opacity-0 group-hover:opacity-100 group-has-[button:hover]:opacity-0! transition-opacity pointer-events-none">
            Click to set as default
          </span>
        )}

        {isAuthenticated && supportsLogout && (
          <Button
            variant="outline"
            size="sm"
            className="opacity-0 group-hover:opacity-100 h-6 text-[11px] px-2 text-destructive border-destructive/40 hover:bg-destructive/10 hover:border-destructive/70 hover:text-destructive transition-opacity"
            disabled={logout.isPending}
            onClick={(e) => {
              e.stopPropagation();
              logout.mutate({ agentId: agent.id, connection });
            }}
          >
            {logout.isPending ? <Spinner className="size-3" /> : <LogOut className="w-3 h-3" />}
            Logout
          </Button>
        )}

        {/* Only for an agent Maestro has started, which is the only one it knows anything about.
          Always shown when the agent says it is signed out, on hover otherwise, since an agent that
          does not report its sign-in may still need one. */}
        {authInfo && !isAuthenticated && (
          <Button
            variant="outline"
            size="sm"
            className={cn(
              "h-6 text-[11px] px-2",
              signedOut
                ? "text-warning border-warning/50 hover:bg-warning/10 hover:text-warning"
                : "opacity-0 group-hover:opacity-100 transition-opacity",
            )}
            onClick={(e) => {
              e.stopPropagation();
              setSigningIn(true);
            }}
          >
            <LogIn className="w-3 h-3" />
            Sign in
          </Button>
        )}

        {isDefault && <Check className="w-3.5 h-3.5 text-accent shrink-0" />}
      </div>

      {/* Beside the row, not in it: a click in the dialog would bubble to the row through the
        portal and make this agent the default. */}
      {signingIn && (
        <AgentAuthModal
          agentId={agent.id}
          connection={connection}
          open
          onAuthSuccess={() => setSigningIn(false)}
          onClose={() => setSigningIn(false)}
        />
      )}
    </>
  );
}

/**
 * The agents installed on this project's connection, and which one is its default.
 *
 * The list is per connection and the default it sets is per project. They were split apart for a
 * while and it made both worse: picking a default meant crossing to another page to read the list
 * it comes from. The sentence below carries the distinction instead.
 */
export function AgentDefaultsSection({
  defaultAgent,
  onChange,
  agents,
  agentsLoading,
  connection,
}: AgentDefaultsSectionProps) {
  return (
    <div className="settings-section rounded-[14px] p-4 space-y-4">
      <div>
        <h3 className="text-base font-semibold text-foreground flex items-center gap-2">
          <Bot className="w-4 h-4 text-muted-foreground" />
          Agents &amp; sign-in
        </h3>
        <p className="text-xs text-muted-foreground mt-1">
          Agents installed on this project&apos;s connection, and whether you are signed in to each.
          Click one to make it this project&apos;s default.
        </p>
      </div>

      {agentsLoading ? (
        <p className="text-sm text-muted-foreground">Loading agents…</p>
      ) : agents.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No agents found. Install an agent (e.g. Claude Code, Goose) and restart.
        </p>
      ) : (
        <div className="space-y-1.5">
          {agents.map((agent) => (
            <AgentAuthRow
              key={agent.id}
              agent={agent}
              isDefault={defaultAgent === agent.id}
              onSetDefault={() => onChange({ default_agent: agent.id })}
              connection={connection}
            />
          ))}
        </div>
      )}

      {/* Says what the default actually decides, which is more than its name suggests: it is the
          agent every stage falls back to when no profile names one, so on a project with no
          profiles at all it is the agent that runs everything. The empty case used to claim tasks
          would "use the session's own agent" — they have none, and could not start. */}
      <div className="space-y-1">
        <Label className="text-sm font-medium">Default Agent</Label>
        <p className="text-xs text-muted-foreground">
          {defaultAgent
            ? `${agents.find((a) => a.id === defaultAgent)?.name ?? defaultAgent} runs new sessions, and any task stage with no profile of its own.`
            : "No agent is installed on this project's connection, so no task can start here."}
        </p>
      </div>
    </div>
  );
}
