import { describe, expect, it } from "vitest";
import { newSuggestionsByBot } from "./useSuggestionNotifications";
import type { Suggestion } from "@/types/bindings";

const suggestion = (id: number, bot_id: string, title: string): Suggestion => ({
  id,
  bot_id,
  project_path: "/p",
  title,
  why: "",
  ask: "",
  created_at: "2026-12-13T12:00:00Z",
  state: "open",
});

describe("newSuggestionsByBot", () => {
  it("counts titles the bot had not suggested, not repeated rows", () => {
    const seen = new Set(["scout\nreview #42"]);
    const fresh = newSuggestionsByBot(seen, [
      suggestion(4, "scout", "Review #42"),
      suggestion(5, "scout", "Close #31"),
      suggestion(6, "triager", "Label #50"),
    ]);
    expect([...fresh.keys()]).toEqual(["scout", "triager"]);
    expect(fresh.get("scout")!.map((s) => s.id)).toEqual([5]);
  });
});
