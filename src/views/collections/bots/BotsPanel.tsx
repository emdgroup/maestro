import { useEffect, useState } from "react";
import { AnimatePresence } from "framer-motion";
import {
  Bot as BotIcon,
  Brain,
  ChevronRight,
  Eye,
  MessageCircleQuestion,
  MessageSquare,
} from "lucide-react";
import { toast } from "sonner";
import { RevealRow } from "@/components/common/Reveal";
import { BotAvatar } from "@/components/common/BotAvatar";
import { Button } from "@/ui/button";
import { useAsksQuery, useBotsQuery, useCreateBotMutation } from "@/services/bot.service";
import {
  useAutomationRunsQuery,
  useAutomationsQuery,
  useBotSettingsQuery,
} from "@/services/automation.service";
import { useActiveSessionsQuery, useAgentDiscoveryQuery } from "@/services/execution.service";
import { formatTimeAgoCompact, plural } from "@/lib/format-utils";
import { useNow } from "@/hooks/useNow";
import { BotEditorDialog, describeRunsOn } from "./BotEditorDialog";
import { BotPage } from "./BotPage";
import { describeSchedule } from "../automations/schedule";
import { useNewSessionAs } from "@/hooks/useNewSessionAs";
import { useNavigationActions, usePendingBotId } from "@/store/navigationStore";
import type { ConnectionKey } from "@/types/bindings";

const LINK = "cursor-pointer font-medium text-accent underline-offset-2 hover:underline";
const CHIP = "rounded bg-foreground/7 px-1.5 py-0.5";

/** A schedule as the rest of a sentence: `at 08:00, on Monday through Friday`. */
const sentence = (cron: string | null | undefined) => {
  const text = describeSchedule(cron);
  return text.charAt(0).toLowerCase() + text.slice(1);
};

/**
 * The project's bots: one row each, and the bot's page in place of the list once one is opened.
 * The create dialog's open state comes from the view, whose action bar has the New bot button.
 */
