import { useState, type ComponentType } from "react";
import { usePendingBotId } from "@/store/navigationStore";
import {
  BookOpen,
  Bot,
  ChevronDown,
  Cog,
  LayoutTemplate,
  MessageSquareText,
  Plus,
} from "lucide-react";
import { motion } from "framer-motion";
import { McpIcon } from "@/components/common/icons/McpIcon";
import { Button } from "@/ui/button";
import { ButtonGroup } from "@/ui/button-group";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { AutomationsPanel, type AutomationsTab } from "./automations/AutomationsPanel";
import { BotsPanel } from "./bots/BotsPanel";
import { McpPanel, type McpDraft } from "./mcp/McpPanel";
import { PromptsPanel } from "./prompts/PromptsPanel";
import { SkillsPanel } from "./skills/SkillsPanel";
import { TemplatesPanel } from "./templates/TemplatesPanel";
import { automationFieldsOf, type TemplateCard } from "./templates/templates";
import type { Automation, ConnectionKey, Prompt, SkillInfo } from "@/types/bindings";

type Section = "automations" | "bots" | "prompts" | "skills" | "mcp";

const TITLES: Record<Section, string> = {
  automations: "Automations",
  bots: "Bots",
  prompts: "Prompts",
  skills: "Skills",
  mcp: "MCP servers",
};

function NavItem({
  icon: Icon,
  label,
  active,
  onClick,
}: {
  icon: ComponentType<{ className?: string }>;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex items-center gap-2 rounded-[10px] px-2.5 py-1.5 text-left",
        active ? "text-foreground" : "text-muted-foreground hover:bg-foreground/7",
      )}
    >
      {active && (
        <motion.span
          layoutId="collections-nav-pill"
          className="absolute inset-0 rounded-[10px] bg-accent/10"
          transition={{ type: "spring", stiffness: 400, damping: 35 }}
        />
      )}
      <Icon className={cn("relative size-3.5 shrink-0", active && "text-accent")} />
      <span className="relative truncate text-xs font-medium">{label}</span>
    </button>
  );
}

/**
 * The project's reusable pieces: automations and prompts, and the skills and MCP servers its agents
 * get. Skills and MCP servers belong to the connection's machine rather than to the project, so
 * every project on that connection shares them.
 *
 * Same shape as the other views: `bg-card` all the way up, an action bar across the top carrying
 * the section's primary action, and the content inset behind a rounded top-left corner so the bar
 * and the sidebar read as one surface. The editor's open state and the tab are held here rather
 * than in the panel because the buttons that change them live in that bar and on the template
 * cards.
 */
