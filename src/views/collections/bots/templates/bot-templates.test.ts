import { describe, expect, it } from "vitest";
import { describeExpression } from "../../automations/cron/describe";
import { BOT_TEMPLATES } from "./bot-templates";

describe("bot templates", () => {
  it.each(BOT_TEMPLATES)("$title has readable schedules and skills its preamble can list", (t) => {
    expect(t.patrolFocus.trim()).not.toBe("");
    for (const automation of t.automations) {
      expect(describeExpression(automation.cron)).not.toHaveProperty("error");
    }
    for (const skill of t.skills) {
      expect(skill.contents).toMatch(new RegExp(`^---\\nname: ${skill.name}\\ndescription: .+`));
      // The prompts name their skill, so the bot is sent to it.
      expect(t.automations.some((a) => a.prompt.includes(skill.name))).toBe(true);
    }
  });
});
