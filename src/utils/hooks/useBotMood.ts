import { useShallow } from "zustand/react/shallow";
import { useNow } from "@/hooks/useNow";
import type { BotMood } from "@/components/common/botFace";
import { useAsksQuery } from "@/services/bot.service";
import { useAutomationRunsQuery } from "@/services/automation.service";
import { useActiveSessionsQuery } from "@/services/execution.service";
import { useSessionActivityStore, type SessionActivityInfo } from "@/store/sessionActivityStore";

/** How long a bot stays pleased with a run that went well. */
const DONE_FOR_MS = 10 * 60_000;

/** What one session's live state looks like on its bot's face. */
export function moodOfActivity(info: SessionActivityInfo | undefined): BotMood {
  switch (info?.status) {
    case "spawning":
    case "thinking":
      return "thinking";
    case "acting":
      return "working";
    case "awaiting_input":
      return "waiting";
    case "stale":
      return "failed";
    case "idle":
      return info.seen ? "idle" : "done";
    default:
      return "idle";
  }
}

/** The mood of a bot the user has selected: idle, but not asleep in front of them. */
export const awake = (mood: BotMood): BotMood => (mood === "idle" ? "awake" : mood);

/** Which mood wins when a bot has several sessions: the one most worth a look. */
const PRIORITY: BotMood[] = ["waiting", "working", "thinking", "failed", "done", "idle"];

/**
 * What a bot is doing, as one mood: from its live sessions and open questions first, then from
 * its last run once nothing is open. A run that failed leaves it sad until it runs again; one
 * that went well leaves it pleased for a few minutes.
 */
export function useBotMood(projectId: number | null | undefined, botId: string): BotMood {
  const { data: sessions } = useActiveSessionsQuery(projectId ?? undefined);
  const { data: asks } = useAsksQuery(projectId ?? null);
  const { data: runs } = useAutomationRunsQuery(projectId ?? null);
  const now = useNow(60_000);
  const ids = (sessions ?? []).filter((s) => s.bot_id === botId).map((s) => s.session_id);
  const live = useSessionActivityStore(
    useShallow((s) => ids.map((id) => moodOfActivity(s.sessions[id]))),
  );
  if (asks?.some((ask) => ask.bot_id === botId)) return "waiting";
  const mood = PRIORITY.find((m) => live.includes(m));
  if (mood && mood !== "idle") return mood;
  const last = runs?.find((run) => run.bot_id === botId);
  if (last?.status === "failed") return "failed";
  if (
    last?.status === "succeeded" &&
    last.finished_at &&
    now - Date.parse(last.finished_at) < DONE_FOR_MS
  )
    return "done";
  return "idle";
}
