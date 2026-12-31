import { describe, it, expect, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AgentDefaultsSection } from "./AgentDefaultsSection";
import type { AgentAuthInfo, DiscoveredAgent } from "@/types/bindings";

let authInfo: Partial<AgentAuthInfo> | null = { authenticated: false, supportsLogout: false };
const askedProtocol = vi.fn();
vi.mock("@/services/acp-auth.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/acp-auth.service")>()),
  useAgentAuthInfoQuery: () => ({ data: authInfo }),
  useAgentProtocolQuery: (agentId: string, _connection: unknown, enabled: boolean) => {
    if (enabled) askedProtocol(agentId);
    return { data: enabled ? (agentId === "claude-acp" ? 2 : 1) : undefined };
  },
  useAcpLogoutMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useAcpAuthenticateMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

const agents = [
  { id: "claude-acp", name: "Claude" },
  { id: "codex", name: "Codex" },
] as DiscoveredAgent[];

function renderSection(props: { defaultAgent?: string | null } = {}) {
  const onChange = vi.fn();
  render(
    <AgentDefaultsSection
      defaultAgent={props.defaultAgent ?? null}
      onChange={onChange}
      agents={agents}
      agentsLoading={false}
      connection={{ type: "local" }}
    />,
  );
  return onChange;
}

describe("AgentDefaultsSection", () => {
  it("persists the default agent as soon as a row is clicked", async () => {
    const onChange = renderSection({ defaultAgent: "claude-acp" });

    await userEvent.click(screen.getByText("Codex"));

    expect(onChange).toHaveBeenCalledWith({ default_agent: "codex" });
  });

  /** Clicking the row that is already the default is not a change, so it must not write. */
  it("does not rewrite the agent that is already the default", async () => {
    const onChange = renderSection({ defaultAgent: "claude-acp" });

    await userEvent.click(screen.getByText("Claude"));

    expect(onChange).not.toHaveBeenCalled();
  });

  /**
   * A default naming an agent that is no longer installed on this connection has no row to
   * mark, so the summary line underneath is the only thing still reporting what is stored,
   * and it is what tasks will go on using.
   */
  it("still names a default agent that is not installed", () => {
    renderSection({ defaultAgent: "goose" });

    expect(screen.getByText(/goose runs new sessions/i)).toBeTruthy();
  });

  /**
   * The summary has to say what the default decides, and what its absence means. It used to
   * claim that without one "tasks use the session's own agent" — they have none, and refused
   * to start, which is how a new project looked broken with the explanation two pages away.
   */
  it("says the default also runs task stages that have no profile", () => {
    renderSection({ defaultAgent: "claude-acp" });

    expect(screen.getByText(/any task stage with no profile of its own/i)).toBeTruthy();
  });

  /**
   * Reachable only when discovery found nothing, since a project with agents installed is given
   * one automatically. So the empty line names that cause rather than a setting to go and change.
   */
  it("blames the missing installation when there is no default", () => {
    renderSection({ defaultAgent: null });

    expect(screen.getByText(/no agent is installed on this project's connection/i)).toBeTruthy();
  });

  /**
   * Agents that answer ACP `auth/status` name the account they use. Only the one in use shows, so
   * an agent with an API key and a subscription configured is not read as signed in to both.
   */
  it("names the account in use, and says when the agent reports a sign-out", () => {
    authInfo = {
      authenticated: true,
      supportsLogout: false,
      status: {
        state: "authenticated",
        accounts: [{ label: "Claude Max", active: true }, { label: "Vertex AI" }],
      },
    };
    renderSection({ defaultAgent: "claude-acp" });
    expect(screen.getAllByText("Claude Max")).toHaveLength(2);
    expect(screen.queryByText("Vertex AI")).toBeNull();
    cleanup();

    authInfo = {
      authenticated: false,
      supportsLogout: false,
      status: { state: "unauthenticated", accounts: [] },
    };
    renderSection({ defaultAgent: "claude-acp" });
    expect(screen.getAllByText("Signed out")).toHaveLength(2);
    authInfo = { authenticated: false, supportsLogout: false };
  });

  /**
   * Sign-in is offered here too, not only when a task asks. The dialog is a portal, so a click in
   * it bubbles through the React tree: inside the row it would make the agent the default.
   */
  /** An agent Maestro has not started has told it nothing, so there is nothing to offer yet. */
  it("offers no sign-in for an agent Maestro has not started", () => {
    authInfo = null;
    renderSection({ defaultAgent: "claude-acp" });

    expect(screen.queryByRole("button", { name: /sign in/i })).toBeNull();
    authInfo = { authenticated: false, supportsLogout: false };
  });

  it("labels only the agents that speak ACP v2", () => {
    renderSection();

    expect(screen.getAllByText("ACP v2")).toHaveLength(1);
    expect(screen.queryByText("ACP v1")).toBeNull();
  });

  /** Asking starts the agent, and `npx` would download one the user never ran. */
  it("does not ask an agent Maestro has not started which version it speaks", () => {
    authInfo = null;
    askedProtocol.mockClear();
    renderSection();

    expect(askedProtocol).not.toHaveBeenCalled();
    expect(screen.queryByText("ACP v2")).toBeNull();
    authInfo = { authenticated: false, supportsLogout: false };
  });

  it("signs in from the row without making the agent the default", async () => {
    authInfo = {
      authenticated: false,
      supportsLogout: false,
      authMethods: [],
      status: { state: "unauthenticated", accounts: [] },
    };
    const onChange = renderSection({ defaultAgent: "claude-acp" });

    await userEvent.click(screen.getAllByRole("button", { name: /sign in/i })[1]);

    expect(screen.getByText("Sign in to codex")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onChange).not.toHaveBeenCalled();
    authInfo = { authenticated: false, supportsLogout: false };
  });
});
