import { useMemo } from "react";
import { cn } from "@/lib/utils";
import { botFaceSvg, botSeed, type BotMood } from "./botFace";
import { useBotMood } from "@/hooks/useBotMood";
import "./bot-avatar.css";

/** The colours a bot's picture can have, in the order the create dialog offers them. */
export const BOT_COLORS = {
  violet: "from-[#8b6cf0] to-[#5b3fc4]",
  coral: "from-[#f08c6c] to-[#c4533f]",
  green: "from-[#4fc7a0] to-[#23896a]",
  blue: "from-[#6ca8f0] to-[#3f6bc4]",
  amber: "from-[#e7c25a] to-[#b48a1f]",
  pink: "from-[#e46fb0] to-[#a83a7a]",
} as const;

export type BotColor = keyof typeof BOT_COLORS;

const SIZES = {
  xs: "size-5 rounded-[6px]",
  sm: "size-7 rounded-[8px]",
  md: "size-9 rounded-[10px]",
  lg: "size-12 rounded-[13px]",
} as const;

/**
 * A bot's picture: its own face, drawn from its seed, on its colour. With a mood the face shows
 * and plays it; without one it is still, which is how a conversation shows it.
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
  const gradient = BOT_COLORS[bot.color as BotColor] ?? BOT_COLORS.violet;
  const seed = botSeed(bot);
  // Built from fixed pieces the seed only chooses between: no user text reaches the markup.
  const svg = useMemo(() => ({ __html: botFaceSvg(seed, mood ?? null) }), [seed, mood]);
  return (
    <span
      aria-hidden
      data-mood={mood}
      className={cn(
        "grid shrink-0 place-items-center bg-linear-140",
        gradient,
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
