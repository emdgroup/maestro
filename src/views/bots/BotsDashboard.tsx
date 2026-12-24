import { InlineCode } from "@/components/common/InlineCode";
import { useState } from "react";
import { ChevronRight, X } from "lucide-react";
import type { Ask, BotEvent, BotGlance, BotsProject, ConnectionKey } from "@/types/bindings";
import type { HomeConnection } from "@/components/home/useHomeConnections";
import type { NavigationTarget } from "@/store/navigationStore";
import {
  useBotsSummaryQuery,
  useDismissSuggestionMutation,
  useStartSuggestionMutation,
  useUndoMemoryTidyMutation,
} from "@/services/bot.service";
import { AskCard } from "@/components/common/AskCard";
import { BotAvatar } from "@/components/common/BotAvatar";
import { STATUS_LABELS } from "@/components/kanban/kanban-column/KanbanColumn";
import { LiveChip } from "@/views/collections/bots/LookAround";
import { Button } from "@/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/ui/popover";
import { FilterMenu } from "@/views/usage/FilterMenu";
import { useNow } from "@/hooks/useNow";
import { cn } from "@/lib/utils";
import {
  describeNextRun,
  formatCost,
  formatTimeOfDay,
  plural,
  relativeAge,
} from "@/lib/format-utils";

type List = "need" | "suggestions" | "tasks";

interface BotsDashboardProps {
  connection: HomeConnection;
  /** The attached connections with bots, this one included: what the title switches between. */
  choices: HomeConnection[];
  onSwitch: (connection: ConnectionKey) => void;
  onBack: () => void;
  /** Open a project of this app's and go somewhere in it. */
  onOpen: (projectId: number, target: NavigationTarget) => void;
}

const sum = (values: (number | null)[]) => values.reduce<number>((a, b) => a + (b ?? 0), 0);

function eventText(event: BotEvent): string {
  switch (event.kind) {
    case "run_started":
      return `started ${event.label}`;
    case "looked_around":
      return `patrolled: ${plural(event.count ?? 0, "suggestion")}`;
    case "asked":
      return `asked "${event.label}"`;
    case "remembered":
      return `remembered ${plural(event.count ?? 0, "line")}`;
    case "tidied_memory":
      return `tidied its memory: ${event.label} lines`;
    case "woke":
      return `woke: ${event.label}`;
    case "handed_off":
      return event.label ?? "";
  }
}

/** Seven days of cost as bars, scaled to `max` so every row reads on one scale. */
function Spark({ values, max }: { values: (number | null)[]; max: number }) {
  return (
    <svg width={47} height={18} aria-hidden className="shrink-0 fill-accent/60">
      {values.map((value, i) => {
        const h = Math.max(2, Math.round(((value ?? 0) / (max || 1)) * 18));
        return <rect key={i} x={i * 7} y={18 - h} width={5} height={h} rx={1.5} />;
      })}
    </svg>
  );
}

