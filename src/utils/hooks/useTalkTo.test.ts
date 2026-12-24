import { describe, expect, it } from "vitest";
import { homeChatOf } from "./useTalkTo";

const session = (session_id: string, started_at: string, extra = {}) => ({
  session_id,
  bot_id: "scout",
  task_id: null,
  acp_session_id: `acp-${session_id}`,
  started_at,
  execution_mode: "acp",
  ...extra,
});

describe("homeChatOf", () => {
  it("is the bot's newest session that no run or task started", () => {
    const sessions = [
      session("old", "2026-12-01T00:00:00Z"),
      session("chat", "2026-12-02T00:00:00Z"),
      session("patrol", "2026-12-03T00:00:00Z"),
      session("task", "2026-12-04T00:00:00Z", { task_id: 3 }),
      session("other", "2026-12-05T00:00:00Z", { bot_id: "quill" }),
    ];
    const runs = [{ agent_session_id: "acp-patrol" }];
    expect(homeChatOf("scout", sessions, runs)?.session_id).toBe("chat");
  });

  it("is nothing when the bot has only runs", () => {
    const runs = [{ agent_session_id: "acp-patrol" }];
    expect(homeChatOf("scout", [session("patrol", "2026-12-03T00:00:00Z")], runs)).toBeUndefined();
  });
});
