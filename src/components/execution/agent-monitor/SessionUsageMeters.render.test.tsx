import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ turns: [] as unknown[] }));
const lifecycle = vi.hoisted(() => ({ usageState: null as unknown }));
vi.mock("@/components/execution/activity/sessionRuntime", () => ({
  subscribeSession: () => () => {},
  getLifecycle: () => lifecycle,
}));
vi.mock("@/services/execution.service", () => ({
  useSessionUsageQuery: () => ({ data: state.turns }),
}));
vi.mock("@/services/acp-auth.service", () => ({
  accountLabel: () => null,
  useAgentAuthInfoQuery: () => ({ data: undefined }),
}));
vi.mock("@/services/settings.service", () => ({
  useAgentAutoResume: () => ({ data: false }),
  useSetAgentAutoResume: () => ({}),
}));

import { SessionUsageMeters } from "./SessionUsageMeters";

const turn = (total_tokens: number) => ({
  model_id: "opus",
  started_at: "2026-10-12T09:00:00Z",
  ended_at: "2026-10-12T09:01:00Z",
  total_tokens,
});

const show = (cumulative?: { totalTokens: number } | null) => {
  lifecycle.usageState = { used: 1, size: 2, cost: null, cumulative };
  return render(
    <SessionUsageMeters
      sessionId="s"
      acpSessionId="a"
      agentId="x"
      connection={{ type: "local" }}
    />,
  );
};

describe("the header's token total", () => {
  beforeEach(() => {
    state.turns = [turn(1000), turn(2000)];
  });

  it("is the agent's own when it reports one, and never the two added up", () => {
    show({ totalTokens: 480_000 });
    expect(screen.getByText("480K")).toBeInTheDocument();
  });

  it("is the recorded turns while the agent reports none", () => {
    show(null);
    expect(screen.getByText("3K")).toBeInTheDocument();
  });

  it("shows before any turn has been recorded", () => {
    state.turns = [];
    show({ totalTokens: 70_000 });
    expect(screen.getByText("70K")).toBeInTheDocument();
  });
});
