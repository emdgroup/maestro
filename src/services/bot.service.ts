import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/tauri-utils";
import { createErrorToastHandler } from "@/lib/error-utils";
import { automationQueryKeys } from "@/services/automation.service";
import type { Bot } from "@/types/bindings";

export const botQueryKeys = {
  base: ["bots"] as const,
  list: (projectId: number | null) => [...botQueryKeys.base, "list", projectId] as const,
  asksAll: () => [...botQueryKeys.base, "asks"] as const,
  asks: (projectId: number | null) => [...botQueryKeys.asksAll(), projectId] as const,
};

/** The project's bots, as the background server holds them. Asked on every read: no mirror. */
export function useBotsQuery(projectId: number | null) {
  return useQuery({
    queryKey: botQueryKeys.list(projectId),
    queryFn: () => api.listBots(projectId!),
    enabled: projectId != null,
  });
}

/** Create or update one. The server makes the slug and the home on the first save. */
export function useSaveBotMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, bot }: { projectId: number; bot: Bot }) =>
      api.saveBot(projectId, bot),
    onSuccess: (_data, { projectId }) => {
      void queryClient.invalidateQueries({ queryKey: botQueryKeys.list(projectId) });
    },
    onError: createErrorToastHandler("Failed to save the bot"),
  });
}

/** Delete one and its home. Its automations go too, or stay as plain automations. */
export function useDeleteBotMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      projectId,
      botId,
      deleteAutomations,
    }: {
      projectId: number;
      botId: string;
      deleteAutomations: boolean;
    }) => api.deleteBot(projectId, botId, deleteAutomations),
    onSuccess: (_data, { projectId }) => {
      void queryClient.invalidateQueries({ queryKey: botQueryKeys.list(projectId) });
      void queryClient.invalidateQueries({ queryKey: automationQueryKeys.list(projectId) });
    },
    onError: createErrorToastHandler("Failed to delete the bot"),
  });
}

/**
 * The project's open questions, left with `leave_question` by any session: a bot's, a task's or a
 * plain one. Refetched on the server's `asks-changed` push.
 */
export function useAsksQuery(projectId: number | null) {
  return useQuery({
    queryKey: botQueryKeys.asks(projectId),
    queryFn: () => api.listAsks(projectId!),
    enabled: projectId != null,
  });
}

/** Answer one, an answer per question, or dismiss it with `null`. The server delivers it. */
export function useAnswerAskMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      projectId,
      askId,
      answers,
    }: {
      projectId: number;
      askId: number;
      answers: string[] | null;
    }) => api.answerAsk(projectId, askId, answers),
    onSuccess: (_data, { projectId }) => {
      void queryClient.invalidateQueries({ queryKey: botQueryKeys.asks(projectId) });
    },
    onError: createErrorToastHandler("Failed to send the answer"),
  });
}
