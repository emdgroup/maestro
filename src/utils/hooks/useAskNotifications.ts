import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { getCurrentWindow, UserAttentionType } from "@tauri-apps/api/window";
import { sendNotification } from "@tauri-apps/plugin-notification";
import { useNavigate } from "@/store/navigationStore";
import type { ActiveSessionInfo, AppSettings, Ask } from "@/types/bindings";

/** The asks in `next` that `seen` has not had, oldest first. */
export function newAsks(seen: ReadonlySet<number>, next: Ask[]): Ask[] {
  return next.filter((ask) => !seen.has(ask.id)).sort((a, b) => a.id - b.id);
}

/**
 * Signals a question left with `leave_question` as it arrives: a toast while the window has focus,
 * and the window flash plus an OS notification (under the "input needed" setting) while it does not,
 * the way a live question is signalled in `useSessionNotifications`.
 *
 * Only the open project's asks are watched: they are what this window has a list of. The first load
 * seeds what is already open without signalling it, so a window opening on old questions stays quiet.
 */
export function useAskNotifications(
  projectId: number | undefined,
  asks: Ask[] | undefined,
  sessions: ActiveSessionInfo[],
  settings: AppSettings | undefined,
) {
  const navigate = useNavigate();
  // Keyed by project, so switching to another project seeds again rather than signalling all of
  // its open questions as new.
  const seen = useRef<{ projectId: number | undefined; ids: Set<number> } | null>(null);
  const sessionsRef = useRef(sessions);
  const settingsRef = useRef(settings);
  useEffect(() => {
    sessionsRef.current = sessions;
    settingsRef.current = settings;
  });

  useEffect(() => {
    if (!asks) return;
    const known = seen.current;
    if (!known || known.projectId !== projectId) {
      seen.current = { projectId, ids: new Set(asks.map((ask) => ask.id)) };
      return;
    }
    const fresh = newAsks(known.ids, asks);
    for (const ask of asks) known.ids.add(ask.id);
    if (fresh.length === 0) return;

    const window = getCurrentWindow();
    void (async () => {
      const focused = await window.isFocused();
      for (const ask of fresh) {
        const prompt = ask.questions[0]?.prompt ?? "";
        if (focused) {
          const live = sessionsRef.current.some((s) => s.session_id === ask.session_id);
          const target =
            ask.task_id != null
              ? { taskId: ask.task_id }
              : live
                ? { sessionId: ask.session_id }
                : null;
          toast.info("A question is waiting on you", {
            description: prompt,
            action: target ? { label: "Open", onClick: () => navigate(target) } : undefined,
          });
          continue;
        }
        void window.requestUserAttention(UserAttentionType.Critical);
        if (settingsRef.current?.notify_on_input_needed) {
          sendNotification({ title: "A question is waiting on you", body: prompt });
        }
      }
    })();
  }, [projectId, asks, navigate]);
}
