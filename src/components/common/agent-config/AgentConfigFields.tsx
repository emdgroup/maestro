import { useEffect, useMemo, useRef, useState } from "react";
import { Select as SelectPrimitive } from "@base-ui/react/select";
import { AgentIcon } from "@/components/common/AgentIcon";
import { Select, SelectContent, SelectItem } from "@/ui/select";
import { Skeleton } from "@/ui/skeleton";
import { useAgentConfigQuery, type AgentConfig } from "@/services/execution.service";
import { resolveAutomaticMode } from "@/lib/permission-modes";
import { cn } from "@/lib/utils";
import type { ConnectionKey } from "@/types/bindings";
import { EffortPicker } from "./EffortPicker";
import { ModelPicker } from "./ModelPicker";
import { ModePicker } from "./ModePicker";
import { Divider, SEGMENT } from "./Segment";

/** The four settings that say *how* an agent runs, wherever they are stored. */
export interface AgentConfigValue {
  agent_id: string;
  model?: string | null;
  permission_mode?: string | null;
  effort?: string | null;
}

/**
 * Agent, model, effort and permission mode in one bar, backed by a probe of the agent itself.
 *
 * Shared because the fields are not a form — they are a negotiation with a subprocess. The models
 * an agent offers, the modes it names and whether it exposes effort at all are only knowable by
 * asking it, the answer differs per model, and every field here clears a stored value the probe
 * does not confirm. Two copies of that would drift in ways nobody would notice until a spawn
 * silently ignored a setting.
 *
 * Owned by whoever stores the values — an agent profile in `profiles.json`, an automation in
 * `automations.json` — which is why this takes a value and a patch callback rather than either.
 */
