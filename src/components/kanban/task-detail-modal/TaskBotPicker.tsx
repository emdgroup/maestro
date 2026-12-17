import { Bot as BotIcon, Check, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/ui/dropdown-menu";
import { BotAvatar } from "@/components/common/BotAvatar";
import { useBotsQuery, useSetTaskBotMutation } from "@/services/bot.service";
import type { Task } from "@/types/bindings";

/**
 * Who owns the task: a bot, which runs it on its agent and model when it is executed and is woken
 * when it ends, or nobody. Drawn only when the project has bots.
 */
export function TaskBotPicker({ task }: { task: Task }) {
  const { data: bots = [] } = useBotsQuery(task.project_id);
  const assign = useSetTaskBotMutation();
  const owner = bots.find((bot) => bot.id === task.bot_id);
  if (bots.length === 0) return null;

  const pick = (botId: string | null) =>
    assign.mutate(
      { projectId: task.project_id, taskId: task.id, botId },
      {
        onSuccess: () => {
          const bot = bots.find((b) => b.id === botId);
          toast.success(bot ? `${bot.name} owns this task now` : "Taken back from its bot");
        },
      },
    );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={assign.isPending}
        render={<Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs" />}
      >
        {owner ? (
          <>
            <BotAvatar bot={owner} size="xs" />
            {owner.name}
          </>
        ) : (
          <>
            <BotIcon className="size-3.5" />
            Assign to bot
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto whitespace-nowrap">
        {bots.map((bot) => (
          <DropdownMenuItem
            key={bot.id}
            className="text-xs"
            onClick={() => bot.id !== task.bot_id && pick(bot.id)}
          >
            <BotAvatar bot={bot} size="xs" />
            {bot.name}
            {bot.id === task.bot_id && <Check className="ml-auto size-3.5" />}
          </DropdownMenuItem>
        ))}
        {owner && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-xs" onClick={() => pick(null)}>
              <X className="size-3.5" />
              Take it back from {owner.name}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
