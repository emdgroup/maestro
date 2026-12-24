import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/tauri-utils";
import { createErrorToastHandler } from "@/lib/error-utils";
import { automationQueryKeys } from "@/services/automation.service";
import { connectionKeyStr } from "@/lib/connection-utils";
import { projectQueryKeys } from "@/services/project.service";
import { botHome, withSkillName } from "@/lib/bot-memory";
import { useInvalidateFileBrowser } from "@/services/connection.service";
import { newLookAround } from "@/hooks/useLookAroundNow";
import type { Automation, Bot, ConnectionKey } from "@/types/bindings";

export const botQueryKeys = {
  base: ["bots"] as const,
  list: (projectId: number | null) => [...botQueryKeys.base, "list", projectId] as const,
  asksAll: () => [...botQueryKeys.base, "asks"] as const,
  asks: (projectId: number | null) => [...botQueryKeys.asksAll(), projectId] as const,
  suggestionsAll: () => [...botQueryKeys.base, "suggestions"] as const,
  suggestions: (projectId: number | null) => [...botQueryKeys.suggestionsAll(), projectId] as const,
  handOffsAll: () => [...botQueryKeys.base, "handOffs"] as const,
  handOffs: (projectId: number | null) => [...botQueryKeys.handOffsAll(), projectId] as const,
  tidyAll: () => [...botQueryKeys.base, "tidy"] as const,
  tidy: (projectId: number, botId: string) =>
    [...botQueryKeys.tidyAll(), projectId, botId] as const,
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

/** Write `skills/<name>/SKILL.md` under a bot's folder, making the folders it needs. */
async function writeBotSkill(
  connection: ConnectionKey,
  home: string,
  name: string,
  contents: string,
) {
  // One folder at a time, and one already there is fine: the write below says if it is not.
  for (const dir of [`${home}/skills`, `${home}/skills/${name}`]) {
    await api.createDirectoryAt(connection, dir).catch(() => {});
  }
  await api.writeFile(connection, `${home}/skills/${name}/SKILL.md`, contents);
}

/** Add a skill to a bot: a starter `SKILL.md` the user then fills in on the Skills tab. */
export function useCreateBotSkillMutation() {
  const invalidate = useInvalidateFileBrowser();
  return useMutation({
    mutationFn: ({
      connection,
      home,
      name,
      contents,
    }: {
      connection: ConnectionKey;
      home: string;
      name: string;
      contents: string;
    }) => writeBotSkill(connection, home, name, contents),
    onSuccess: (_data, { connection }) => void invalidate(connection),
    onError: createErrorToastHandler("Failed to create the skill"),
  });
}

/**
 * Rename one of a bot's skills: its folder, and the `name:` in its `SKILL.md` so what agents read
 * matches the folder.
 */
export function useRenameBotSkillMutation() {
  const invalidate = useInvalidateFileBrowser();
  return useMutation({
    mutationFn: async ({
      connection,
      home,
      from,
      to,
    }: {
      connection: ConnectionKey;
      home: string;
      from: string;
      to: string;
    }) => {
      await api.renameFile(connection, `${home}/skills/${from}`, `${home}/skills/${to}`);
      const path = `${home}/skills/${to}/SKILL.md`;
      const contents = await api.readFile(connection, path).catch(() => null);
      if (contents !== null) await api.writeFile(connection, path, withSkillName(contents, to));
    },
    onSuccess: (_data, { connection }) => void invalidate(connection),
    onError: createErrorToastHandler("Failed to rename the skill"),
  });
}

/**
 * Create a bot with what it comes with: its personality and skills written into its home, its automations, and its
 * look-around and memory upkeep turned on or off. The bot is saved first, since the server makes
 * its home and its hidden automations on that first save.
 */
export function useCreateBotMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      projectId,
      connection,
      projectPath,
      bot,
      skills,
      automations,
      lookAround,
      patrolFocus,
      memoryUpkeep,
      personality,
    }: {
      projectId: number;
      connection: ConnectionKey;
      projectPath: string;
      bot: Bot;
      skills: Array<{ name: string; contents: string }>;
      /** Each already the bot's. */
      automations: Automation[];
      lookAround: boolean;
      patrolFocus: string;
      memoryUpkeep: boolean;
      personality: string;
    }) => {
      const saved = await api.saveBot(projectId, bot);
      const home = botHome(projectPath, saved);
      if (personality) {
        // The server seeds SOUL.md from the name and purpose; the personality goes under them.
        const soul = await api.readFile(connection, `${home}/SOUL.md`);
        await api.writeFile(
          connection,
          `${home}/SOUL.md`,
          `${soul.trimEnd()}\n\n## Personality\n\n${personality}\n`,
        );
      }
      for (const skill of skills) {
        await writeBotSkill(connection, home, skill.name, skill.contents);
      }
      for (const automation of automations) {
        await api.saveAutomation(projectId, automation);
      }
      if (lookAround) {
        await api.saveAutomation(projectId, {
          ...newLookAround(saved, patrolFocus),
          enabled: true,
        });
      }
      if (!memoryUpkeep) {
        const { automations: all } = await api.listAutomations(projectId);
        const tidy = all.find((a) => a.kind === "memory_tidy" && a.bot_id === saved.id);
        if (tidy) await api.saveAutomation(projectId, { ...tidy, enabled: false });
      }
      return saved;
    },
    onSettled: (_data, _error, { projectId }) => {
      void queryClient.invalidateQueries({ queryKey: botQueryKeys.list(projectId) });
      void queryClient.invalidateQueries({ queryKey: automationQueryKeys.list(projectId) });
    },
    onError: createErrorToastHandler("Failed to create the bot"),
  });
}

