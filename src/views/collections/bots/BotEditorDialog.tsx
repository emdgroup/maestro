import { useState } from "react";
import { BookOpen, ChevronDown, Dices, Plus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/ui/dialog";
import { Button } from "@/ui/button";
import { Input } from "@/ui/input";
import { Textarea } from "@/ui/textarea";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/ui/collapsible";
import { Switch } from "@/ui/switch";
import { cn } from "@/lib/utils";
import { AgentConfigFields } from "@/components/common/agent-config/AgentConfigFields";
import { BOT_COLORS, BotAvatar, type BotColor } from "@/components/common/BotAvatar";
import { botSeed, newBotSeed } from "@/components/common/botFace";
import { useBotsQuery } from "@/services/bot.service";
import { useProjectSettings } from "@/services/project.service";
import { localTimezone } from "@/lib/format-utils";
import { BOT_TEMPLATES, type BotTemplate } from "./templates/bot-templates";
import type { Automation, Bot, ConnectionKey } from "@/types/bindings";

/** What Create hands over: the bot and everything it comes with. */
export interface NewBot {
  bot: Bot;
  skills: Array<{ name: string; contents: string }>;
  automations: Automation[];
  lookAround: boolean;
  /** What the patrol looks at: the template's focus, or the bot's purpose. */
  patrolFocus: string;
  memoryUpkeep: boolean;
}

/** A template's automations as the bot's own, on its agent, in the repository. */
function templateAutomations(template: BotTemplate, bot: Bot, on: boolean[]): Automation[] {
  return template.automations.map((automation, i) => ({
    id: `automation-${crypto.randomUUID().replace(/-/g, "")}`,
    project_path: "",
    next_due_at: null,
    name: automation.name,
    prompt: automation.prompt,
    agent_id: bot.agent_id,
    model: bot.model ?? null,
    permission_mode: bot.permission_mode ?? null,
    effort: bot.effort ?? null,
    cron: automation.cron,
    timezone: localTimezone(),
    enabled: on[i] ?? true,
    workspace: { mode: "repository" },
    webhook_enabled: false,
    webhook_overlap: "refuse",
    bot_id: bot.id,
    kind: "plain",
    check: automation.check ?? null,
  }));
}

/** One line of "Comes with": a switch, what it is, and when it runs. */
function ComesWith({
  label,
  when,
  on,
  onChange,
}: {
  label: string;
  when: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2.5 text-xs">
      <Switch
        size="sm"
        className="data-unchecked:bg-muted data-unchecked:border-border/50"
        checked={on}
        onCheckedChange={onChange}
        aria-label={label}
      />
      <span>{label}</span>
      <span className="min-w-0 truncate text-[11px] text-muted-foreground">{when}</span>
    </label>
  );
}

/** A bot to fill in, with a face none of `others` wears. */
export function blankBot(agentId: string, others: Bot[] = []): Bot {
  return {
    id: `bot-${Date.now().toString(36)}`,
    // Filled in by the server, which resolves the path and makes the slug on the first save.
    project_path: "",
    name: "",
    purpose: "",
    mascot: newBotSeed(others.map(botSeed)),
    color: "violet",
    agent_id: agentId,
    model: null,
    permission_mode: null,
    effort: null,
  };
}

/** Who runs a bot, said in one line: agent, model, effort, mode. */
export function describeRunsOn(bot: Bot, agents: Array<{ id: string; name: string }>): string {
  return [
    agents.find((a) => a.id === bot.agent_id)?.name ?? bot.agent_id,
    bot.model,
    bot.effort,
    bot.permission_mode,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * A bot's own fields: name, picture, purpose, and the agent settings its sessions start with. Shared
 * by the create dialog and the bot page's Settings tab.
 */
export function BotFields({
  bot,
  agents,
  projectId,
  projectPath,
  connection,
  runsOnOpen: startOpen = false,
  onChange,
}: {
  bot: Bot;
  agents: Array<{ id: string; name: string }>;
  projectId: number;
  projectPath: string;
  connection: ConnectionKey;
  /** Whether Runs on starts open. It always does for a bot with no agent yet. */
  runsOnOpen?: boolean;
  onChange: (patch: Partial<Bot>) => void;
}) {
  const [runsOnOpen, setRunsOnOpen] = useState(startOpen || bot.agent_id === "");
  const { data: bots } = useBotsQuery(projectId);
  const newFace = () =>
    onChange({
      mascot: newBotSeed((bots ?? []).filter((b) => b.id !== bot.id).map(botSeed)),
    });
  return (
    <div className="min-w-0 space-y-4">
      <div className="grid grid-cols-[1fr_auto] gap-4">
        <label className="block space-y-1">
          <span className="field-label">Name</span>
          <Input
            value={bot.name}
            onChange={(e) => onChange({ name: e.target.value })}
            placeholder="Scout"
            className="h-8 text-xs"
          />
        </label>
        <div className="space-y-1">
          <span className="field-label">Picture</span>
          <div className="flex gap-1.5" role="radiogroup" aria-label="Picture">
            {(Object.keys(BOT_COLORS) as BotColor[]).map((color) => (
              <button
                key={color}
                type="button"
                role="radio"
                aria-checked={bot.color === color}
                aria-label={color}
                onClick={() => onChange({ color })}
                className={cn(
                  "rounded-[9px] p-0.5 ring-offset-1 ring-offset-background",
                  bot.color === color ? "ring-2 ring-accent" : "opacity-70 hover:opacity-100",
                )}
              >
                <BotAvatar bot={{ ...bot, color }} size="sm" />
              </button>
            ))}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 gap-1 px-2 text-xs"
              title="Draw another face"
              onClick={newFace}
            >
              <Dices className="size-3.5" />
              New face
            </Button>
          </div>
        </div>
      </div>

      <label className="block space-y-1">
        <span className="field-label">Who it is and what it does</span>
        <Textarea
          value={bot.purpose}
          onChange={(e) => onChange({ purpose: e.target.value })}
          placeholder="Watches CI on main. Each morning, tells me what broke and whether it is flaky or real. Hands fixes to tasks and never merges anything."
          className="min-h-20 text-xs"
        />
        <span className="block text-[11px] text-muted-foreground/70">
          Starts its SOUL.md, which you can rewrite on its page.
        </span>
      </label>

      <Collapsible open={runsOnOpen} onOpenChange={setRunsOnOpen}>
        <CollapsibleTrigger className="flex w-full items-center gap-1.5 rounded-md px-1 py-1 text-left text-[11px] text-muted-foreground hover:text-foreground">
          <ChevronDown
            className={cn("size-3.5 transition-transform", !runsOnOpen && "-rotate-90")}
          />
          <span className="font-medium">Runs on</span>
        </CollapsibleTrigger>
        {!runsOnOpen && (
          <p className="truncate px-1 pl-6 text-[11px] text-muted-foreground/70">
            {describeRunsOn(bot, agents) || "no agent"}
          </p>
        )}
        {/* Kept mounted: the fields probe the agent and reset what it does not offer. */}
        <CollapsibleContent keepMounted className="space-y-4 px-1 pt-3">
          <AgentConfigFields
            value={bot}
            label={bot.name || "this bot"}
            agents={agents}
            projectId={projectId}
            projectPath={projectPath}
            connection={connection}
            readOnly={false}
            onChange={onChange}
          />
          <p className="text-[11px] text-muted-foreground/70">
            Defaults: a new job of the bot starts from them, and so does a session started as it.
            Each can be changed afterwards.
          </p>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

/** Create a bot. Editing one is the Settings tab of its page. */
export function BotEditorDialog({
  open,
  onOpenChange,
  projectId,
  projectPath,
  connection,
  agents,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: number;
  projectPath: string;
  connection: ConnectionKey;
  agents: Array<{ id: string; name: string }>;
  onCreate: (created: NewBot) => void;
}) {
  const { data: projectSettings } = useProjectSettings(projectId);
  const defaultAgent = projectSettings?.default_agent ?? "";
  const { data: bots } = useBotsQuery(projectId);
  const [draft, setDraft] = useState<Bot>(() => blankBot(defaultAgent, bots));
  const [template, setTemplate] = useState<BotTemplate | null>(null);
  const [automationsOn, setAutomationsOn] = useState<boolean[]>([]);
  const [lookAround, setLookAround] = useState(false);
  const [memoryUpkeep, setMemoryUpkeep] = useState(true);

  const startFrom = (next: BotTemplate | null) => {
    setTemplate(next);
    setAutomationsOn(next?.automations.map(() => true) ?? []);
    setLookAround(next?.patrolOn ?? false);
    setDraft((prev) => ({
      ...prev,
      name: next?.name ?? "",
      purpose: next?.purpose ?? "",
      color: next?.color ?? "violet",
    }));
  };

  // Reopening starts blank rather than on what was abandoned. Adjusted during render, as the
  // automation editor does, so no frame shows the previous draft.
  const [wasOpen, setWasOpen] = useState(false);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setDraft(blankBot(defaultAgent, bots));
      setTemplate(null);
      setAutomationsOn([]);
      setLookAround(false);
      setMemoryUpkeep(true);
    }
  }
  if (open && !draft.agent_id && defaultAgent) {
    setDraft((prev) => ({ ...prev, agent_id: defaultAgent }));
  }

  const patch = (fields: Partial<Bot>) => setDraft((prev) => ({ ...prev, ...fields }));
  const canSave = draft.name.trim() !== "" && draft.agent_id.trim() !== "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New bot</DialogTitle>
          <DialogDescription>
            A bot is a named agent with one purpose in this project. It keeps a memory and does its
            jobs on its own.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <span className="field-label">Start from</span>
          <div className="grid grid-cols-3 gap-2">
            {BOT_TEMPLATES.map((card) => (
              <button
                key={card.key}
                type="button"
                aria-pressed={template?.key === card.key}
                onClick={() => startFrom(card)}
                className={cn(
                  "flex flex-col gap-1 rounded-[10px] border p-2.5 text-left transition-colors",
                  template?.key === card.key
                    ? "border-accent bg-accent/10"
                    : "border-foreground/10 hover:bg-foreground/5",
                )}
              >
                <span className="flex items-center gap-1.5 text-xs font-medium">
                  <BotAvatar bot={{ mascot: card.key, color: card.color }} size="xs" />
                  {card.name}
                </span>
                <span className="text-[11px] leading-snug text-muted-foreground">
                  {card.summary}
                </span>
              </button>
            ))}
            <button
              type="button"
              aria-pressed={template === null}
              onClick={() => startFrom(null)}
              className={cn(
                "col-span-3 flex items-center gap-1.5 rounded-[10px] border border-dashed p-2.5 text-xs",
                template === null
                  ? "border-accent bg-accent/10"
                  : "border-foreground/15 text-muted-foreground hover:bg-foreground/5",
              )}
            >
              <Plus className="size-3.5" />
              Start from scratch
            </button>
          </div>
        </div>
        {/* Keyed by the draft, so "Runs on" opens again for a new bot with no agent. */}
        <BotFields
          key={draft.id}
          bot={draft}
          agents={agents}
          projectId={projectId}
          projectPath={projectPath}
          connection={connection}
          onChange={patch}
        />
        <div className="space-y-2">
          <span className="field-label">Comes with</span>
          {template?.automations.map((automation, i) => (
            <ComesWith
              key={automation.name}
              label={automation.name}
              when={automation.when}
              on={automationsOn[i] ?? true}
              onChange={(on) =>
                setAutomationsOn((prev) => prev.map((was, j) => (j === i ? on : was)))
              }
            />
          ))}
          <ComesWith
            label="Patrol"
            when="every 4 h on weekdays · read-only"
            on={lookAround}
            onChange={setLookAround}
          />
          <ComesWith
            label="Memory upkeep"
            when="nightly after 03:00"
            on={memoryUpkeep}
            onChange={setMemoryUpkeep}
          />
          {template?.skills.map((skill) => (
            <div key={skill.name} className="flex items-center gap-2.5 text-xs">
              <BookOpen className="size-3.5 text-muted-foreground" />
              <span>Skill</span>
              <span className="rounded-md bg-foreground/7 px-1.5 py-0.5 font-mono text-[11px]">
                {skill.name}
              </span>
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!canSave}
            onClick={() => {
              const bot = { ...draft, name: draft.name.trim(), purpose: draft.purpose.trim() };
              onCreate({
                bot,
                skills: template?.skills ?? [],
                automations: template ? templateAutomations(template, bot, automationsOn) : [],
                lookAround,
                patrolFocus: template?.patrolFocus ?? bot.purpose,
                memoryUpkeep,
              });
              onOpenChange(false);
            }}
          >
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
