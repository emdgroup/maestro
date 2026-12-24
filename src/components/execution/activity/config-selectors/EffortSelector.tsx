import { useState } from "react";
import { Dumbbell } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/ui/popover";
import { cn } from "@/lib/utils";
import { TRIGGER_CLASS, GLASS_CONTENT_CLASS } from "./BaseDropdownSelector";
import type { SelectorProps } from "./BaseDropdownSelector";
import { EffortSlider } from "./EffortSlider";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/ui/tooltip";

export function EffortSelector({ option, value, onChange, disabled }: SelectorProps) {
  const options = option.options.filter((o) => o.value !== "default");
  const [open, setOpen] = useState(false);
  if (options.length === 0) return null;
  // A value the list does not have, "default" among them, sits on the first level.
  const current = options.find((o) => o.value === value) ?? options[0];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger render={<span className="inline-flex items-center" />}>
          <PopoverTrigger disabled={disabled} className={TRIGGER_CLASS}>
            <Dumbbell className="size-3 shrink-0" />
            <span>{current.name}</span>
          </PopoverTrigger>
          {option.description && (
            <TooltipContent side="top" sideOffset={6}>
              {option.description}
            </TooltipContent>
          )}
        </TooltipTrigger>
      </Tooltip>

      <PopoverContent
        side="top"
        align="center"
        sideOffset={6}
        className={cn(
          GLASS_CONTENT_CLASS,
          "flex-row items-center px-3 py-2 w-56 gap-0 rounded-full",
        )}
      >
        <EffortSlider
          options={options}
          value={current.value}
          onChange={onChange}
          disabled={disabled}
        />
      </PopoverContent>
    </Popover>
  );
}