/** Delete one, its home and all its automations. */
export function useDeleteBotMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, botId }: { projectId: number; botId: string }) =>
      api.deleteBot(projectId, botId),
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

/** The project's open suggestions, newest first. Refetched on the server's `suggestions-changed`. */
export function useSuggestionsQuery(projectId: number | null) {
  return useQuery({
    queryKey: botQueryKeys.suggestions(projectId),
    queryFn: () => api.listSuggestions(projectId!),
    enabled: projectId != null,
  });
}

/** Start one: the server queues a task of the bot's with the suggestion's ask as its description. */
export function useStartSuggestionMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, suggestionId }: { projectId: number; suggestionId: number }) =>
      api.startSuggestion(projectId, suggestionId),
    onSuccess: (_data, { projectId }) => {
      void queryClient.invalidateQueries({ queryKey: botQueryKeys.suggestions(projectId) });
    },
    onError: createErrorToastHandler("Failed to start the suggestion"),
  });
}

/** Dismiss one, so the bot is never offered it again. */
export function useDismissSuggestionMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, suggestionId }: { projectId: number; suggestionId: number }) =>
      api.dismissSuggestion(projectId, suggestionId),
    onSuccess: (_data, { projectId }) => {
      void queryClient.invalidateQueries({ queryKey: botQueryKeys.suggestions(projectId) });
    },
    onError: createErrorToastHandler("Failed to dismiss the suggestion"),
  });
}

/**
 * The project's hand-offs still working and those finished in the last week, newest first.
 * Refetched on the server's `hand-offs-changed`.
 */
export function useHandOffsQuery(projectId: number | null) {
  return useQuery({
    queryKey: botQueryKeys.handOffs(projectId),
    queryFn: () => api.listHandOffs(projectId!),
    enabled: projectId != null,
  });
}

/**
 * Give a bot work. With a task, its reply lands in the task's thread; with a session, it shows as a
 * card in that session's transcript, and `context` carries the session's last turns to the bot.
 */
export function useHandOffMutation() {
  return useMutation({
    mutationFn: ({
      projectId,
      botId,
      brief,
      taskId,
      sessionId = null,
      context = null,
    }: {
      projectId: number;
      botId: string;
      brief: string;
      taskId: number | null;
      sessionId?: string | null;
      context?: string | null;
    }) => api.handOff(projectId, botId, brief, taskId, sessionId, context),
    onError: createErrorToastHandler("Failed to hand the work off"),
  });
}

/** Cancel a hand-off still working, which stops its run. */
export function useCancelHandOffMutation() {
  return useMutation({
    mutationFn: ({ projectId, handoffId }: { projectId: number; handoffId: number }) =>
      api.cancelHandOff(projectId, handoffId),
    onError: createErrorToastHandler("Failed to cancel the hand-off"),
  });
}

/** Assign a task to a bot, which runs it when it is executed, or take it back with `null`. */
export function useSetTaskBotMutation() {
  return useMutation({
    mutationFn: ({
      projectId,
      taskId,
      botId,
    }: {
      projectId: number;
      taskId: number;
      botId: string | null;
    }) => api.setTaskBot(projectId, taskId, botId),
    onError: createErrorToastHandler("Failed to assign the task"),
  });
}

/**
 * Every bot on one connection, for the Bots dashboard. Under Home's key, so whatever refreshes
 * Home's summaries (a task, a run, an ask or a suggestion changing) refreshes this too.
 */
export function useBotsSummaryQuery(connection: ConnectionKey) {
  return useQuery({
    queryKey: [...projectQueryKeys.homeFor(connectionKeyStr(connection)), "bots"],
    queryFn: () => api.getBotsSummary(connection),
    refetchInterval: 15_000,
  });
}

/** The bot's last memory tidy-up that changed anything. Refetched when any run changes. */
export function useLastMemoryTidyQuery(projectId: number, botId: string) {
  return useQuery({
    queryKey: botQueryKeys.tidy(projectId, botId),
    queryFn: () => api.lastMemoryTidy(projectId, botId),
  });
}

/** Put back what the last tidy-up changed; lines remembered since stay. */
export function useUndoMemoryTidyMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, botId }: { projectId: number; botId: string }) =>
      api.undoMemoryTidy(projectId, botId),
    onSuccess: (_data, { projectId, botId }) => {
      void queryClient.invalidateQueries({ queryKey: botQueryKeys.tidy(projectId, botId) });
      void queryClient.invalidateQueries({ queryKey: projectQueryKeys.home() });
    },
    onError: createErrorToastHandler("Failed to undo the tidy-up"),
  });
}
