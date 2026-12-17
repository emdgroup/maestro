import { useMemo } from "react";
import { cn } from "@/lib/utils";
import { botFaceSvg, botSeed, type BotMood } from "./botFace";
import { useBotMood } from "@/hooks/useBotMood";
import "./bot-avatar.css";

/**
 * The colours a bot can wear, in the order the create dialog offers them: its body, and the
 * outline that keeps a light body readable on a light theme.
 */
export const BOT_COLORS = {
  violet: { body: "#c3b1ff", edge: "#8b6cf0" },
  coral: { body: "#ffbca6", edge: "#e07a5a" },
  green: { body: "#9fe6c8", edge: "#3fae86" },
  blue: { body: "#b3d1ff", edge: "#5b8fe0" },
  amber: { body: "#ffdf8a", edge: "#d9a520" },
  pink: { body: "#ffb5dc", edge: "#d45d9f" },
} as const;

export type BotColor = keyof typeof BOT_COLORS;

/**
 * The tile behind the face says what the bot is doing, faintly, in the colours the app already
 * gives those states; its text colour paints the mood's prop (z's, thought dots, sparkles). Both
 * are theme tokens, so the tile follows a light or dark theme.
 */
const MOOD_TILES: Record<BotMood | "still", string> = {
  still: "bg-muted text-muted-foreground",
  idle: "bg-muted/60 text-muted-foreground",
  working: "bg-info/15 text-info",
  thinking: "bg-purple/15 text-purple",
  waiting: "bg-warning/20 text-warning",
  done: "bg-success/15 text-success",
  failed: "bg-destructive/15 text-destructive",
};

const SIZES = {
  xs: "size-5 rounded-[6px]",
  sm: "size-7 rounded-[8px]",
  md: "size-9 rounded-[10px]",
  lg: "size-12 rounded-[13px]",
} as const;

/**
 * A bot's picture: its own face, drawn from its seed and painted in its colour, on a tile that
 * says what it is doing. With a mood the face shows and plays it; without one it is still, which
 * is how a conversation shows it.
 */
export function BotAvatar({
  bot,
  mood,
  size = "md",
  className,
}: {
  bot: { id?: string; mascot: string; color: string };
  mood?: BotMood;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const paint = BOT_COLORS[bot.color as BotColor] ?? BOT_COLORS.violet;
  const seed = botSeed(bot);
  // Built from fixed pieces the seed only chooses between: no user text reaches the markup.
  const svg = useMemo(
    () => ({ __html: botFaceSvg(seed, mood ?? null, paint) }),
    [seed, mood, paint],
  );
  return (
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
}

/** A bot's picture playing what the bot is doing now: its sessions, questions and last run. */
export function LiveBotAvatar({
  projectId,
  ...props
}: Omit<Parameters<typeof BotAvatar>[0], "mood" | "bot"> & {
  projectId: number | null | undefined;
  bot: { id: string; mascot: string; color: string };
}) {
  return <BotAvatar {...props} mood={useBotMood(projectId, props.bot.id)} />;
}
