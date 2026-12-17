import { describe, expect, it } from "vitest";
import { mentionedBots } from "./OutcomeThread";

describe("mentionedBots", () => {
  const bots = [{ name: "Scout" }, { name: "Release notes" }, { name: "Scouter" }];

  it("finds every bot named with @, whatever the case, names with spaces included", () => {
    expect(mentionedBots("@scout and @Release notes, look", bots)).toEqual([
      { name: "Scout" },
      { name: "Release notes" },
    ]);
  });

  it("needs the @", () => {
    expect(mentionedBots("Scout should look", bots)).toEqual([]);
  });
});

describe("mentionedBots, names that start alike", () => {
  it("does not hand a note for @Scouter to Scout", () => {
    expect(mentionedBots("@Scouter, check", [{ name: "Scout" }, { name: "Scouter" }])).toEqual([
      { name: "Scouter" },
    ]);
  });
});
