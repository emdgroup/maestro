import { useEffect, useRef, useState } from "react";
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
import { Tooltip, TooltipContent, TooltipTrigger } from "@/ui/tooltip";
import { cn } from "@/lib/utils";
import { AgentConfigFields } from "@/components/common/agent-config/AgentConfigFields";
import { BotAvatar } from "@/components/common/BotAvatar";
import { botSeed, newBotSeed } from "@/components/common/botFace";
import { useBotsQuery } from "@/services/bot.service";
import { useProjectSettings } from "@/services/project.service";
import { localTimezone } from "@/lib/format-utils";
import { randomPersonality } from "./personality";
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
  /** Appended to its SOUL.md under "## Personality"; empty adds nothing. */
  personality: string;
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
    title: "",
    purpose: "",
    mascot: newBotSeed(others.map(botSeed)),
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
 * A bot's own fields, shared by the create dialog and the bot page's Settings tab. Name, face and
 * personality are its identity, so only creating sets them; afterwards the purpose is only the
 * line lists show, since SOUL.md (its Soul tab) is what it was seeded into.
 */
export function BotFields({
  bot,
  agents,
  projectId,
  projectPath,
  connection,
  runsOnOpen: startOpen = false,
  onChange,
  personality,
  onPersonality,
}: {
  bot: Bot;
  agents: Array<{ id: string; name: string }>;
  projectId: number;
  projectPath: string;
  connection: ConnectionKey;
  /** Whether Runs on starts open. It always does for a bot with no agent yet. */
  runsOnOpen?: boolean;
  onChange: (patch: Partial<Bot>) => void;
  /** Given only while creating, which also shows the name and face. */
  personality?: string;
  onPersonality?: (personality: string) => void;
}) {
  const [runsOnOpen, setRunsOnOpen] = useState(startOpen || bot.agent_id === "");
  const creating = personality !== undefined && onPersonality !== undefined;
  const { data: bots } = useBotsQuery(projectId);
  // A throwaway face shown while the dice roll; null once they settle.
  const [rolling, setRolling] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  // Flicks through random faces, slowing down for about 1.5s, then lands on the new one.
  const newFace = () => {
    if (rolling) return;
    const mascot = newBotSeed((bots ?? []).filter((b) => b.id !== bot.id).map(botSeed));
    const roll = (delay: number) => {
      if (delay > 300) {
        setRolling(null);
        onChange({ mascot });
        return;
      }
      setRolling(Math.random().toString(36).slice(2));
      timer.current = setTimeout(() => roll(delay * 1.25), delay);
    };
    roll(40);
  };
  return (
    <div className="min-w-0 space-y-4">
      {creating && (
        <div className="flex items-center gap-2">
          <BotAvatar bot={rolling ? { mascot: rolling } : bot} size="lg" />
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Change avatar"
                  onClick={newFace}
                />
              }
            >
              <Dices />
            </TooltipTrigger>
            <TooltipContent>Change avatar</TooltipContent>
          </Tooltip>
          <label className="block min-w-0 flex-1 space-y-1">
            <span className="field-label">Name</span>
            <Input
              value={bot.name}
              placeholder="Give it a name"
              onChange={(e) => onChange({ name: e.target.value })}
              className="h-8 text-xs"
            />
          </label>
        </div>
      )}

      <label className="block space-y-1">
        <span className="field-label">Role</span>
        <Input
          value={bot.title}
          onChange={(e) => onChange({ title: e.target.value })}
          className="h-8 text-xs"
        />
        <span className="block text-[11px] text-muted-foreground/70">
          What it does, such as &ldquo;PR reviewer&rdquo;. Shown when its face is hovered, and other
          bots can hand it work by it.
        </span>
      </label>

      <label className="block space-y-1">
        <span className="field-label">{creating ? "Purpose" : "Description"}</span>
        <Textarea
          value={bot.purpose}
          onChange={(e) => onChange({ purpose: e.target.value })}
          className="min-h-20 text-xs"
        />
        <span className="block text-[11px] text-muted-foreground/70">
          {creating
            ? "What it is for, and what it may and may not do. Starts its SOUL.md, which you can rewrite on its page."
            : "The line bot lists show. Changing it leaves SOUL.md alone: who the bot is lives there, on the Soul tab."}
        </span>
      </label>

      {creating && (
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="field-label">Personality</span>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Change personality"
                    onClick={() => onPersonality(randomPersonality())}
                  />
                }
              >
                <Dices />
              </TooltipTrigger>
              <TooltipContent>Change personality</TooltipContent>
            </Tooltip>
          </div>
          <Textarea
            aria-label="Personality"
            value={personality}
            onChange={(e) => onPersonality(e.target.value)}
            className="min-h-16 text-xs"
          />
          <span className="block text-[11px] text-muted-foreground/70">
            Added to its SOUL.md: how it talks and what it is like to work with.
          </span>
        </div>
      )}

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
  const [personality, setPersonality] = useState(randomPersonality);

  const startFrom = (next: BotTemplate | null) => {
    setTemplate(next);
    setAutomationsOn(next?.automations.map(() => true) ?? []);
    setLookAround(next?.patrolOn ?? false);
    setDraft((prev) => ({
      ...prev,
      title: next?.title ?? "",
      purpose: next?.purpose ?? "",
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
      setPersonality(randomPersonality());
    }
  }
  if (open && !draft.agent_id && defaultAgent) {
    setDraft((prev) => ({ ...prev, agent_id: defaultAgent }));
  }

  const patch = (fields: Partial<Bot>) => setDraft((prev) => ({ ...prev, ...fields }));
  const canSave = [draft.name, draft.title, draft.agent_id].every((field) => field.trim() !== "");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>New bot</DialogTitle>
          <DialogDescription>
            A bot is a named agent with one purpose in this project. It keeps a memory and does its
            jobs on its own.
          </DialogDescription>
        </DialogHeader>
        {/* Only the body scrolls, edge to edge, so the bar stays clear of the rounded corners. */}
        <div className="-mx-6 -my-1 min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-1">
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
                    {card.title}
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
            personality={personality}
            onPersonality={setPersonality}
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
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!canSave}
            onClick={() => {
              const bot = {
                ...draft,
                name: draft.name.trim(),
                title: draft.title.trim(),
                purpose: draft.purpose.trim(),
              };
              onCreate({
                bot,
                skills: template?.skills ?? [],
                automations: template ? templateAutomations(template, bot, automationsOn) : [],
                lookAround,
                patrolFocus: template?.patrolFocus ?? bot.purpose,
                memoryUpkeep,
                personality: personality.trim(),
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
