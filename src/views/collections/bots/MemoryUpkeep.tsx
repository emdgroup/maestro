import { Brain, Undo2 } from "lucide-react";
import { Button } from "@/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/ui/select";
import { useBotAutomationQuery, useSaveAutomationMutation } from "@/services/automation.service";
import { useLastMemoryTidyQuery, useUndoMemoryTidyMutation } from "@/services/bot.service";
import { formatTimeOfDay } from "@/lib/format-utils";
import { memoryLines } from "@/lib/bot-memory";
import type { Bot, MemoryTidy } from "@/types/bindings";

const BOX = "rounded-[10px] border border-foreground/7 bg-background/40";
const SECTION = "text-[11px] font-medium uppercase tracking-wide text-muted-foreground";

const SCHEDULES = [
  { value: "0 3 * * *", label: "Nightly after 03:00" },
  { value: "0 3 * * 1", label: "Mondays after 03:00" },
  { value: "off", label: "Off" },
];

/** What a tidy-up took out and put in, per file, by whole line. */
function changes(tidy: MemoryTidy) {
  return tidy.files.map((file) => {
    const before = (file.before ?? "").split("\n").filter((l) => l.trim());
    const after = (file.after ?? "").split("\n").filter((l) => l.trim());
    return {
      path: file.path,
      removed: before.filter((l) => !after.includes(l)),
      added: after.filter((l) => !before.includes(l)),
    };
  });
}

function Delta({ tidy }: { tidy: MemoryTidy }) {
  const all = changes(tidy);
  const out = all.reduce((n, c) => n + c.removed.length, 0);
  const ins = all.reduce((n, c) => n + c.added.length, 0);
  return (
    <>
      <span className="text-destructive">−{out}</span> <span className="text-success">+{ins}</span>
    </>
  );
}

/** When the tidy-up was, `03:12` today or `Dec 12, 03:12` before. */
function when(at: string) {
  const date = new Date(at);
  return date.toDateString() === new Date().toDateString()
    ? `today at ${formatTimeOfDay(at)}`
    : `${date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${formatTimeOfDay(at)}`;
}

/** The Memory upkeep box on the bot's Home rail: how often it tidies, and its last tidy-up. */
export function MemoryUpkeepRail({
  bot,
  projectId,
  onReview,
}: {
  bot: Bot;
  projectId: number;
  onReview: () => void;
}) {
  const { data: tidyUp } = useBotAutomationQuery(projectId, bot.id, "memory_tidy");
  const { data: last } = useLastMemoryTidyQuery(projectId, bot.id);
  const save = useSaveAutomationMutation();
  const schedule = !tidyUp?.enabled ? "off" : (tidyUp.cron ?? "off");
  const label = SCHEDULES.find((s) => s.value === schedule)?.label ?? tidyUp?.cron ?? "Off";

  return (
    <div className="space-y-1.5">
      <h4 className={`flex items-center gap-1.5 ${SECTION}`}>
        <Brain className="size-3.5" />
        Memory upkeep
      </h4>
      <div className={`${BOX} space-y-1.5 p-2.5 text-[11px]`}>
        <div className="flex items-center gap-2">
          <span className="w-10 shrink-0 text-muted-foreground">Tidies</span>
          <Select
            value={schedule}
            disabled={!tidyUp || save.isPending}
            onValueChange={(value) =>
              tidyUp &&
              save.mutate({
                projectId,
                automation:
                  value === "off"
                    ? { ...tidyUp, enabled: false }
                    : { ...tidyUp, enabled: true, cron: value },
              })
            }
          >
            <SelectTrigger
              size="sm"
              className="h-6 flex-1 text-[11px]"
              aria-label={`How often ${bot.name} tidies its memory`}
            >
              <span className="flex-1 truncate text-left">{label}</span>
            </SelectTrigger>
            <SelectContent>
              {SCHEDULES.map((s) => (
                <SelectItem key={s.value} value={s.value} className="text-xs">
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {last && (
          <div className="flex gap-2">
            <span className="w-10 shrink-0 text-muted-foreground">Last</span>
            <span className="min-w-0 flex-1">
              {formatTimeOfDay(last.at)} ·{" "}
              {last.undone ? (
                "undone"
              ) : (
                <>
                  <Delta tidy={last} /> lines
                </>
              )}
            </span>
          </div>
        )}
        {!last && (
          <p className="leading-relaxed text-muted-foreground">
            Merges duplicates and drops what went stale, only on nights {bot.name} remembered
            something new.
          </p>
        )}
        {last && !last.undone && (
          <Button variant="outline" size="xs" className="mt-1 text-xs" onClick={onReview}>
            <Undo2 className="size-3" />
            Review or undo
          </Button>
        )}
      </div>
    </div>
  );
}

/** Above the memory file: what the last tidy-up changed, line by line, with Undo. */
export function LastTidyUp({ bot, projectId }: { bot: Bot; projectId: number }) {
  const { data: last } = useLastMemoryTidyQuery(projectId, bot.id);
  const undo = useUndoMemoryTidyMutation();
  if (!last || last.undone) return null;
  const files = changes(last);
  const many = files.length > 1;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
        <span className="font-medium uppercase tracking-wide">Last tidy-up</span>
        <span>{when(last.at)}</span>
      </div>
      <div className={`${BOX} overflow-hidden`}>
        <div className="flex items-center gap-2 border-b border-foreground/7 px-3 py-2 text-xs">
          <Brain className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1">{last.note}</span>
          <Button
            variant="outline"
            size="xs"
            className="text-xs"
            disabled={undo.isPending}
            onClick={() => undo.mutate({ projectId, botId: bot.id })}
          >
            <Undo2 className="size-3" />
            Undo
          </Button>
        </div>
        {files.map((file) => (
          <div key={file.path} className="divide-y divide-foreground/7">
            {many && (
              <div className="px-3 py-1 font-mono text-[11px] text-muted-foreground">
                {file.path}
              </div>
            )}
            {[
              ...file.removed.map((raw) => ({ raw, sign: "−" })),
              ...file.added.map((raw) => ({ raw, sign: "+" })),
            ].map(({ raw, sign }) => {
              const line = memoryLines(raw)[0];
              return (
                <div
                  key={sign + raw}
                  className={`flex items-baseline gap-3 px-3 py-1.5 text-xs ${
                    sign === "−" ? "bg-destructive/6" : "bg-success/6"
                  }`}
                >
                  <span
                    className={`w-2 shrink-0 font-mono ${
                      sign === "−" ? "text-destructive" : "text-success"
                    }`}
                  >
                    {sign}
                  </span>
                  <span className="w-20 shrink-0 font-mono text-[11px] text-muted-foreground">
                    {line?.date}
                  </span>
                  <span className="min-w-0 flex-1">{line?.text ?? raw}</span>
                  {line?.source && (
                    <span className="shrink-0 text-[11px] text-muted-foreground">
                      {line.source}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
