import { describe, expect, it } from "vitest";
import { messageTimes, placeTimeline } from "./timeline";

const entry = (key: string, at: number, pinned = false) => ({ key, at, pinned, node: key });

describe("messageTimes", () => {
  it("dates a replayed transcript by the recorded turns", () => {
    const messages = [
      { id: "a", sentAt: 900 },
      { id: "b", sentAt: 900 },
    ];
    expect(messageTimes(messages, [100, 200], false)).toEqual([
      { id: "a", at: 100 },
      { id: "b", at: 200 },
    ]);
  });

  it("keeps the own time of a message whose turn is still running", () => {
    const messages = [
      { id: "a", sentAt: 900 },
      { id: "b", sentAt: 950 },
    ];
    expect(messageTimes(messages, [100], true)).toEqual([
      { id: "a", at: 100 },
      { id: "b", at: 950 },
    ]);
  });

  it("matches from the newest back when turns are missing", () => {
    const messages = [
      { id: "a", sentAt: 900 },
      { id: "b", sentAt: 900 },
    ];
    expect(messageTimes(messages, [200], false)).toEqual([
      { id: "a", at: 900 },
      { id: "b", at: 200 },
    ]);
  });
});

describe("placeTimeline", () => {
  const messages = [
    { id: "a", at: 100 },
    { id: "b", at: 300 },
  ];

  it("puts each entry before the first message sent after it", () => {
    const { before, tail } = placeTimeline(
      messages,
      [entry("late", 400), entry("mid", 200), entry("first", 150)],
      0,
    );
    expect(before.get("b")?.map((e) => e.key)).toEqual(["first", "mid"]);
    expect(tail.map((e) => e.key)).toEqual(["late"]);
  });

  it("leaves out what came before the conversation, unless pinned", () => {
    const { before } = placeTimeline(messages, [entry("old", 50), entry("live", 60, true)], 100);
    expect(before.get("a")?.map((e) => e.key)).toEqual(["live"]);
  });
});
