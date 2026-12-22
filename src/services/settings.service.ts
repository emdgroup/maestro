import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/tauri-utils";
import { createErrorToastHandler } from "@/lib/error-utils";
import { toast } from "sonner";

import { connectionKeyStr } from "@/lib/connection-utils";

import type { AppSettings, ConnectionCapacitySettings, ConnectionKey } from "@/types/bindings";

/**
 * Settings service providing type-safe operations for application settings.
 * All settings-related IPC calls are centralized here.
 */

/**
 * Query key factory for settings operations
 * Settings are global app state with stable query keys
 */
export const settingsQueryKeys = {
  base: ["settings"] as const,
  lists: () => [...settingsQueryKeys.base, "list"] as const,
  logLevels: () => [...settingsQueryKeys.base, "logLevels"] as const,
  logDirectory: () => [...settingsQueryKeys.base, "logDirectory"] as const,
  connectionCapacity: (connection: ConnectionKey) =>
    [...settingsQueryKeys.base, "connectionCapacity", connectionKeyStr(connection)] as const,
  agentAutoResume: (connection: ConnectionKey, agentId: string) =>
    [...settingsQueryKeys.base, "agentAutoResume", connectionKeyStr(connection), agentId] as const,
  autoMode: (projectId: number | null) =>
    [...settingsQueryKeys.base, "autoMode", projectId] as const,
  loopWaitCap: (projectId: number | null) =>
    [...settingsQueryKeys.base, "loopWaitCap", projectId] as const,
};

/**
 * Query hook for fetching all application settings
 * Settings rarely change, so staleTime is 10 minutes
 */
export function useSettings() {
  return useQuery({
    queryKey: settingsQueryKeys.lists(),
    queryFn: () => api.getSettings(),
    staleTime: Infinity,
  });
}

/**
 * Query hook for the log levels the backend accepts.
 * Fetched rather than hardcoded so the UI cannot offer a level Rust will not parse.
 */
export function useLogLevels() {
  return useQuery({
    queryKey: settingsQueryKeys.logLevels(),
    queryFn: () => api.getLogLevels(),
    staleTime: Infinity,
  });
}

/**
 * Query hook for the directory logs are actually being written to.
 * This is how a user finds the file to attach to a bug report, so it resolves the same path the
 * logger uses rather than reconstructing it in the frontend.
 */
export function useLogDirectory() {
  return useQuery({
    queryKey: settingsQueryKeys.logDirectory(),
    queryFn: () => api.getLogDirectory(),
    staleTime: Infinity,
  });
}

/**
 * How many agents may run at once on one connection.
 *
 * Per connection rather than app-wide because the constraint is memory, and a machine's memory is
 * shared by every project pointed at it.
 */
export function useConnectionCapacity(connection: ConnectionKey) {
  return useQuery({
    queryKey: settingsQueryKeys.connectionCapacity(connection),
    queryFn: () => api.getConnectionCapacity(connection),
    staleTime: Infinity,
  });
}

export function useSaveConnectionCapacity() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      connection,
      settings,
    }: {
      connection: ConnectionKey;
      settings: ConnectionCapacitySettings;
    }) => api.saveConnectionCapacity(connection, settings),
    onSuccess: (_data, { connection }) => {
      void queryClient.invalidateQueries({
        queryKey: settingsQueryKeys.connectionCapacity(connection),
      });
    },
    onError: createErrorToastHandler("Failed to save the agent limit"),
  });
}

/**
 * Whether an agent's sessions on a connection are prompted again once the usage limit that stopped
 * them resets. Kept by the connection's daemon, on until turned off.
 */
export function useAgentAutoResume(connection: ConnectionKey, agentId: string) {
  return useQuery({
    queryKey: settingsQueryKeys.agentAutoResume(connection, agentId),
    queryFn: () => api.agentAutoResume(connection, agentId, null),
  });
}

export function useSetAgentAutoResume() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      connection,
      agentId,
      enabled,
    }: {
      connection: ConnectionKey;
      agentId: string;
      enabled: boolean;
    }) => api.agentAutoResume(connection, agentId, enabled),
    onSuccess: (enabled, { connection, agentId }) => {
      queryClient.setQueryData(settingsQueryKeys.agentAutoResume(connection, agentId), enabled);
    },
    onError: createErrorToastHandler("Failed to save auto-resume"),
  });
}

/**
 * Whether the project's queued tasks start on their own. Kept by the project's daemon and shared by
 * every window on it, so `useServerEventSync` re-reads it on `settings-changed`, which the daemon's
 * push becomes.
 */
export function useAutoMode(projectId: number | null) {
  return useQuery({
    queryKey: settingsQueryKeys.autoMode(projectId),
    queryFn: () => api.getAutoMode(projectId!),
    enabled: projectId !== null,
    staleTime: Infinity,
  });
}

/**
 * How many loops may wait on the user before the project's queued loops stop starting on their own;
 * 0 is no cap. The daemon's, re-read on `settings-changed` like auto mode.
 */
export function useLoopWaitCap(projectId: number | null) {
  return useQuery({
    queryKey: settingsQueryKeys.loopWaitCap(projectId),
    queryFn: () => api.getLoopWaitCap(projectId!),
    enabled: projectId !== null,
    staleTime: Infinity,
  });
}

export function useSetLoopWaitCap() {
  return useMutation({
    mutationFn: ({ projectId, cap }: { projectId: number; cap: number }) =>
      api.setLoopWaitCap(projectId, cap),
    onError: createErrorToastHandler("Failed to save the loop cap"),
  });
}

export function useSetAutoMode() {
  return useMutation({
    mutationFn: ({ projectId, enabled }: { projectId: number; enabled: boolean }) =>
      api.setAutoMode(projectId, enabled),
    onError: createErrorToastHandler("Failed to switch auto mode"),
  });
}

/**
 * Mutation hook for saving application settings
 * Invalidates settings cache after successful save
 */
export function useSaveSettings({ successToast = true }: { successToast: boolean }) {
  const queryClient = useQueryClient();

  return useMutation({
    // Stamped once here rather than by every caller.
    mutationFn: (settings: AppSettings) =>
      api.saveSettings({ ...settings, updated_at: new Date().toISOString() }),
    onSuccess: () => {
      if (successToast) {
        toast.success("Settings saved");
      }
      // Invalidate settings list so it refetches with updated values
      void queryClient.invalidateQueries({ queryKey: settingsQueryKeys.lists() });
      // The resolved log path depends on log_directory, so it can go stale on any save.
      void queryClient.invalidateQueries({ queryKey: settingsQueryKeys.logDirectory() });
    },
    onError: createErrorToastHandler("Failed to save settings"),
  });
}
