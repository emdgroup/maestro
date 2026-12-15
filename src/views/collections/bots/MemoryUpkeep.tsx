import { useState } from "react";
import { Brain, Pencil, Undo2 } from "lucide-react";
import { Button } from "@/ui/button";
import { Switch } from "@/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/ui/dialog";
import { useBotAutomationQuery, useSaveAutomationMutation } from "@/services/automation.service";
import { useLastMemoryTidyQuery, useUndoMemoryTidyMutation } from "@/services/bot.service";
import { describeNextRun, formatTimeOfDay } from "@/lib/format-utils";
import { memoryLines } from "@/lib/bot-memory";
import { CronEditor } from "../automations/cron/CronEditor";
import { describeSchedule } from "../automations/schedule";
import { Row } from "./LookAround";
import type { Automation, Bot, MemoryTidy } from "@/types/bindings";

const BOX = "rounded-[10px] border border-foreground/7 bg-background/40";
const SECTION = "text-[11px] font-medium uppercase tracking-wide text-muted-foreground";
const SWITCH = "data-unchecked:bg-muted data-unchecked:border-border/50";

/** What the daemon gives a new bot's tidy-up. */
const DEFAULT_CRON = "0 3 * * *";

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

/**
 * The Memory upkeep box on the bot's Home rail, laid out as the Patrol box is: its schedule, its
 * last tidy-up, Edit, and its switch.
 */
export function MemoryUpkeepRail({
  bot,
  projectId,
  now,
  onReview,
}: {
  bot: Bot;
  projectId: number;
  now: number;
  onReview: () => void;
}) {
  const { data: tidyUp } = useBotAutomationQuery(projectId, bot.id, "memory_tidy");
  const { data: last } = useLastMemoryTidyQuery(projectId, bot.id);
  const save = useSaveAutomationMutation();
  const [editing, setEditing] = useState(false);
  const on = tidyUp?.enabled ?? false;

  return (
    <div className="space-y-1.5">
      <h4 className={`flex items-center gap-1.5 ${SECTION}`}>
        <Brain className="size-3.5" />
        Memory upkeep
      </h4>
      <div className={`${BOX} space-y-1 p-2.5 text-xs`}>
        {on && tidyUp && (
          <>
            <Row label="Every" value={describeSchedule(tidyUp.cron)} />
            {tidyUp.next_due_at && (
              <Row
                label="Next"
                value={describeNextRun(new Date(tidyUp.next_due_at), new Date(now))}
              />
            )}
          </>
        )}
        {last && (
          <div className="flex gap-2 text-[11px]">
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
        {(!on || !last) && (
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Merges duplicates and drops what went stale, only when {bot.name} remembered something
            new since.
          </p>
        )}
        {last && !last.undone && (
          <Button variant="outline" size="xs" className="mt-1 text-xs" onClick={onReview}>
            <Undo2 className="size-3" />
            Review or undo
          </Button>
        )}
        <div className="flex items-center gap-1.5 pt-1">
          <Button
            variant="outline"
            size="xs"
            className="text-xs"
            disabled={!tidyUp}
            onClick={() => setEditing(true)}
          >
            <Pencil className="size-3" />
            Edit
          </Button>
          <Switch
            size="sm"
            className={`ml-auto ${SWITCH}`}
            checked={on}
            disabled={!tidyUp || save.isPending}
            aria-label={`Turn ${bot.name}'s memory upkeep ${on ? "off" : "on"}`}
            onCheckedChange={(enabled) =>
              tidyUp && save.mutate({ projectId, automation: { ...tidyUp, enabled } })
            }
          />
        </div>
      </div>
      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="sm:max-w-xl">
          {/* Remounted on each open, so a cancelled edit does not come back. */}
          {editing && tidyUp && (
            <UpkeepForm
              bot={bot}
              projectId={projectId}
              initial={tidyUp}
              onDone={() => setEditing(false)}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function UpkeepForm({
  bot,
  projectId,
  initial,
  onDone,
}: {
  bot: Bot;
  projectId: number;
  initial: Automation;
  onDone: () => void;
}) {
  const save = useSaveAutomationMutation();
  const [draft, setDraft] = useState(initial);
  return (
    <>
      <DialogHeader>
        <DialogTitle>Memory upkeep</DialogTitle>
        <DialogDescription>
          {bot.name} tidies its memory on this schedule: it merges duplicates and drops what went
          stale. It skips a time when it remembered nothing new, and one missed while the server was
          off runs as soon as it starts again.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4 text-xs">
        <label className="flex items-center gap-2">
          <Switch
            className={SWITCH}
            checked={draft.enabled}
            onCheckedChange={(enabled) => setDraft({ ...draft, enabled })}
          />
          On
        </label>
        <div className="space-y-1.5">
          <div className="font-medium">Every</div>
          <CronEditor
            projectId={projectId}
            cron={draft.cron ?? DEFAULT_CRON}
            timezone={draft.timezone}
            onChange={(cron) => setDraft({ ...draft, cron })}
          />
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" size="sm" className="text-xs" onClick={onDone}>
          Cancel
        </Button>
        <Button
          size="sm"
          className="text-xs"
          disabled={save.isPending}
          onClick={() => save.mutate({ projectId, automation: draft }, { onSuccess: onDone })}
        >
          Save
        </Button>
      </DialogFooter>
    </>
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
