import { describe, expect, it } from "vitest";
import type { Bot, Handoff } from "@/types/bindings";
import { placeNotes, recentTurns, type BotNote } from "./botNotes";
import { forwardText } from "./BotNoteCard";
import { forAgent } from "./compose-bar/ComposeBar";
import { matchBots } from "./compose-bar/useMentionAutocomplete";

const bot = (name: string, title: string): Bot => ({
  id: name.toLowerCase(),
  project_path: "/p",
  name,
  title,
  purpose: "",
  mascot: "",
  agent_id: "claude",
});
const scout = bot("Scout", "CI watcher");
const rex = bot("Rex", "PR reviewer");

const note = (id: number, created_at: string, reply?: string): BotNote => ({
  handoff: {
    id,
    project_path: "/p",
    bot_id: "scout",
    brief: "@Scout is CI red?\nmore",
    status: reply ? "replied" : "working",
    depth: 0,
    created_at,
    reply,
  } satisfies Handoff,
  bot: scout,
});

describe("mentioning a bot in a session", () => {
  it("offers the bots whose name or title starts with what was typed", () => {
    expect(matchBots([scout, rex], "")).toEqual([scout, rex]);
    expect(matchBots([scout, rex], "pr")).toEqual([rex]);
    expect(matchBots([scout, rex], "sc")).toEqual([scout]);
  });

  it("gives a message opening with a mention to the bots alone", () => {
    expect(forAgent("@Scout is CI red?", [scout])).toBe("");
    expect(forAgent("fix the test, and @Scout check CI", [scout])).toBe(
      "fix the test, and check CI",
    );
    expect(forAgent("no mention here", [])).toBe("no mention here");
  });

  it("sends the session's last turns, latest last", () => {
    const turns = recentTurns([
      { type: "userMessage", item: { id: "u", content: "is it green?", sentAt: 1 } },
      { type: "message", item: { id: "m", text: "Yes.", isStreaming: false } },
      {
        type: "notice",
        item: {
          id: "n",
          key: "k",
          severity: "info",
          title: "t",
          description: null,
          count: 1,
          at: 1,
        },
      },
    ]);
    expect(turns).toBe("User: is it green?\nAgent: Yes.");
  });

  it("puts each reply card where its mention was made", () => {
    const early = note(1, "2026-12-21T10:00:00Z");
    const late = note(2, "2026-12-21T12:00:00Z");
    const sentAt = [Date.parse("2026-12-21T09:00:00Z"), Date.parse("2026-12-21T11:00:00Z")];
    expect(placeNotes([early, late], sentAt)).toEqual([[], [early], [late]]);
  });

  it("forwards a reply naming who replied and to what", () => {
    expect(forwardText(note(1, "2026-12-21T10:00:00Z", "Flaky."))).toBe(
      'Scout replied to "@Scout is CI red?":\n\nFlaky.',
    );
  });
});
