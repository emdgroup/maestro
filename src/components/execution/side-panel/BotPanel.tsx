import { useQueryClient } from "@tanstack/react-query";
import { Brain, ChevronRight, Eye } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/ui/button";
import { BotAvatar } from "@/components/common/BotAvatar";
import {
  connectionQueryKeys,
  useConnectionFilesQuery,
  useListDirContents,
  useWriteFile,
} from "@/services/connection.service";
import { useAutomationRunsQuery, useLookAroundQuery } from "@/services/automation.service";
import { useLookAroundNow } from "@/hooks/useLookAroundNow";
import { botRunName } from "@/hooks/useLookAroundNow";
import { useAsksQuery } from "@/services/bot.service";
import { useNavigate } from "@/store/navigationStore";
import { botHome, memoryLines, withoutLine, type MemoryLine } from "@/lib/bot-memory";
import { createErrorToastHandler } from "@/lib/error-utils";
import { plural } from "@/lib/format-utils";
import type { ActiveSessionInfo, Bot, ConnectionKey } from "@/types/bindings";

const BOX = "rounded-[10px] border border-foreground/7 bg-background/40 p-2.5 text-xs";

/**
 * The Bot tab of a bot's session: which bot, what started the session, the memory lines it added
 * and the questions it left open. A line is this session's when its source names the run or the
 * session, as `remember` writes it, so a renamed session no longer finds its own.
 */
export function BotPanel({
  bot,
  session,
  projectId,
  projectPath,
  connection,
  active,
  runList,
}: {
  bot: Bot;
  session: ActiveSessionInfo;
  projectId: number;
  projectPath: string;
  connection: ConnectionKey;
  /** Polls the memory files only while the tab is on screen. */
  active: boolean;
  /** The bot's runs, newest first, in its Home chat's tab. */
  runList?: React.ReactNode;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const write = useWriteFile();
  const { data: runs } = useAutomationRunsQuery(projectId);
  const lookAround = useLookAroundQuery(projectId, bot.id).data ?? null;
  const lookNow = useLookAroundNow(projectId, bot, lookAround);
  const run = runs?.find(
    (r) => r.agent_session_id != null && r.agent_session_id === session.acp_session_id,
  );
  const source = run
    ? `run ${run.automation_name} #${run.ordinal ?? 1}`
    : `session ${session.session_name ?? ""}`;

  const home = botHome(projectPath, bot);
  const { data: topics } = useListDirContents(connection, `${home}/memory`);
  const files = [
    `${home}/MEMORY.md`,
    ...(topics ?? [])
      .filter((entry) => !entry.is_dir && entry.name.endsWith(".md"))
      .map((entry) => `${home}/memory/${entry.name}`),
  ];
  const contents = useConnectionFilesQuery(connection, files, active ? 5_000 : undefined);
  const added = files.flatMap((path, index) =>
    memoryLines(contents[index] ?? "")
      .filter((line) => line.source?.trim() === source)
      .map((line) => ({ path, contents: contents[index] ?? "", line })),
  );

  const { data: asks } = useAsksQuery(projectId);
  const openAsks = (asks ?? []).filter(
    (ask) => ask.session_id === session.session_id && ask.answered_at == null && !ask.dismissed,
  ).length;

  const save = (path: string, next: string, onSaved?: () => void) =>
    write.mutate(
      { connection, path, contents: next },
      {
        onSuccess: () => {
          void queryClient.invalidateQueries({
            queryKey: connectionQueryKeys.file(connection, path, false),
          });
          onSaved?.();
        },
        onError: createErrorToastHandler("Failed to save the memory file"),
      },
    );
  const forget = (path: string, before: string, line: MemoryLine) =>
    save(path, withoutLine(before, line.raw), () =>
      toast(`${bot.name} forgot it`, {
        description: line.text,
        action: { label: "Undo", onClick: () => save(path, before) },
      }),
    );

  return (
    <div className="absolute inset-0 space-y-4 overflow-y-auto p-3.5">
      <div className="flex items-center gap-2.5">
        <BotAvatar color={bot.color} size="md" />
        <div className="min-w-0">
          <div className="text-sm font-semibold">{bot.name}</div>
          <div className="truncate text-xs text-muted-foreground">{bot.purpose}</div>
        </div>
      </div>

      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          className="text-xs"
          disabled={lookNow.busy}
          onClick={() => void lookNow.start()}
        >
          <Eye className="size-3.5" />
          Patrol now
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="text-xs"
          onClick={() => navigate({ botId: bot.id })}
        >
          Profile
          <ChevronRight className="size-3.5" />
        </Button>
      </div>

      <div className={`${BOX} space-y-1`}>
        <Row
          label={
            // A look-around, tidy-up or wake run is the bot's own upkeep, not one of its jobs.
            !run
              ? "Started"
              : /^(look-around|memory-tidy|wake)-/.test(run.automation_id)
                ? "Run"
                : "Job"
          }
          value={run ? `${botRunName(bot, run)}, run ${run.ordinal ?? 1}` : "Home chat"}
        />
        <Row label="Remembered" value={`${plural(added.length, "line")} this run`} />
        <Row
          label="Open asks"
          value={<span className={openAsks > 0 ? "text-warning" : undefined}>{openAsks}</span>}
        />
      </div>

      {runList}

      {added.length > 0 && (
        <div className="space-y-1.5">
          <h4 className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            <Brain className="size-3.5" />
            Added this run
          </h4>
          {added.map(({ path, contents: before, line }) => (
            <div key={`${path}:${line.raw}`} className={BOX}>
              <div className="font-mono text-[11px] text-muted-foreground">
                {line.date}
                {!path.endsWith("/MEMORY.md") && ` · ${path.slice(home.length + 1)}`}
              </div>
              <div className="mt-0.5">{line.text}</div>
              <Button
                variant="outline"
                size="xs"
                className="mt-2 text-xs"
                disabled={write.isPending}
                onClick={() => forget(path, before, line)}
              >
                Forget it
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-2">
      <span className="text-muted-foreground">{label}</span>
      <span className="truncate text-right">{value}</span>
    </div>
  );
}
