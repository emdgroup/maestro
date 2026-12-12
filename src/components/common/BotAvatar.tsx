import { cn } from "@/lib/utils";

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

/** A bot's picture: its mascot on its colour. One mascot so far, so `mascot` picks nothing yet. */
export function BotAvatar({
  color,
  size = "md",
  className,
}: {
  color: string;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const gradient = BOT_COLORS[color as BotColor] ?? BOT_COLORS.violet;
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center bg-linear-140",
        gradient,
        SIZES[size],
        className,
      )}
    >
      <svg viewBox="0 0 24 24" className="size-[60%]">
        <rect x="3" y="6" width="18" height="13" rx="5" fill="rgba(255,255,255,.92)" />
        <circle cx="9" cy="12.5" r="1.6" fill="#241c38" />
        <circle cx="15" cy="12.5" r="1.6" fill="#241c38" />
        <path d="M12 6V3.5" stroke="rgba(255,255,255,.92)" strokeWidth="2" />
        <circle cx="12" cy="3" r="1.4" fill="rgba(255,255,255,.92)" />
      </svg>
    </span>
  );
}
