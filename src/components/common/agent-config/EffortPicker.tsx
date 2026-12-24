import { Dumbbell, RotateCcw } from "lucide-react";
import { GLASS_CONTENT_CLASS } from "@/components/execution/activity/config-selectors/BaseDropdownSelector";
import { EffortSlider } from "@/components/execution/activity/config-selectors/EffortSlider";
import { Popover, PopoverContent, PopoverTrigger } from "@/ui/popover";
import { cn } from "@/lib/utils";
import { DefaultTag, SEGMENT } from "./Segment";

/** A level some agents list for "whatever I would have done", which is what no choice means here. */
const OWN_DEFAULT = "default";

/**
 * How hard the model thinks, on the compose bar's slider. Unlike a running session, a setup may
 * leave this to the agent: the slider then sits on the level the agent starts at, and says so.
 */
export function EffortPicker({
  label,
  value,
  levels,
  defaultLevel,
  onChange,
}: {
  label: string;
  /** The chosen level, or `null` to leave it to the agent. */
  value: string | null;
  levels: Array<{ value: string; name: string }>;
  /** The level the agent starts at, when it says. */
  defaultLevel: string | null;
  onChange: (value: string | null) => void;
}) {
  const stops = levels.filter((level) => level.value !== OWN_DEFAULT);
  const chosen = value === OWN_DEFAULT ? null : value;
  const current = chosen ?? defaultLevel;
  const name = stops.find((level) => level.value === current)?.name ?? chosen ?? "Default";

  return (
    <Popover>
      <PopoverTrigger
        aria-label={`${label}: ${name}`}
        disabled={stops.length === 0}
        className={SEGMENT}
      >
        <Dumbbell className="size-3.5 text-accent" />
        <span className="truncate">{name}</span>
      </PopoverTrigger>
      <PopoverContent
        sideOffset={6}
        className={cn(
          GLASS_CONTENT_CLASS,
          "w-68 flex-row items-center gap-0 rounded-full px-3 py-2",
        )}
      >
        <EffortSlider options={stops} value={current} onChange={onChange} />
        {/* A fixed width, so the track does not resize under the pointer on the first choice. */}
        <span className="flex w-14 shrink-0 justify-end">
          {chosen ? (
            <button
              type="button"
              aria-label="Use the agent's default"
              title="Use the agent's default"
              onClick={() => onChange(null)}
              className="cursor-pointer rounded-md p-1 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-accent"
            >
              <RotateCcw className="size-3" />
            </button>
          ) : (
            <DefaultTag />
          )}
        </span>
      </PopoverContent>
    </Popover>
  );
}