/** One connection's bots: what waits on the user, what they suggest and started, and today. */
export function BotsDashboard({
  connection,
  choices,
  onSwitch,
  onBack,
  onOpen,
}: BotsDashboardProps) {
  const { data } = useBotsSummaryQuery(connection.key);
  const start = useStartSuggestionMutation();
  const dismiss = useDismissSuggestionMutation();
  const now = useNow(30_000);
  const [list, setList] = useState<List>("need");
  const [projects, setProjects] = useState<string[]>([]);
  const [botIds, setBotIds] = useState<string[]>([]);

  const summary = data?.summary;
  const glances = summary?.bots ?? [];
  const byId = new Map(glances.map((g) => [g.bot.id, g]));
  const projectOf = (path: string): BotsProject | undefined =>
    data?.projects.find((p) => p.path === path);
  const projectName = (path: string) => projectOf(path)?.name ?? path;
  const shown = (botId: string | null | undefined, path: string) =>
    (projects.length === 0 || projects.includes(path)) &&
    (botIds.length === 0 || (botId != null && botIds.includes(botId)));

  const bots = glances.filter((g) => shown(g.bot.id, g.bot.project_path));
  const asks = (summary?.asks ?? []).filter((a) => shown(a.bot_id, a.project_path));
  const suggestions = (summary?.suggestions ?? []).filter((s) => shown(s.bot_id, s.project_path));
  const tasks = (summary?.tasks ?? []).filter((t) => shown(t.bot_id, t.project_path));
  const today = (summary?.today ?? []).filter((e) => {
    const glance = byId.get(e.bot_id);
    return glance != null && shown(e.bot_id, glance.bot.project_path);
  });

  const week = bots.map((g) => sum(g.cost));
  const max = Math.max(0, ...bots.flatMap((g) => g.cost.map((c) => c ?? 0)));
  const nextLookAround = bots
    .map((g) => g.next_look_around_at)
    .filter((at): at is string => at != null)
    .sort()[0];
  const projectCount = new Set(bots.map((g) => g.bot.project_path)).size;
  const lookArounds = today.filter((e) => e.kind === "looked_around").length;
  const oldest = asks[asks.length - 1];

  const open = (path: string, target: NavigationTarget) => {
    const id = projectOf(path)?.project_id;
    if (id != null) onOpen(id, target);
  };
  const openAsk = (ask: Ask) =>
    open(
      ask.project_path,
      ask.task_id != null ? { taskId: ask.task_id } : { sessionId: ask.session_id },
    );

  const state = (g: BotGlance) =>
    asks.some((a) => a.bot_id === g.bot.id)
      ? { label: "Needs you", className: "text-amber-600 dark:text-amber-400" }
      : g.running_since
        ? { label: "Working", className: "text-emerald-600 dark:text-emerald-400" }
        : g.paused
          ? { label: "Paused", className: "text-muted-foreground" }
          : { label: "Idle", className: "text-muted-foreground" };
  const lastLine = (g: BotGlance) => {
    const ran = g.running_since
      ? `Running for ${relativeAge(g.running_since, now)}`
      : g.last_run_at
        ? `Ran ${relativeAge(g.last_run_at, now)} ago`
        : "Never ran";
    const next = g.next_run_at
      ? `next ${describeNextRun(new Date(g.next_run_at), new Date(now))}`
      : g.paused
        ? "paused"
        : "nothing scheduled";
    return `${ran} · ${next}`;
  };

  const chips = [
    ...projects.map((path) => ({
      label: projectName(path),
      remove: () => setProjects((all) => all.filter((p) => p !== path)),
    })),
    ...botIds.map((id) => ({
      label: byId.get(id)?.bot.name ?? id,
      remove: () => setBotIds((all) => all.filter((b) => b !== id)),
    })),
  ];
  const toggle = (set: typeof setProjects, id: string) =>
    set((all) => (all.includes(id) ? all.filter((x) => x !== id) : [...all, id]));

  const cards: [List, string, number, string, string?][] = [
    [
      "need",
      "Need you",
      asks.length,
      oldest ? `oldest waiting ${relativeAge(oldest.created_at, now)}` : "nothing waiting",
      asks.length > 0 ? "text-amber-600 dark:text-amber-400" : undefined,
    ],
    [
      "suggestions",
      "Suggestions",
      suggestions.length,
      `from ${plural(lookArounds, "patrol")} today`,
    ],
    [
      "tasks",
      "Tasks bots started",
      tasks.length,
      `${tasks.filter((t) => t.status === "Review").length} in review`,
    ],
  ];

  const avatar = (botId: string | null | undefined) => {
    const bot = botId != null ? byId.get(botId)?.bot : undefined;
    return <BotAvatar bot={bot ?? { mascot: "" }} size="xs" />;
  };
  const where = (botId: string | null | undefined, path: string) =>
    `${(botId != null && byId.get(botId)?.bot.name) || "A bot"} · ${projectName(path)}`;

  return (
    <>
      <button
        type="button"
        onClick={onBack}
        className="mb-3 cursor-pointer text-sm text-muted-foreground hover:text-foreground"
      >
        ‹ Home
      </button>
      <section className="usage-viz home-glass rounded-[22px] p-6">
        <h1 className="text-2xl font-semibold tracking-[-0.025em]">
          Bots <span className="font-normal text-muted-foreground">on</span>{" "}
          {choices.length > 1 ? (
            <Popover>
              <PopoverTrigger className="cursor-pointer text-accent underline decoration-dotted underline-offset-4">
                {connection.name} ▾
              </PopoverTrigger>
              <PopoverContent align="start" className="home-pop w-56 gap-0.5 rounded-2xl p-1.5">
                {choices.map((choice) => (
                  <button
                    key={choice.id}
                    type="button"
                    onClick={() => onSwitch(choice.key)}
                    className={cn(
                      "w-full cursor-pointer rounded-md px-2 py-1 text-left text-sm hover:bg-foreground/5",
                      choice.id === connection.id && "font-semibold",
                    )}
                  >
                    {choice.name}
                  </button>
                ))}
              </PopoverContent>
            </Popover>
          ) : (
            <span className="text-accent">{connection.name}</span>
          )}
        </h1>
        <div className="mt-1 text-xs text-muted-foreground">
          {plural(bots.length, "bot")} in {plural(projectCount, "project")}
          {nextLookAround &&
            ` · next patrol ${describeNextRun(new Date(nextLookAround), new Date(now))}`}
          {` · ${formatCost(sum(week))} this week`}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          Filters:
          {chips.map((chip) => (
            <span
              key={chip.label}
              className="flex items-center gap-1 rounded-full border border-foreground/15 py-0.5 pr-1.5 pl-2.5 text-[11px] text-foreground"
            >
              {chip.label}
              <button type="button" aria-label={`Remove ${chip.label}`} onClick={chip.remove}>
                <X className="size-3" />
              </button>
            </span>
          ))}
          <FilterMenu
            projects={(data?.projects ?? []).map((p) => ({
              id: p.path,
              name: p.name,
              qualifier: plural(glances.filter((g) => g.bot.project_path === p.path).length, "bot"),
            }))}
            models={glances.map((g) => ({
              id: g.bot.id,
              name: g.bot.name,
              qualifier: projectName(g.bot.project_path),
            }))}
            modelsTitle="Bots"
            selected={[...projects, ...botIds]}
            onToggle={(kind, id) => toggle(kind === "project" ? setProjects : setBotIds, id)}
          />
        </div>

        <div className="mt-4 grid grid-cols-3 gap-4">
          {cards.map(([id, label, count, sub, tone]) => (
            <button
              key={id}
              type="button"
              aria-pressed={list === id}
              onClick={() => setList(id)}
              className={cn(
                "usage-pane cursor-pointer rounded-2xl px-5 py-4 text-left transition",
                list === id ? "border-accent! ring-2 ring-accent/25" : "opacity-75",
              )}
            >
              <div className="text-xs text-muted-foreground">{label}</div>
              <div
                className={cn(
                  "text-[34px] leading-tight font-semibold tracking-[-0.025em] tabular-nums",
                  tone,
                )}
              >
                {count}
              </div>
              <div className="text-[11.5px] text-muted-foreground">{sub}</div>
            </button>
          ))}
        </div>

        <div className="mt-4 space-y-3">
          {list === "need" &&
            (asks.length === 0 ? (
              <Empty>Nothing waits on you.</Empty>
            ) : (
              asks.map((ask) => {
                const projectId = projectOf(ask.project_path)?.project_id;
                return (
                  <div key={ask.id}>
                    <div className="mb-1.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                      {avatar(ask.bot_id)}
                      {where(ask.bot_id, ask.project_path)} · asked{" "}
                      {relativeAge(ask.created_at, now)} ago
                      {ask.run_id != null &&
                        summary?.runs?.[ask.run_id] &&
                        ` in ${summary.runs[ask.run_id]}`}
                      {projectId != null && (
                        <button
                          type="button"
                          onClick={() => openAsk(ask)}
                          className="ml-auto cursor-pointer text-accent hover:underline"
                        >
                          {ask.run_id != null ? "Open the run" : "Open the session"}
                        </button>
                      )}
                    </div>
                    <div className="rounded-xl border border-accent/30 bg-gradient-to-br from-accent/20 to-accent/3 px-3.5 pt-3 pb-2.5 dark:from-accent/10 dark:to-transparent">
                      {projectId != null ? (
                        <AskCard ask={ask} projectId={projectId} />
                      ) : (
                        <p className="text-sm">
                          <InlineCode text={ask.questions[0]?.prompt} />
                        </p>
                      )}
                    </div>
                  </div>
                );
              })
            ))}

          {list === "suggestions" &&
            (suggestions.length === 0 ? (
              <Empty>No open suggestions.</Empty>
            ) : (
              <div className="usage-pane divide-y divide-foreground/7 overflow-hidden rounded-2xl">
                {suggestions.map((suggestion) => {
                  const projectId = projectOf(suggestion.project_path)?.project_id;
                  return (
                    <div key={suggestion.id} className="flex items-start gap-3 px-4 py-3 text-xs">
                      {avatar(suggestion.bot_id)}
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="font-medium">
                          <InlineCode text={suggestion.title} />
                        </div>
                        <div className="text-muted-foreground">
                          <InlineCode text={suggestion.why} />
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {where(suggestion.bot_id, suggestion.project_path)}
                        </div>
                      </div>
                      {projectId != null && (
                        <div className="flex shrink-0 gap-1">
                          <Button
                            size="xs"
                            className="text-xs"
                            disabled={start.isPending}
                            onClick={() => start.mutate({ projectId, suggestionId: suggestion.id })}
                          >
                            Start
                          </Button>
                          <Button
                            variant="ghost"
                            size="xs"
                            className="text-xs"
                            disabled={dismiss.isPending}
                            onClick={() =>
                              dismiss.mutate({ projectId, suggestionId: suggestion.id })
                            }
                          >
                            Dismiss
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}

          {list === "tasks" &&
            (tasks.length === 0 ? (
              <Empty>No open task was started by a bot.</Empty>
            ) : (
              <div className="usage-pane divide-y divide-foreground/7 overflow-hidden rounded-2xl">
                {tasks.map((task) => (
                  <button
                    key={`${task.project_path}-${task.id}`}
                    type="button"
                    onClick={() => open(task.project_path, { taskId: task.id })}
                    className="flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left text-xs hover:bg-foreground/5"
                  >
                    {avatar(task.bot_id)}
                    <span className="font-mono text-[11px] text-muted-foreground">
                      task-{task.id}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      <InlineCode text={task.title} />{" "}
                      <span className="text-[11px] text-muted-foreground">
                        · {where(task.bot_id, task.project_path)}
                      </span>
                    </span>
                    <span className="text-[10px] tracking-wide text-muted-foreground uppercase">
                      {STATUS_LABELS[task.status]}
                    </span>
                    <LiveChip task={task} />
                  </button>
                ))}
              </div>
            ))}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-4">
          <div className="usage-pane rounded-2xl p-4">
            <div className="mb-2 text-sm font-semibold">
              Bots <span className="font-normal text-muted-foreground">· cost this week</span>
            </div>
            {bots.map((g, i) => {
              const s = state(g);
              return (
                <button
                  key={g.bot.id}
                  type="button"
                  onClick={() => open(g.bot.project_path, { botId: g.bot.id })}
                  className={cn(
                    "flex w-full cursor-pointer items-center gap-3 rounded-lg px-1.5 py-2 text-left hover:bg-foreground/5",
                    g.paused && "opacity-60",
                  )}
                >
                  <BotAvatar bot={g.bot} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold">
                      {g.bot.name}{" "}
                      <span className="text-[11.5px] font-normal text-muted-foreground">
                        {projectName(g.bot.project_path)}
                      </span>
                    </div>
                    <div className="truncate text-[11.5px] text-muted-foreground">
                      {lastLine(g)}
                    </div>
                  </div>
                  <span className={cn("text-[11.5px]", s.className)}>{s.label}</span>
                  <Spark values={g.cost} max={max} />
                  <span className="w-14 text-right font-mono text-xs">{formatCost(week[i])}</span>
                  <ChevronRight className="size-3.5 text-muted-foreground" />
                </button>
              );
            })}
          </div>
          <div className="usage-pane rounded-2xl p-4">
            <div className="mb-2 text-sm font-semibold">Today</div>
            {today.length === 0 ? (
              <Empty>Nothing yet today.</Empty>
            ) : (
              today.map((event, i) => (
                <div key={i} className="flex items-center gap-2.5 py-1.5 text-xs">
                  <span className="w-16 shrink-0 font-mono whitespace-nowrap text-muted-foreground">
                    {formatTimeOfDay(event.at)}
                  </span>
                  {avatar(event.bot_id)}
                  <span className="min-w-0 truncate">
                    <b>{byId.get(event.bot_id)?.bot.name}</b> <InlineCode text={eventText(event)} />
                  </span>
                  {event.kind === "tidied_memory" && (
                    <UndoTidy
                      projectId={
                        projectOf(byId.get(event.bot_id)?.bot.project_path ?? "")?.project_id
                      }
                      botId={event.bot_id}
                    />
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </>
  );
}

function UndoTidy({ projectId, botId }: { projectId?: number | null; botId: string }) {
  const undo = useUndoMemoryTidyMutation();
  if (projectId == null) return null;
  return (
    <Button
      variant="ghost"
      size="xs"
      className="ml-auto text-xs"
      disabled={undo.isPending}
      onClick={() => undo.mutate({ projectId, botId })}
    >
      Undo
    </Button>
  );
}

function Empty({ children }: { children: string }) {
  return <p className="px-1 py-2 text-xs text-muted-foreground">{children}</p>;
}
