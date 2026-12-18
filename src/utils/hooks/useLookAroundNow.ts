import { toast } from "sonner";
import {
  useAutomationRunsQuery,
  useRunAutomationMutation,
  useSaveAutomationMutation,
} from "@/services/automation.service";
import { localTimezone } from "@/lib/format-utils";
import type { Automation, Bot } from "@/types/bindings";

/** Every 4 hours from 08:00 to 20:00 on weekdays. */
export const LOOK_AROUND_CRON = "0 8-20/4 * * 1-5";

/**
 * A bot's look-around before it is first saved: off, on the proposed schedule, focused on the
 * bot's purpose unless told otherwise. The daemon runs it on the bot's agent and model, read-only,
 * whatever these say.
 */
export function newLookAround(bot: Bot, focus = bot.purpose): Automation {
  return {
    id: `look-around-${bot.id}`,
    project_path: "",
    next_due_at: null,
    name: `${bot.name} patrols`,
    prompt: focus,
    agent_id: bot.agent_id,
    model: bot.model ?? null,
    permission_mode: null,
    effort: bot.effort ?? null,
    cron: LOOK_AROUND_CRON,
    timezone: localTimezone(),
    enabled: false,
    workspace: { mode: "repository" },
    webhook_enabled: false,
    webhook_overlap: "refuse",
    bot_id: bot.id,
    kind: "look_around",
  };
}

/**
 * What a run of the bot is called. A patrol is named afresh, because one saved before the rename
 * still says "looks around", and so do the runs it copied that into.
 */
export function botRunName(
  bot: Bot,
  run: { automation_id: string; automation_name: string; trigger?: string },
) {
  if (run.trigger === "handoff") return "Hand-off";
  if (run.trigger === "reply") return "Reply";
  return run.automation_id === `look-around-${bot.id}`
    ? `${bot.name} patrols`
    : run.automation_name;
}

/** "Patrol now": saves the look-around first if the bot has none yet, then runs it. */
export function useLookAroundNow(projectId: number, bot: Bot, lookAround: Automation | null) {
  const save = useSaveAutomationMutation();
  const run = useRunAutomationMutation();
  const { data: runs } = useAutomationRunsQuery(projectId);
  const running =
    lookAround != null &&
    (runs ?? []).some((r) => r.automation_id === lookAround.id && r.status === "running");
  return {
    busy: running || save.isPending || run.isPending,
    start: async () => {
      const automation =
        lookAround ?? (await save.mutateAsync({ projectId, automation: newLookAround(bot) }));
      run.mutate(
        { projectId, automationId: automation.id },
        { onSuccess: () => toast.success(`${bot.name} is on patrol`) },
      );
    },
  };
}
