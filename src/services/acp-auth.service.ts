import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/tauri-utils";
import { createErrorToastHandler } from "@/lib/error-utils";
import type { AgentAuthStatus, ConnectionKey } from "@/types/bindings";

export const authQueryKeys = {
  base: ["agentAuth"] as const,
  info: (agentId: string | null, connection: ConnectionKey) =>
    [...authQueryKeys.base, "info", agentId, connection] as const,
  infoIn: (agentId: string | null, connection: ConnectionKey, cwd: string | null) =>
    [...authQueryKeys.info(agentId, connection), cwd] as const,
};

/**
 * With a `cwd`, an agent whose sign-in methods are not on record yet is started there to learn
 * them; without one, only what is already on record is returned.
 */
export function useAgentAuthInfoQuery(
  agentId: string | null,
  connection: ConnectionKey,
  cwd: string | null = null,
) {
  return useQuery({
    queryKey: authQueryKeys.infoIn(agentId, connection, cwd),
    queryFn: () => api.getAgentAuthInfo(agentId!, connection, cwd),
    enabled: !!agentId,
    staleTime: 30_000,
  });
}

/**
 * The highest ACP version an agent speaks. Asking starts the agent the first time, so `enabled` is
 * for one Maestro has run already. The server remembers the answer. No label is worth a toast or a
 * retry, so a failure just leaves this without data.
 */
export function useAgentProtocolQuery(
  agentId: string,
  connection: ConnectionKey,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ["agentProtocol", agentId, connection] as const,
    queryFn: () => api.probeAgentProtocol(connection, agentId),
    enabled,
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/**
 * The account an agent says it signs in with: the ones it marks in use, else its only one. Agents
 * that do not answer ACP `auth/status` have none.
 */
export function accountLabel(status: AgentAuthStatus | null | undefined): string | null {
  const accounts = status?.accounts ?? [];
  const active = accounts.filter((account) => account.active);
  const shown = active.length > 0 ? active : accounts.length === 1 ? accounts : [];
  return shown.length > 0 ? shown.map((account) => account.label).join(", ") : null;
}

/**
 * The interactive terminal a `terminal` auth method signs in through. Imperative and uncached, so
 * plain functions. Input and abort are fire-and-forget: a terminal that is already gone has nothing
 * to report.
 */
export const startAuthTerminal = (
  agentId: string,
  methodId: string,
  connection: ConnectionKey,
  sessionId: string,
) => api.acpStartAuthTerminal(agentId, methodId, connection, sessionId);

export function abortAuthTerminal(connection: ConnectionKey) {
  void api.acpAbortAuthTerminal(connection).catch(() => {});
}

export function sendAuthTerminalInput(connection: ConnectionKey, data: string) {
  void api
    .acpSendAuthPtyInput(connection, Array.from(new TextEncoder().encode(data)))
    .catch(() => {});
}

export function useAcpAuthenticateMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      agentId,
      methodId,
      connection,
    }: {
      agentId: string;
      methodId: string;
      connection: ConnectionKey;
    }) => api.acpAuthenticate(agentId, methodId, connection),
    onSuccess: (_, { agentId, connection }) => {
      void queryClient.invalidateQueries({ queryKey: authQueryKeys.info(agentId, connection) });
    },
  });
}

export function useAcpLogoutMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ agentId, connection }: { agentId: string; connection: ConnectionKey }) =>
      api.acpLogout(agentId, connection),
    onSuccess: (_, { agentId, connection }) => {
      void queryClient.invalidateQueries({ queryKey: authQueryKeys.info(agentId, connection) });
    },
    onError: createErrorToastHandler("Failed to sign out"),
  });
}
