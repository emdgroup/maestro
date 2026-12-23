import { describe, expect, it } from "vitest";
import { botFaceSvg } from "@/components/common/botFace";
import { awake } from "./useBotMood";

describe("a selected bot", () => {
  it("does not sleep when idle, and keeps any other mood", () => {
    expect(botFaceSvg("bunny", "idle")).toContain("bf-z");
    expect(botFaceSvg("bunny", awake("idle"))).not.toContain("bf-z");
    expect(awake("working")).toBe("working");
  });
});