export function CollectionsView({
  projectId,
  projectPath,
  connection,
}: {
  projectId: number;
  projectPath: string;
  connection: ConnectionKey;
}) {
  const [section, setSection] = useState<Section>("automations");
  // A link to a bot opens Bots; `BotsPanel` opens the bot and clears the link.
  const pendingBotId = usePendingBotId();
  if (pendingBotId && section !== "bots") setSection("bots");
  const [tab, setTab] = useState<AutomationsTab>("dashboard");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Automation | null>(null);
  const [seed, setSeed] = useState<Partial<Automation> | null>(null);

  const [promptEditorOpen, setPromptEditorOpen] = useState(false);
  const [editingPrompt, setEditingPrompt] = useState<Prompt | null>(null);
  const [newPromptShared, setNewPromptShared] = useState(false);

  const [skillEditorOpen, setSkillEditorOpen] = useState(false);
  const [editingSkill, setEditingSkill] = useState<SkillInfo | null>(null);
  const [mcpDraft, setMcpDraft] = useState<McpDraft | null>(null);
  const [creatingBot, setCreatingBot] = useState(false);

  function openSkillEditor(skill: SkillInfo | null) {
    setEditingSkill(skill);
    setSkillEditorOpen(true);
  }

  // A new prompt goes to the collection it was started from: the bar's button means this project.
  function openPromptEditor(prompt: Prompt | null, shared = false) {
    setEditingPrompt(prompt);
    setNewPromptShared(shared);
    setPromptEditorOpen(true);
  }

  function openEditor(automation: Automation | null) {
    setEditing(automation);
    setSeed(null);
    setEditorOpen(true);
  }

  // A template is used over the Dashboard, so the new automation is in view once saved.
  function startFromTemplate(card: TemplateCard) {
    setTab("dashboard");
    setEditing(null);
    setSeed(automationFieldsOf(card.name, card.body));
    setEditorOpen(true);
  }

  return (
    <div className="flex h-full flex-col">
      {/* No bottom border: the inset pane's own `border-t` is the seam, and it starts after the
          rounded corner so no line runs under the sidebar. */}
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 px-4">
        <span className="text-sm font-medium">{TITLES[section]}</span>
        {section === "bots" ? (
          <Button
            size="sm"
            className="h-8 rounded-xl px-4 bg-clip-border text-xs"
            onClick={() => setCreatingBot(true)}
          >
            <Plus className="mr-1 size-3.5" />
            New bot
          </Button>
        ) : section === "skills" ? (
          <Button
            size="sm"
            className="h-8 rounded-xl px-4 bg-clip-border text-xs"
            onClick={() => openSkillEditor(null)}
          >
            <Plus className="mr-1 size-3.5" />
            New skill
          </Button>
        ) : section === "mcp" ? (
          <Button
            size="sm"
            className="h-8 rounded-xl px-4 bg-clip-border text-xs"
            onClick={() => setMcpDraft({ editing: null, seed: null })}
          >
            <Plus className="mr-1 size-3.5" />
            New MCP server
          </Button>
        ) : section === "prompts" ? (
          <Button
            size="sm"
            className="h-8 rounded-xl px-4 bg-clip-border text-xs"
            onClick={() => openPromptEditor(null)}
          >
            <Plus className="mr-1 size-3.5" />
            New prompt
          </Button>
        ) : (
          <ButtonGroup>
            <Button
              size="sm"
              className="h-8 rounded-xl px-4 bg-clip-border text-xs"
              onClick={() => openEditor(null)}
            >
              <Plus className="mr-1 size-3.5" />
              New automation
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label="New automation from a template"
                render={<Button size="sm" className="h-8 rounded-r-xl! bg-clip-border px-1.5!" />}
              >
                <ChevronDown className="size-3.5" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-auto max-w-80 whitespace-nowrap">
                <DropdownMenuItem className="text-xs" onClick={() => setTab("templates")}>
                  <LayoutTemplate className="size-3.5 text-muted-foreground" />
                  From templates
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </ButtonGroup>
        )}
      </div>

      <div className="flex min-h-0 flex-1">
        <nav className="flex w-56 shrink-0 flex-col gap-0.5 px-2 pb-3">
          <p className="px-2.5 pb-1 text-[11px] uppercase tracking-[0.14em] text-muted-foreground/70">
            Collections
          </p>
          <NavItem
            icon={Cog}
            label="Automations"
            active={section === "automations"}
            onClick={() => {
              setSection("automations");
              setTab("dashboard");
            }}
          />
          <NavItem
            icon={Bot}
            label="Bots"
            active={section === "bots"}
            onClick={() => setSection("bots")}
          />
          <NavItem
            icon={MessageSquareText}
            label="Prompts"
            active={section === "prompts"}
            onClick={() => setSection("prompts")}
          />
          <NavItem
            icon={BookOpen}
            label="Skills"
            active={section === "skills"}
            onClick={() => setSection("skills")}
          />
          <NavItem
            icon={McpIcon}
            label="MCP servers"
            active={section === "mcp"}
            onClick={() => setSection("mcp")}
          />
        </nav>

        {/* The inset surface is the panel's own, not this one's: it rounds away from the runs
            column when that is open, which this cannot know. Same shape as Worktrees. */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {section === "bots" ? (
            <BotsPanel
              projectId={projectId}
              projectPath={projectPath}
              connection={connection}
              creating={creatingBot}
              onCreatingChange={setCreatingBot}
            />
          ) : section === "skills" ? (
            <SkillsPanel
              connection={connection}
              projectPath={projectPath}
              editorOpen={skillEditorOpen}
              onEditorOpenChange={setSkillEditorOpen}
              editing={editingSkill}
              onEdit={openSkillEditor}
            />
          ) : section === "mcp" ? (
            <McpPanel
              connection={connection}
              projectPath={projectPath}
              draft={mcpDraft}
              onDraftChange={setMcpDraft}
            />
          ) : section === "prompts" ? (
            <PromptsPanel
              projectId={projectId}
              editorOpen={promptEditorOpen}
              onEditorOpenChange={setPromptEditorOpen}
              editing={editingPrompt}
              newShared={newPromptShared}
              onEdit={openPromptEditor}
              onNew={(shared) => openPromptEditor(null, shared)}
            />
          ) : (
            <AutomationsPanel
              projectId={projectId}
              projectPath={projectPath}
              connection={connection}
              editorOpen={editorOpen}
              onEditorOpenChange={setEditorOpen}
              editing={editing}
              seed={seed}
              onEdit={openEditor}
              onNew={() => openEditor(null)}
              onBrowseTemplates={() => setTab("templates")}
              tab={tab}
              onTabChange={setTab}
              templates={
                <TemplatesPanel
                  projectId={projectId}
                  projectPath={projectPath}
                  connection={connection}
                  kind="automation"
                  onUse={startFromTemplate}
                />
              }
            />
          )}
        </div>
      </div>
    </div>
  );
}
