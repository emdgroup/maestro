import { useSpawnAcpSessionMutation } from "@/services/execution.service";
import { useNavigate } from "@/store/navigationStore";
import type { Bot, ConnectionKey } from "@/types/bindings";

/**
 * "New session as": an Agents-tab session in the repository directory, on the bot's agent. The
 * daemon opens it with the bot's soul and memory and applies its model, effort and mode, which the
 * user can change afterwards like any session's.
 */
export function useNewSessionAs(projectId: number, projectPath: string, connection: ConnectionKey) {
  const spawn = useSpawnAcpSessionMutation();
  const navigate = useNavigate();
  return {
    start: (bot: Bot) =>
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
      ),
    starting: spawn.isPending,
  };
}
