import { describe, expect, it } from "vitest";
import { memoryLines, withSkillName, withoutLine } from "./bot-memory";

describe("memoryLines", () => {
  it("reads the remember shape and keeps a hand-written line whole", () => {
    const lines = memoryLines(
      "- 2026-12-02 · Quarantine, never delete · session Triage\n\n- a note by hand\n",
    );
    expect(lines).toEqual([
      {
        raw: "- 2026-12-02 · Quarantine, never delete · session Triage",
        date: "2026-12-02",
        text: "Quarantine, never delete",
        source: "session Triage",
      },
      { raw: "- a note by hand", date: null, text: "a note by hand", source: null },
    ]);
  });

  it("removes exactly one line", () => {
    expect(withoutLine("- a\n- b\n- a\n", "- a")).toBe("- b\n- a\n");
  });
});

describe("withSkillName", () => {
  it("renames the frontmatter's name and nothing else", () => {
    const text = "---\nname: old\ndescription: name: old stays\n---\n\nname: old in the body\n";
    expect(withSkillName(text, "new")).toBe(
      "---\nname: new\ndescription: name: old stays\n---\n\nname: old in the body\n",
    );
  });

  it("leaves text without frontmatter or a name alone", () => {
    expect(withSkillName("name: old\n", "new")).toBe("name: old\n");
    expect(withSkillName("---\ndescription: x\n---\n", "new")).toBe("---\ndescription: x\n---\n");
  });
});