export function AgentConfigFields({
  value,
  label,
  agents,
  projectId,
  projectPath,
  connection,
  readOnly,
  onChange,
}: {
  value: AgentConfigValue;
  /** What the aria-labels call this thing: a profile's name, or an automation's. */
  label: string;
  agents: Array<{ id: string; name: string; icon?: string | null }>;
  projectId: number;
  projectPath: string | null;
  connection: ConnectionKey;
  /** Whether the mode filled in for an empty field should be one that cannot write. */
  readOnly: boolean;
  /** `commit` persists the patch straight away; callers that batch leave it to their own save. */
  onChange: (patch: Partial<AgentConfigValue>, commit?: boolean) => void;
}) {
  const agentMissing = !!value.agent_id && !agents.some((a) => a.id === value.agent_id);
  const agentName = agents.find((a) => a.id === value.agent_id)?.name ?? value.agent_id;

  // An agent this machine does not have cannot answer, and every field below clears what the probe
  // does not confirm — so probing one would wipe a profile written on a machine that has it. The
  // agent itself is still shown as `(not installed)`, which is the honest thing to say about it.
  const probeEnabled = !!value.agent_id && !agentMissing;

  const {
    data: config,
    isLoading: probeLoading,
    isSuccess: probeAnswered,
    isError: probeFailed,
    refetch: askAgain,
  } = useAgentConfigQuery(
    value.agent_id || null,
    projectPath,
    projectId,
    connection,
    // Effort is per-model, so the probe has to run against the model this one names rather than
    // whichever one the agent opens on.
    value.model ?? null,
    probeEnabled,
  );

  // Memoized for the reset effects below: `?? []` hands them a fresh array on every render, which
  // is a dependency that never settles.
  const available = useMemo(() => config?.models ?? [], [config]);
  const availableModes = useMemo(() => config?.modes ?? [], [config]);
  const availableEfforts = useMemo(() => config?.effort?.values ?? [], [config]);

  // Every reset below waits for this, and it is asserted rather than inferred from `!probeLoading`.
  // A query whose key has just changed is neither loading nor answered for a render or two, and a
  // disabled probe reports `isLoading: false` with no data for ever — both look exactly like "the
  // agent offers nothing", which is what the resets act on. Reading the settled states directly is
  // the difference between a re-probe and a wipe.
  const probeSettled = probeEnabled && (probeAnswered || probeFailed);

  // The last answer *this agent* gave, kept across the re-probe that changing the model sets off.
  // Retaining it is not showing a stale answer: the model and mode lists are properties of the
  // agent, and the model the session opened on cannot change them. It is what lets the bar go on
  // naming what the user just picked, and what keeps the dropdowns alive: disabling one while the
  // user's own selection was still settling meant base-ui tore down an open popup and reported the
  // value as cleared, which read as the model reverting the moment it was picked. Reset with the
  // agent, whose answer it is.
  //
  // Display only. The reset effects below read the live lists, which are empty until the probe
  // settles and are exactly what they wait for. Effort is per model, so it never comes from here.
  const [known, setKnown] = useState<AgentConfig | null>(null);
  const [knownFor, setKnownFor] = useState(value.agent_id);
  if (knownFor !== value.agent_id) {
    setKnownFor(value.agent_id);
    setKnown(null);
  } else if (config && config !== known) {
    setKnown(config);
  }
  const models = known?.models ?? [];
  const modes = known?.modes ?? [];

  const automaticMode = resolveAutomaticMode(
    availableModes.map((m) => m.mode_id),
    readOnly,
  );

  // No field ever shows a value the agent did not offer. A stored value this machine cannot
  // confirm is treated the same as one it confirmed absent, because the two are indistinguishable
  // from here and the alternative — labelling it `(not offered)` — put a selection on screen that
  // the spawn then silently ignored. The cost is real and deliberate: an unreachable agent clears
  // the fields naming it.
  //
  // Each write makes its own condition false, so none of these re-fire.
  useEffect(() => {
    if (!probeSettled || !value.model) return;
    if (available.some((m) => m.model_id === value.model)) return;
    onChange({ model: null }, true);
  }, [probeSettled, value.model, available, onChange]);

  // The mode carries the fill-in case too: one that names none gets the mode it would have been
  // given as soon as the agent says what it offers, rather than leaving the spawn to resolve it
  // every time into a field that stays blank. Both cases are "replace what is stored with what
  // would be picked", which is why they are one effect.
  useEffect(() => {
    if (!probeSettled) return;
    const stored = value.permission_mode ?? null;
    if (stored && availableModes.some((m) => m.mode_id === stored)) return;
    if (stored === automaticMode) return;
    onChange({ permission_mode: automaticMode }, true);
  }, [probeSettled, value.permission_mode, availableModes, automaticMode, onChange]);

  // Nothing to fill in here, unlike the mode: an unset effort is a real answer and the common one.
  useEffect(() => {
    if (!probeSettled || !value.effort) return;
    if (availableEfforts.some((e) => e.value === value.effort)) return;
    onChange({ effort: null }, true);
  }, [probeSettled, value.effort, availableEfforts, onChange]);

  // Changing the agent takes the other three settings with it, so what each agent had is kept until
  // the bar goes away: trying another one, or a slip, costs nothing.
  const leftWith = useRef<Record<string, Partial<AgentConfigValue>>>({});
  function switchAgent(agentId: string) {
    leftWith.current[value.agent_id] = {
      model: value.model ?? null,
      permission_mode: value.permission_mode ?? null,
      effort: value.effort ?? null,
    };
    // All four in one patch, not as a reset the probe works out afterwards. A model id is only
    // meaningful to the harness that issued it, and carrying one across meant the next probe asked
    // the new agent to select a model it had never heard of, which it answers with an error the
    // user sees.
    onChange(
      {
        agent_id: agentId,
        model: null,
        permission_mode: null,
        effort: null,
        ...leftWith.current[agentId],
      },
      true,
    );
  }

  const agent = agents.find((a) => a.id === value.agent_id);
  // The first question only: a re-probe has the last answer to go on showing.
  const asking = probeLoading && !known;
  const effort = value.effort ?? null;
  const mode = value.permission_mode ?? null;

  return (
    <div
      aria-busy={probeLoading}
      className="@container flex items-center rounded-xl border border-foreground/12 bg-background/55 p-[3px] transition-colors has-[[data-popup-open]]:border-accent/50"
    >
      <Select value={value.agent_id} onValueChange={(id) => id && switchAgent(id)}>
        <SelectPrimitive.Trigger
          aria-label={`Agent for ${label}`}
          disabled={agents.length === 0}
          className={SEGMENT}
        >
          {/* The marks carry their brand's name as a title, which would be read out beside ours. */}
          <span aria-hidden className="contents">
            <AgentIcon agent={agent ?? { id: value.agent_id }} className="size-4" />
          </span>
          {/* Kept even when discovery has not found it: naming an agent this machine lacks is still
              the team's choice, and silently re-pointing it at another would be worse. */}
          <span className={cn("truncate", agent && "@max-md:hidden")}>
            {agentMissing
              ? `${value.agent_id} (not installed)`
              : (agent?.name ?? (agents.length > 0 ? "Pick an agent" : "No agent installed"))}
          </span>
        </SelectPrimitive.Trigger>
        <SelectContent align="start" alignItemWithTrigger={false} className="min-w-52">
          {agents.map((a) => (
            <SelectItem key={a.id} value={a.id} className="text-xs data-[selected]:bg-accent/10">
              <span aria-hidden className="contents">
                <AgentIcon agent={a} className="size-4" />
              </span>
              {a.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {value.agent_id && <Divider />}
      {/* While there is no answer, one part stands in for the three to come, at their width. */}
      {!value.agent_id ? null : probeFailed ? (
        <button type="button" onClick={() => void askAgain()} className={cn(SEGMENT, "grow-[3]")}>
          <span className="truncate">
            <span className="text-warning">No answer.</span>{" "}
            <span className="text-muted-foreground">Ask again</span>
          </span>
        </button>
      ) : asking && !value.model ? (
        <span className="flex min-w-0 grow-[3] items-center gap-2 px-2.5 text-xs text-muted-foreground">
          <Skeleton className="h-3 w-20 shrink-0" />
          <span className="truncate">Asking {agentName}…</span>
        </span>
      ) : (
        <ModelPicker
          label={`Model for ${label}`}
          value={value.model ?? null}
          models={models}
          defaultModel={models.find((m) => m.model_id === known?.default_model_id)}
          onChange={(model) => onChange({ model }, true)}
        />
      )}

      {/* Only some harnesses expose a reasoning budget, and only for some models, so this comes and
          goes with the model. It is not part of ACP proper: it arrives as one entry in the generic
          config-option list, which is why the probe has to find it rather than read a field. A
          stored level stays up while there is no answer to check it against. */}
      {probeLoading && known?.effort ? (
        <Skeleton className="mx-2.5 h-3 w-12 shrink-0" />
      ) : availableEfforts.length > 0 || effort ? (
        <>
          <Divider />
          <EffortPicker
            label={`Effort for ${label}`}
            value={effort}
            levels={availableEfforts}
            defaultLevel={config?.effort?.default_value ?? null}
            onChange={(next) => onChange({ effort: next }, true)}
          />
        </>
      ) : null}

      {(modes.length > 0 || mode) && (
        <>
          <Divider />
          <ModePicker
            label={`Permission mode for ${label}`}
            value={mode}
            modes={modes}
            onChange={(permission_mode) => onChange({ permission_mode }, true)}
          />
        </>
      )}
    </div>
  );
}