export function BotsPanel({
  projectId,
  projectPath,
  connection,
  creating,
  onCreatingChange,
}: {
  projectId: number;
  projectPath: string;
  connection: ConnectionKey;
  creating: boolean;
  onCreatingChange: (open: boolean) => void;
}) {
  const { data: bots } = useBotsQuery(projectId);
  const { data: automations } = useAutomationsQuery(projectId);
  const { data: settings } = useBotSettingsQuery(projectId);
  const { data: runs } = useAutomationRunsQuery(projectId);
  const { data: sessions } = useActiveSessionsQuery(projectId);
  const { data: asks } = useAsksQuery(projectId);
  const { data: discovery } = useAgentDiscoveryQuery(connection);
  const create = useCreateBotMutation();
  const newSession = useNewSessionAs(projectId, projectPath, connection);
  const agents = discovery?.agents ?? [];
  const [openId, setOpenId] = useState<string | null>(null);
  // A link to a bot, from the new suggestions toast: opened in the same frame, cleared after.
  const pendingBotId = usePendingBotId();
  const { clearPendingBot } = useNavigationActions();
  if (pendingBotId && openId !== pendingBotId) setOpenId(pendingBotId);
  useEffect(() => {
    if (pendingBotId) clearPendingBot();
  }, [pendingBotId, clearPendingBot]);
  const open = bots?.find((bot) => bot.id === openId);
  const now = useNow(30_000);

  const dialog = (
    <BotEditorDialog
      open={creating}
      onOpenChange={onCreatingChange}
      projectId={projectId}
      projectPath={projectPath}
      connection={connection}
      agents={agents}
      onCreate={(created) =>
        create.mutate(
          { projectId, connection, projectPath, ...created },
          {
            onSuccess: (saved) => {
              toast.success(`Created ${saved.name}`);
              setOpenId(saved.id);
            },
          },
        )
      }
    />
  );

  if (open) {
    return (
      <>
        <BotPage
          bot={open}
          projectId={projectId}
          projectPath={projectPath}
          connection={connection}
          agents={agents}
          onBack={() => setOpenId(null)}
        />
        {dialog}
      </>
    );
  }

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col rounded-t-xl border-x border-t inner-glass">
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        {(bots ?? []).length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
            <BotIcon className="size-8 text-muted-foreground/40" />
            <p className="text-sm font-medium">No bots yet</p>
            <p className="max-w-md text-xs leading-relaxed text-muted-foreground">
              A bot is a named agent for one job in this project: it keeps a memory across sessions
              and owns its automations.{" "}
              <button type="button" onClick={() => onCreatingChange(true)} className={LINK}>
                Create one
              </button>
              .
            </p>
          </div>
        ) : (
          <div className="usage-pane divide-y divide-foreground/7 rounded-[14px]">
            <AnimatePresence initial={false}>
              {(bots ?? []).map((bot) => {
                const own = (automations?.automations ?? []).filter((a) => a.bot_id === bot.id);
                const ids = new Set(own.map((a) => a.id));
                const lastRun = (runs ?? [])
                  .filter((run) => ids.has(run.automation_id))
                  .map((run) => run.started_at)
                  .sort()
                  .pop();
                const live = (sessions ?? []).some((s) => s.bot_id === bot.id);
                const questions = (asks ?? []).filter((ask) => ask.bot_id === bot.id).length;
                const setting = (kind: string) =>
                  (settings ?? []).find((a) => a.bot_id === bot.id && a.kind === kind && a.enabled);
                const look = setting("look_around");
                const tidy = setting("memory_tidy");
                return (
                  <RevealRow key={bot.id}>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={(event) => {
                        if ((event.target as HTMLElement).closest("button")) return;
                        setOpenId(bot.id);
                      }}
                      onKeyDown={(event) => event.key === "Enter" && setOpenId(bot.id)}
                      className="flex cursor-pointer items-center gap-3 px-4 py-3 transition-colors hover:bg-foreground/7"
                    >
                      <BotAvatar color={bot.color} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium">{bot.name}</span>
                          {live && (
                            <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-600">
                              ● in a session
                            </span>
                          )}
                          {questions > 0 && (
                            <span className="flex shrink-0 items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-600">
                              <MessageCircleQuestion className="size-3" />
                              {plural(questions, "question")} for you
                            </span>
                          )}
                        </div>
                        {bot.purpose && (
                          <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                            {bot.purpose}
                          </p>
                        )}
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                          <span className={CHIP}>{describeRunsOn(bot, agents)}</span>
                          <span className={CHIP}>{plural(own.length, "automation")}</span>
                          <span className={`${CHIP} inline-flex items-center gap-1`}>
                            <Eye className="size-3" />
                            {look ? `Looks around ${sentence(look.cron)}` : "Look-around off"}
                          </span>
                          <span className={`${CHIP} inline-flex items-center gap-1`}>
                            <Brain className="size-3" />
                            {!tidy
                              ? "Memory upkeep off"
                              : tidy.cron === "0 3 * * *"
                                ? "Memory tidied nightly"
                                : tidy.cron === "0 3 * * 1"
                                  ? "Memory tidied weekly"
                                  : `Memory tidied ${sentence(tidy.cron)}`}
                          </span>
                          {lastRun && <span>last run {formatTimeAgoCompact(lastRun, now)}</span>}
                        </div>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        className="shrink-0 text-xs"
                        disabled={newSession.starting}
                        onClick={() => newSession.start(bot)}
                      >
                        <MessageSquare className="size-3" />
                        New session
                      </Button>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                    </div>
                  </RevealRow>
                );
              })}
            </AnimatePresence>
          </div>
        )}
        <p className="px-0.5 text-[11px] text-muted-foreground/70">
          A bot lives in <span className="font-mono">.maestro/bots/&lt;name&gt;/</span> on the
          machine this project is on. Its automations are ordinary automations: they also show on
          the Automations page, under the bot's name.
        </p>
      </div>
      {dialog}
    </div>
  );
}
