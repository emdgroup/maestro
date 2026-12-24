import { Select as SelectPrimitive } from "@base-ui/react/select";
import { Shield } from "lucide-react";
import {
  DESC_CLASS,
  ITEM_CLASS,
  ITEM_TEXT_CLASS,
} from "@/components/execution/activity/config-selectors/BaseDropdownSelector";
import { MODE_ICONS } from "@/components/execution/activity/config-selectors/ModeSelector";
import { Select, SelectContent } from "@/ui/select";
import { cn } from "@/lib/utils";
import type { AgentMode } from "@/services/execution.service";
import { SEGMENT } from "./Segment";

/** Modes that act without ever asking, which deserve a second look before they are left on. */
const UNGUARDED_MODES = ["bypassPermissions", "full-access"];

function ModeIcon({ mode, className }: { mode: string | null; className?: string }) {
  const Icon = MODE_ICONS[mode ?? ""] ?? Shield;
  return (
    <Icon
      className={cn(
        "shrink-0",
        className,
        mode && UNGUARDED_MODES.includes(mode) && "text-warning",
      )}
    />
  );
}

/**
 * What the agent may do without asking.
 *
 * Mode ids differ per harness, so the list is the agent's own. Every entry is a mode it really has:
 * the automatic choice is one of them, already selected, rather than a synthetic "automatic" entry
 * standing in for a choice nobody can see.
 */
export function ModePicker({
  label,
  value,
  modes,
  onChange,
}: {
  label: string;
  value: string | null;
  modes: AgentMode[];
  onChange: (value: string | null) => void;
}) {
  const mode = modes.find((m) => m.mode_id === value);
  return (
    <Select
      value={value ?? ""}
      disabled={modes.length === 0}
      onValueChange={(next) => onChange(next || null)}
    >
      <SelectPrimitive.Trigger
        aria-label={label}
        title={[mode?.name, mode?.description].filter(Boolean).join(": ") || undefined}
        className={SEGMENT}
      >
        <ModeIcon mode={value} className="size-3.5 text-accent" />
        <span className="truncate @max-md:hidden">
          {mode?.name ?? value ?? "Pick a permission mode"}
        </span>
      </SelectPrimitive.Trigger>
      <SelectContent align="end" alignItemWithTrigger={false} className="w-72">
        {modes.map((m) => (
          <SelectPrimitive.Item
            key={m.mode_id}
            value={m.mode_id}
            className={cn(ITEM_CLASS, "data-[selected]:bg-accent/10")}
          >
            <ModeIcon mode={m.mode_id} className="mt-0.5 size-4" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <SelectPrimitive.ItemText className={ITEM_TEXT_CLASS}>
                {m.name}
              </SelectPrimitive.ItemText>
              {m.description && <span className={DESC_CLASS}>{m.description}</span>}
            </span>
          </SelectPrimitive.Item>
        ))}
      </SelectContent>
    </Select>
  );
}
