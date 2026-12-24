import { describe, it, expect, vi } from "vitest";
import { createElement, type ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider, partialMatchKey } from "@tanstack/react-query";
import { useAnnotationStore } from "@/store/annotationStore";

const api = vi.hoisted(() => ({
  cancelAcpSession: vi.fn(async () => {}),
  getAgentOptions: vi.fn(),
  spawnAcpSession: vi.fn(),
}));
vi.mock("@/lib/tauri-utils", () => ({ api }));

import {
  executionQueryKeys,
  useAgentConfigQuery,
  useCancelActiveSessionMutation,
} from "./execution.service";

describe("useAgentConfigQuery", () => {
  const options = {
    models: {
      current_model_id: "opus",
      available_models: [
        { model_id: "opus", name: "Opus" },
        { model_id: "haiku", name: "Haiku" },
      ],
    },
    modes: { current_mode_id: "plan", available_modes: [{ mode_id: "plan", name: "Plan" }] },
    config_options: [
      {
        id: "effort",
        name: "Effort",
        category: "thought_level",
        type: "select",
        currentValue: "high",
        options: [{ value: "high", name: "High" }],
      },
    ],
  };
  const read = async (answer: object | null, model: string | null) => {
    api.getAgentOptions.mockReset().mockResolvedValue(answer);
    // Stops the fallback at its first step: these tests only ask whether it was taken.
    api.spawnAcpSession.mockReset().mockRejectedValue(new Error("no session"));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(
      () => useAgentConfigQuery("claude", "/repo", 1, { type: "local" }, model, true),
      {
        wrapper: ({ children }: { children: ReactNode }) =>
          createElement(QueryClientProvider, { client }, children),
      },
    );
    await vi.waitFor(() => expect(result.current.isFetching).toBe(false));
    return result.current;
  };

  it("takes the agent's answer without opening a session", async () => {
    for (const model of [null, "opus", "not-offered"]) {
      const { data } = await read(options, model);
      expect(data?.models).toHaveLength(2);
      expect(data?.default_model_id).toBe("opus");
      expect(data?.modes).toEqual([{ mode_id: "plan", name: "Plan" }]);
      expect(data?.effort).toEqual({
        option_id: "effort",
        values: [{ value: "high", name: "High" }],
        default_value: "high",
      });
      expect(api.spawnAcpSession).not.toHaveBeenCalled();
    }
  });

  it("opens a session for another model's effort, and for an agent that cannot answer", async () => {
    await read(options, "haiku");
    expect(api.spawnAcpSession).toHaveBeenCalled();
    await read(null, null);
    expect(api.spawnAcpSession).toHaveBeenCalled();
  });
});

describe("executionQueryKeys.agentConfig", () => {
  /**
   * The model belongs in the key because the answer depends on it: effort is a per-model setting,
   * so a probe answered against the agent's default model reports the wrong effort list for every
   * profile that named another one. Without this the cache would hand that wrong list back for
   * ever, since the query is `staleTime: Infinity`.
   */
  it("separates two models of the same agent", () => {
    const a = executionQueryKeys.agentConfig("codex", "/repo", { type: "local" }, "gpt-5-codex");
    const b = executionQueryKeys.agentConfig("codex", "/repo", { type: "local" }, "gpt-5-mini");

    expect(a).not.toEqual(b);
  });

  /** Same agent, same cwd, same model is one probe — four profiles must not spawn four sessions. */
  it("is stable for the same agent, directory and model", () => {
    expect(
      executionQueryKeys.agentConfig("codex", "/repo", { type: "local" }, "gpt-5-codex"),
    ).toEqual(executionQueryKeys.agentConfig("codex", "/repo", { type: "local" }, "gpt-5-codex"));
  });

  /** "No model chosen" is its own entry, not a wildcard sharing whichever model probed last. */
  it("gives an unset model a key of its own", () => {
    expect(executionQueryKeys.agentConfig("codex", "/repo", { type: "local" }, "")).not.toEqual(
      executionQueryKeys.agentConfig("codex", "/repo", { type: "local" }, "gpt-5-codex"),
    );
  });
});

describe("executionQueryKeys.sessionListsOf", () => {
  /** What renaming a session refetches: that agent's history everywhere, nobody else's. */
  it("reaches the agent's lists in every directory and no other agent's", () => {
    const prefix = executionQueryKeys.sessionListsOf("codex");
    const local = { type: "local" } as const;
    expect(partialMatchKey(executionQueryKeys.sessionList("codex", "/a", local), prefix)).toBe(
      true,
    );
    expect(partialMatchKey(executionQueryKeys.sessionList("codex", "/b", local), prefix)).toBe(
      true,
    );
    expect(partialMatchKey(executionQueryKeys.sessionList("claude", "/a", local), prefix)).toBe(
      false,
    );
  });
});

describe("useCancelActiveSessionMutation", () => {
  /** Notes are kept per session id, so a closed session's would otherwise stay in memory for good. */
  it("drops the closed session's annotations", async () => {
    const note = { id: "n1", kind: "plan", quote: "q", occurrence: 0, text: "t" } as const;
    useAnnotationStore.getState().addAnnotation("s1", note);
    useAnnotationStore.getState().addAnnotation("s2", { ...note, id: "n2" });
    const client = new QueryClient();
    const { result } = renderHook(() => useCancelActiveSessionMutation(), {
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(QueryClientProvider, { client }, children),
    });

    await act(() => result.current.mutateAsync({ sessionId: "s1", executionMode: "acp" }));

    expect(useAnnotationStore.getState().bySession.s1).toBeUndefined();
    expect(useAnnotationStore.getState().bySession.s2).toHaveLength(1);
  });
});
