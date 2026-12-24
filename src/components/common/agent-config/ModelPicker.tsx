import { Combobox as ComboboxPrimitive } from "@base-ui/react";
import { Search } from "lucide-react";
import { DESC_CLASS } from "@/components/execution/activity/config-selectors/BaseDropdownSelector";
import {
  extractCost,
  stripCost,
} from "@/components/execution/activity/config-selectors/ModelSelector";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from "@/ui/combobox";
import { cn } from "@/lib/utils";
import type { AgentModel } from "@/services/execution.service";
import { DefaultTag, SEGMENT } from "./Segment";

/** Past this many models, scanning the list is slower than typing into it. */
const SEARCHABLE_FROM = 8;

/** The model to run, or the agent's own choice of one, which it names when the agent says. */
export function ModelPicker({
  label,
  value,
  models,
  defaultModel,
  onChange,
}: {
  label: string;
  value: string | null;
  models: AgentModel[];
  /** What `null` runs, when the agent says. */
  defaultModel: AgentModel | undefined;
  onChange: (value: string | null) => void;
}) {
  const items: AgentModel[] = [
    {
      model_id: "",
      name: "Agent's default",
      description: defaultModel && `Currently ${defaultModel.name}`,
    },
    ...models,
  ];
  // A stored model goes on being named by its id while the agent is asked what it is called: it is
  // the one answer here the user supplied, so blanking it would read as having lost it.
  const name = value
    ? (models.find((m) => m.model_id === value)?.name ?? value)
    : (defaultModel?.name ?? "Agent's default");

  return (
    <Combobox
      items={items}
      value={items.find((item) => item.model_id === (value ?? "")) ?? null}
      disabled={models.length === 0}
      itemToStringLabel={(item) => item.name}
      filter={(item, query) =>
        `${item.name} ${item.description ?? ""}`.toLowerCase().includes(query.trim().toLowerCase())
      }
      onValueChange={(item) => item && onChange(item.model_id || null)}
    >
      <ComboboxTrigger
        aria-label={label}
        className={cn(
          SEGMENT,
          // The longest name here, and the only one still clear when cut, so it gives way first.
          "min-w-24 shrink-[9999] [&>svg:last-child]:size-3.5 disabled:[&>svg:last-child]:hidden",
        )}
      >
        <span className="truncate">{name}</span>
        {/* Some agents already say it in the name, as Claude's "Default (recommended)" does. */}
        {!value && !/default/i.test(name) && <DefaultTag />}
      </ComboboxTrigger>
      <ComboboxContent className="w-72 min-w-(--anchor-width)">
        {/* Always there, since it is what takes the arrow keys, and shown once the list is long
            enough to be worth typing into. */}
        <div
          className={cn(
            "flex items-center gap-2 border-b border-foreground/7 px-3 py-2",
            models.length < SEARCHABLE_FROM && "sr-only",
          )}
        >
          <Search className="size-3 shrink-0 text-muted-foreground" />
          <ComboboxPrimitive.Input
            aria-label="Search models"
            placeholder={`Search ${models.length} models`}
            className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
          />
        </div>
        <ComboboxEmpty className="text-xs">No model matches</ComboboxEmpty>
        <ComboboxList>
          {(item: AgentModel) => {
            const cost = extractCost(item.description);
            const detail = stripCost(item.description);
            return (
              <ComboboxItem
                key={item.model_id}
                value={item}
                className="group items-start py-2 data-[selected]:bg-accent/10"
              >
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex items-baseline gap-2 text-xs font-medium">
                    <span className="truncate group-data-[selected]:text-accent">{item.name}</span>
                    {cost && (
                      <span className="ml-auto shrink-0 text-[10px] font-normal text-muted-foreground">
                        {cost}
                      </span>
                    )}
                  </span>
                  {detail && <span className={DESC_CLASS}>{detail}</span>}
                </span>
              </ComboboxItem>
            );
          }}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
