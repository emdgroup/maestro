import type { ReactNode } from "react";
import { BotMessageSquare } from "lucide-react";
import { Message, MessageContent } from "@/ui/message";
import { BotAvatar } from "@/components/common/BotAvatar";
import type { Bot } from "@/types/bindings";

interface AgentResponseSectionProps {
  children: ReactNode;
  /** A bot's session shows the bot's face, still, where any other shows the agent mark. */
  bot?: Bot;
}

export function AgentResponseSection({ children, bot }: AgentResponseSectionProps) {
  return (
    <Message className="gap-2.5 items-start">
      <div className="flex flex-col items-center flex-shrink-0 w-7 self-stretch">
        {bot ? (
          <BotAvatar bot={bot} size="sm" className="rounded-lg" />
        ) : (
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-accent/70 to-accent/35 flex items-center justify-center flex-shrink-0">
            <BotMessageSquare className="w-4 h-4 text-white" />
          </div>
        )}
      </div>
      <MessageContent className="flex-1 gap-3">{children}</MessageContent>
    </Message>
  );
}
