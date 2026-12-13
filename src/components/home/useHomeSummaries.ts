import { connectionKeyStr } from "@/lib/connection-utils";
import type { Bot, ConnectionKey, HomeProject } from "@/types/bindings";
import { useHomeSummaryQueries } from "@/services/project.service";
import type { ProjectCard } from "./ProjectTile";

export interface ConnectionSummary {
  projects: ProjectCard[];
  runningAutomations: number;
  server: { version: string; startedAt: string };
  hostname: string | null;
  bots: Bot[];
  botQuestions: number;
  botSuggestions: number;
}

export function toCard(project: HomeProject): ProjectCard {
  return {
    projectId: project.project_id ?? null,
    path: project.path,
    name: project.name,
    working: project.working_agents,
    review: project.review,
    queued: project.queued,
    needsYou: project.needs_you > 0,
    blockingPrompt: project.blocking_prompt ?? null,
    runningAutomation: project.running_automations[0] ?? null,
    holder: project.lock_yours ? null : (project.lock_holder ?? null),
  };
}

/** Home's view of each attached connection, keyed by `connectionKeyStr`. */
export function useHomeSummaries(connections: ConnectionKey[]): Map<string, ConnectionSummary> {
  const results = useHomeSummaryQueries(connections);
  const summaries = new Map<string, ConnectionSummary>();
  connections.forEach((connection, index) => {
    const data = results[index]?.data;
    if (!data) return;
    summaries.set(connectionKeyStr(connection), {
      projects: data.projects.map(toCard),
      runningAutomations: data.running_runs,
      server: { version: data.version, startedAt: data.started_at },
      hostname: data.hostname ?? null,
      bots: data.bots,
      botQuestions: data.bot_questions,
      botSuggestions: data.bot_suggestions,
    });
  });
  return summaries;
}
