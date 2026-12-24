import { useMemo, type ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/ui/tooltip";
import { cn } from "@/lib/utils";
import { botFaceSvg, botSeed, type BotMood } from "./botFace";
import { awake, useBotMood } from "@/hooks/useBotMood";
import "./bot-avatar.css";

/**
 * The face sits on nothing; the mood's prop (z's, thought dots, sparkles) is painted in the colour
 * the app already gives that state, a theme token, so it follows a light or dark theme.
 */
const MOOD_TILES: Record<BotMood | "still", string> = {
  still: "text-muted-foreground",
  idle: "text-muted-foreground",
  awake: "text-muted-foreground",
  working: "text-info",
  thinking: "text-purple",
  waiting: "text-warning",
  done: "text-success",
  failed: "text-destructive",
};

const SIZES = {
  xs: "size-5 rounded-[6px]",
  sm: "size-7 rounded-[8px]",
  md: "size-9 rounded-[10px]",
  lg: "size-12 rounded-[13px]",
} as const;

/**
 * A bot's picture: its own face, drawn and coloured from its seed, playing what it is doing. With a mood the face shows and plays it; without one it is still, which
 * is how a conversation shows it. Hovering it shows `hint`, by default the bot's title.
 */
export function BotAvatar({
  bot,
  mood,
  size = "md",
  className,
  hint,
}: {
  bot: { id?: string; mascot: string; title?: string };
  mood?: BotMood;
  size?: keyof typeof SIZES;
  className?: string;
  hint?: ReactNode;
}) {
  const seed = botSeed(bot);
  // Built from fixed pieces the seed only chooses between: no user text reaches the markup.
  const svg = useMemo(() => ({ __html: botFaceSvg(seed, mood ?? null) }), [seed, mood]);
  const face = (
    <span
      aria-hidden
      data-mood={mood}
      className={cn(
        "grid shrink-0 place-items-center",
        MOOD_TILES[mood ?? "still"],
        SIZES[size],
        className,
      )}
      dangerouslySetInnerHTML={svg}
    />
  );
  const tip = hint ?? bot.title;
  if (!tip) return face;
  return (
    <Tooltip>
      <TooltipTrigger render={face} />
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
  );
}

/**
 * A bot's picture playing what the bot is doing now: its sessions, questions and last run. One the
 * user has `selected` does not sleep.
 */
export function LiveBotAvatar({
  projectId,
  selected = false,
  ...props
}: Omit<Parameters<typeof BotAvatar>[0], "mood" | "bot"> & {
  projectId: number | null | undefined;
  selected?: boolean;
  bot: { id: string; mascot: string };
}) {
  const mood = useBotMood(projectId, props.bot.id);
  return <BotAvatar {...props} mood={selected ? awake(mood) : mood} />;
}
