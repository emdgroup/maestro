import { useState } from "react";
import { ChevronDown } from "lucide-react";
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
import { cn } from "@/lib/utils";
import { AgentConfigFields } from "@/components/common/agent-config/AgentConfigFields";
import { BOT_COLORS, BotAvatar, type BotColor } from "@/components/common/BotAvatar";
import { useProjectSettings } from "@/services/project.service";
import type { Bot, ConnectionKey } from "@/types/bindings";

export function blankBot(agentId: string): Bot {
  return {
    id: `bot-${Date.now().toString(36)}`,
    // Filled in by the server, which resolves the path and makes the slug on the first save.
    project_path: "",
    name: "",
    purpose: "",
    mascot: "face",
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
  onChange,
}: {
  bot: Bot;
  agents: Array<{ id: string; name: string }>;
  projectId: number;
  projectPath: string;
  connection: ConnectionKey;
  onChange: (patch: Partial<Bot>) => void;
}) {
  const [runsOnOpen, setRunsOnOpen] = useState(bot.agent_id === "");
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
                <BotAvatar color={color} size="sm" />
              </button>
            ))}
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
            Defaults: a new automation of the bot starts from them, and so does a session started as
            it. Each can be changed afterwards.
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
  onCreate: (bot: Bot) => void;
}) {
  const { data: projectSettings } = useProjectSettings(projectId);
  const defaultAgent = projectSettings?.default_agent ?? "";
  const [draft, setDraft] = useState<Bot>(() => blankBot(defaultAgent));

  // Reopening starts blank rather than on what was abandoned. Adjusted during render, as the
  // automation editor does, so no frame shows the previous draft.
  const [wasOpen, setWasOpen] = useState(false);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) setDraft(blankBot(defaultAgent));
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
            A bot is a named agent for one job in this project. It keeps a memory and owns its
            automations.
          </DialogDescription>
        </DialogHeader>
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
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!canSave}
            onClick={() => {
              onCreate({ ...draft, name: draft.name.trim(), purpose: draft.purpose.trim() });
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
