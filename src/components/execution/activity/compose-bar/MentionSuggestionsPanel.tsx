import type { RefObject } from "react";
import { cn } from "@/lib/utils";
import { DynamicIcon } from "@/ui/dynamic-icon";
import { BotAvatar } from "@/components/common/BotAvatar";
import type { Bot } from "@/types/bindings";
import { fileIcon } from "../fileTypeUtils";
import { SuggestionsPortalWrapper } from "./SuggestionsPortalWrapper";

interface Props {
  bots?: Bot[];
  suggestions: string[];
  /** Over bots then files: below the bots' count it is a bot. */
  highlight: number;
  panelPos: { top: number; left: number; width: number } | null;
  buttonRefs: RefObject<Map<number, HTMLButtonElement>>;
  onSelect: (path: string) => void;
  onSelectBot?: (bot: Bot) => void;
}

const SECTION =
  "px-2 pt-1.5 pb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground";

export function MentionSuggestionsPanel({
  bots = [],
  suggestions,
  highlight,
  panelPos,
  buttonRefs,
  onSelect,
  onSelectBot,
}: Props) {
  if (!panelPos || bots.length + suggestions.length === 0) return null;
  const ref = (i: number) => (el: HTMLButtonElement | null) => {
    if (el) buttonRefs.current.set(i, el);
    else buttonRefs.current.delete(i);
  };
  return (
    <SuggestionsPortalWrapper panelPos={panelPos}>
      <div className="overflow-y-auto max-h-48 p-1">
        {bots.length > 0 && <div className={SECTION}>Bots</div>}
        {bots.map((bot, i) => (
          <button
            key={bot.id}
            ref={ref(i)}
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              onSelectBot?.(bot);
            }}
            className="w-full flex items-center gap-2 rounded-lg px-2 py-1 text-left transition-colors hover:bg-foreground/7"
          >
            <BotAvatar bot={bot} size="xs" hint="" />
            <span
              className={cn(
                "text-xs font-medium",
                i === highlight ? "text-accent" : "text-foreground",
              )}
            >
              {bot.name}
            </span>
            <span className="min-w-0 truncate text-xs text-muted-foreground">{bot.title}</span>
          </button>
        ))}
        {bots.length > 0 && suggestions.length > 0 && <div className={SECTION}>Files</div>}
        {suggestions.map((path, n) => {
          const i = bots.length + n;
          return (
            <button
              key={path}
              ref={ref(i)}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onSelect(path);
              }}
              className={cn(
                "w-full flex items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-foreground/7",
              )}
            >
              <DynamicIcon
                icon={fileIcon(path)}
                className={cn(
                  "w-3 h-3 shrink-0 transition-colors",
                  i === highlight ? "text-accent" : "text-muted-foreground",
                )}
              />
              <span
                className={cn(
                  "font-mono text-xs truncate transition-colors",
                  i === highlight ? "text-accent" : "text-foreground",
                )}
              >
                {path}
              </span>
            </button>
          );
        })}
      </div>
    </SuggestionsPortalWrapper>
  );
}
