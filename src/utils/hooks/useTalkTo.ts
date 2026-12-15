import { useActiveSessionsQuery, useSpawnAcpSessionMutation } from "@/services/execution.service";
import { useAutomationRunsQuery } from "@/services/automation.service";
import { useNavigate } from "@/store/navigationStore";
import type { AutomationRun, Bot, ConnectionKey } from "@/types/bindings";

/**
 * A bot's Home chat: its newest open session that no run and no task started. It is a plain
 * session row in the daemon, so it outlives the window and is loaded back when the project opens.
 */
export function homeChatOf(
  botId: string,
  sessions: readonly {
    session_id: string;
    bot_id?: string | null;
    task_id?: number | null;
    acp_session_id?: string | null;
    started_at: string;
    execution_mode: string;
  }[],
  runs: readonly Pick<AutomationRun, "agent_session_id">[],
) {
  const fromRun = new Set(runs.map((run) => run.agent_session_id).filter(Boolean));
  return sessions
    .filter(
      (s) =>
        s.bot_id === botId &&
        s.task_id == null &&
        s.execution_mode === "acp" &&
        !(s.acp_session_id && fromRun.has(s.acp_session_id)),
    )
    .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))[0];
}

/**
 * "Talk to <bot>": opens the bot's Home chat, starting one in the repository directory when it has
 * none. The daemon opens a new one with the bot's soul and memory and applies its model, effort
 * and mode, which the user can change afterwards like any session's.
 */
export function useTalkTo(projectId: number, projectPath: string, connection: ConnectionKey) {
  const spawn = useSpawnAcpSessionMutation();
  const navigate = useNavigate();
  const { data: sessions } = useActiveSessionsQuery(projectId);
  const { data: runs } = useAutomationRunsQuery(projectId);
  const startNew = (bot: Bot) =>
    spawn.mutate(
      {
        agentId: bot.agent_id,
        cwd: projectPath,
        sessionName: bot.name,
        projectId,
        connection,
        botId: bot.id,
      },
      { onSuccess: ({ session_id }) => navigate({ sessionId: session_id }) },
    );
  return {
    talk: (bot: Bot) => {
      const chat = homeChatOf(bot.id, sessions ?? [], runs ?? []);
      if (chat) navigate({ sessionId: chat.session_id });
      else startNew(bot);
    },
    startNew,
    starting: spawn.isPending,
  };
}
