import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { toast } from "sonner";
import { ChevronDown, ChevronUp, Settings } from "lucide-react";
import type { ConnectionKey } from "@/types/bindings";
import { Dialog, DialogContent, DialogTitle } from "@/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/ui/tooltip";
import { AccentBubbles } from "@/components/common/accent-bubbles/AccentBubbles";
import { ThemeToggle } from "@/components/common/theme-toggle/ThemeToggle";
import { GlobalAccentColorPicker } from "@/components/common/accent-color-picker/AccentColorPicker";
import { WindowControls } from "@/components/layout/window-chrome/WindowControls";
import { SettingsPage } from "@/views/settings/settings-page/SettingsPage";
import { SshAuthModal } from "@/components/home/ssh-auth-modal/SshAuthModal";
import type { AuthSubmission } from "@/components/home/ssh-auth-modal/ssh-auth-utils";
import {
  attach,
  connect,
  connectionQueryKeys,
  signInWith,
  useDeleteConnectionMutation,
} from "@/services/connection.service";
import { getErrorMessage } from "@/lib/error-utils";
import { projectKey, useHomeStore } from "@/store/homeStore";
import { AddConnectionPanel } from "./AddConnection";
import { AddProjectDialog } from "@/components/home/AddProjectDialog";
import { ConnectionMenu } from "./ConnectionMenu";
import { ConnectionPanel } from "./ConnectionPanel";
import type { HomeConnection } from "@/components/home/useHomeConnections";
import { Hero } from "./Hero";
import { IntegrationsPanel } from "./IntegrationsPanel";
import type { ProjectCard } from "@/components/home/ProjectTile";
import { VersionBadge } from "./VersionBadge";
import { useHomeConnections } from "@/components/home/useHomeConnections";
import { useHomeSummaries } from "@/components/home/useHomeSummaries";
import { useOpenProject } from "@/components/home/useOpenProject";
import { zoomIntoProject } from "@/components/layout/project-transition/projectTransition";
import { UsageTile } from "@/views/usage/UsageTile";
import { UsageView } from "@/views/usage/UsageView";
import { BotsDashboard } from "@/views/bots/BotsDashboard";
import { useNavigationStore, type NavigationTarget } from "@/store/navigationStore";
import { getSelectedProject } from "@/store/projectStore";
import { connectionKeyStr } from "@/lib/connection-utils";

const LOCAL: ConnectionKey = { type: "local" };
const VIEW_TRANSITION = { duration: 0.22, ease: [0.22, 1, 0.36, 1] } as const;

/**
 * The screen Maestro opens on: every connection with the live state of its projects. It replaces
 * the project picker; see docs/home-dashboard/design.md.
 */
export function HomeView() {
  const queryClient = useQueryClient();
  const deleteConnection = useDeleteConnectionMutation();
  const connections = useHomeConnections();
  const phases = useHomeStore((s) => s.phases);
  const attachedOrder = useHomeStore((s) => s.attachedOrder);
  const minimized = useHomeStore((s) => s.minimized);
  const toggleMinimized = useHomeStore((s) => s.toggleMinimized);
  const hidden = useHomeStore((s) => s.hidden);
  const setHidden = useHomeStore((s) => s.setHidden);
  const { openProject, openPath, opening, importing, dialogs } = useOpenProject({
    switchTo: zoomIntoProject,
  });
  const [settingsFor, setSettingsFor] = useState<ConnectionKey | "app" | null>(null);
  const [addingTo, setAddingTo] = useState<HomeConnection | null>(null);
  const [signInFor, setSignInFor] = useState<HomeConnection | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ up: false, down: false });
  const [usageOpen, setUsageOpen] = useState(false);
  /** The connection whose Bots dashboard is showing, by id. */
  const [botsFor, setBotsFor] = useState<string | null>(null);

  // Which edges of the page have more past them: those fade out and get a chevron.
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const update = () => {
      const up = scroller.scrollTop > 1;
      const down = scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 1;
      setMore((prev) => (prev.up === up && prev.down === down ? prev : { up, down }));
    };
    update();
    scroller.addEventListener("scroll", update, { passive: true });
    // The page grows as connections attach and load, which does not resize the scroller itself.
    const observer = new ResizeObserver(update);
    observer.observe(scroller);
    if (scroller.firstElementChild) observer.observe(scroller.firstElementChild);
    return () => {
      scroller.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, []);

  /** Most of a page, so a line or two stays in view to keep the reader's place. */
  const scrollPage = (direction: 1 | -1) => {
    const scroller = scrollRef.current;
    scroller?.scrollBy({
      top: direction * scroller.clientHeight * 0.85,
      behavior: document.documentElement.classList.contains("reduce-motion") ? "auto" : "smooth",
    });
  };

  // Home attaches to This computer on its own, and to nothing else.
  useEffect(() => {
    if (!useHomeStore.getState().phases.local) void attach(LOCAL);
  }, []);

  const up = connections.filter((connection) => phases[connection.id]?.kind === "up");
  const summaries = useHomeSummaries(up.map((connection) => connection.key));

  // This computer, then the connections attached this session, then the rest; a panel being
  // signed in keeps its place until it is attached.
  const ordered = useMemo(() => {
    const byId = new Map(connections.map((connection) => [connection.id, connection]));
    const attached = attachedOrder
      .filter((id) => id !== "local")
      .flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
    const rest = connections.filter(
      (connection) => connection.id !== "local" && !attachedOrder.includes(connection.id),
    );
    return [connections[0], ...attached, ...rest];
  }, [connections, attachedOrder]);

  const cardsFor = (connection: HomeConnection): ProjectCard[] | null =>
    summaries
      .get(connection.id)
      ?.projects.filter((card) => !hidden.includes(projectKey(connection.id, card.path))) ?? null;

  const removeCard = (connection: HomeConnection, card: ProjectCard) => {
    const key = projectKey(connection.id, card.path);
    setHidden(key, true);
    toast.success(`${card.name} removed from Home`, {
      description: "Its board stays on the server. Open the folder again to bring it back.",
      action: { label: "Undo", onClick: () => setHidden(key, false) },
    });
  };

  /** Opening a folder Home was told to forget brings its tile back. */
  const openFolder = (path: string, connection: HomeConnection) => {
    setHidden(projectKey(connection.id, path), false);
    return openPath(path, connection.key);
  };
  const allCards = up.flatMap((connection) => cardsFor(connection) ?? []);
  const totals = {
    working: allCards.reduce((sum, card) => sum + card.working, 0),
    needYou: allCards.filter((card) => card.needsYou).length,
    toReview: allCards.reduce((sum, card) => sum + card.review, 0),
  };

  /** Connect again, as the panel's Reconnect would, and say whether that brought it back up. */
  const reconnect = async (connection: HomeConnection) => {
    await connect(connection.key);
    return useHomeStore.getState().phases[connection.id]?.kind === "up";
  };

  const withBots = up.filter((connection) => summaries.get(connection.id)?.bots.length);
  const botsConnection = withBots.find((connection) => connection.id === botsFor);

  /** From the Bots dashboard into a project, then to what the row named once it shows. */
  const openInProject = async (projectId: number, target: NavigationTarget) => {
    const connection = botsConnection;
    await openProject(
      projectId,
      undefined,
      connection && connection.key.type !== "local" ? () => reconnect(connection) : undefined,
    );
    if (getSelectedProject()?.id === projectId) {
      useNavigationStore.getState().navigate(target);
    }
  };

  const openCard = (connection: HomeConnection, card: ProjectCard) =>
    card.projectId !== null
      ? openProject(
          card.projectId,
          undefined,
          connection.key.type === "local" ? undefined : () => reconnect(connection),
        )
      : openPath(card.path, connection.key);

  const removeConnection = async (connection: HomeConnection) => {
    await deleteConnection.mutateAsync(connection.key);
    toast.success(`${connection.name} removed`);
  };

  const changeSignIn = async (submission: AuthSubmission) => {
    const connection = signInFor;
    if (!connection || connection.key.type !== "ssh") return;
    setSigningIn(true);
    try {
      await signInWith(connection.key, submission);
      setSignInFor(null);
      await queryClient.invalidateQueries({ queryKey: connectionQueryKeys.list() });
      await attach(connection.key);
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="relative h-screen overflow-hidden bg-background text-sm text-foreground">
      {/* The screen paints its own background, so these cannot sit behind it on a negative
          layer the way they do in the header — they go at z-0 and the content is raised. */}
      <span aria-hidden className="screen-gradient z-0" />

      {/* No AppHeader here, so this strip is the window's drag region. */}
      <div
        data-tauri-drag-region
        className="absolute inset-x-0 top-0 z-20 flex h-12 items-center justify-end gap-1 px-4"
      >
        <GlobalAccentColorPicker />
        <ThemeToggle />
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                onClick={() => setSettingsFor("app")}
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-foreground/7 [&>svg]:h-4 [&>svg]:w-4 [&>svg]:text-muted-foreground"
                aria-label="Settings"
              />
            }
          >
            <Settings />
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={8}>
            <p className="text-xs">Settings</p>
          </TooltipContent>
        </Tooltip>
        <WindowControls className="-mr-2 ml-1" />
      </div>

      {/* Between the drag strip and the version line; the page scrolls inside with no bar. */}
      <div
        data-more-up={more.up || undefined}
        data-more-down={more.down || undefined}
        className="home-scroll absolute inset-x-0 top-12 bottom-12"
      >
        <AccentBubbles variant="screen" className="home-bubbles" />
        <span aria-hidden className="home-edge home-edge-top" />
        <span aria-hidden className="home-edge home-edge-bottom" />
        <div ref={scrollRef} className="absolute inset-0 scrollbar-none overflow-y-auto">
          <main className="relative z-10 mx-auto max-w-[1200px] px-12 pt-8 pb-10">
            {/* Into the charts and back: the Usage view rises in, Home recedes behind it. */}
            <AnimatePresence mode="wait" initial={false}>
              {botsConnection ? (
                <motion.div
                  key="bots"
                  initial={{ opacity: 0, scale: 0.97, y: 16 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.97, y: 16 }}
                  transition={VIEW_TRANSITION}
                >
                  <BotsDashboard
                    connection={botsConnection}
                    choices={withBots}
                    onSwitch={(key) => setBotsFor(connectionKeyStr(key))}
                    onBack={() => setBotsFor(null)}
                    onOpen={(projectId, target) => void openInProject(projectId, target)}
                  />
                </motion.div>
              ) : usageOpen ? (
                <motion.div
                  key="usage"
                  initial={{ opacity: 0, scale: 0.97, y: 16 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.97, y: 16 }}
                  transition={VIEW_TRANSITION}
                >
                  <UsageView
                    attached={up.map((connection) => connection.key)}
                    onBack={() => setUsageOpen(false)}
                    onConnect={(key) => {
                      setUsageOpen(false);
                      void connect(key);
                    }}
                  />
                </motion.div>
              ) : (
                <motion.div
                  key="home"
                  initial={{ opacity: 0, scale: 1.02 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 1.02 }}
                  transition={VIEW_TRANSITION}
                >
                  <Hero
                    working={totals.working}
                    needYou={totals.needYou}
                    toReview={totals.toReview}
                    aside={
                      <UsageTile
                        onOpen={() => {
                          scrollRef.current?.scrollTo({ top: 0 });
                          setUsageOpen(true);
                        }}
                      />
                    }
                  />
                  <div className="mb-5 grid grid-cols-2 gap-5">
                    <AddConnectionPanel />
                    <IntegrationsPanel />
                  </div>
                  <div className="grid grid-cols-2 gap-5">
                    {ordered.map((connection) => {
                      const phase = phases[connection.id] ?? { kind: "idle" as const };
                      const summary = summaries.get(connection.id);
                      return (
                        <ConnectionPanel
                          key={connection.id}
                          connection={
                            connection.id === "local" && summary?.hostname
                              ? { ...connection, detail: summary.hostname }
                              : connection
                          }
                          phase={phase}
                          projects={cardsFor(connection)}
                          runningAutomations={summary?.runningAutomations ?? 0}
                          bots={
                            summary && {
                              list: summary.bots,
                              questions: summary.botQuestions,
                              suggestions: summary.botSuggestions,
                            }
                          }
                          onOpenBots={() => {
                            scrollRef.current?.scrollTo({ top: 0 });
                            setBotsFor(connection.id);
                          }}
                          minimized={minimized.includes(connection.id)}
                          onToggleMinimized={() => toggleMinimized(connection.id)}
                          openingProject={opening}
                          onOpenProject={(card) => void openCard(connection, card)}
                          onRemoveProject={(card) => removeCard(connection, card)}
                          onAddProject={() => setAddingTo(connection)}
                          menu={
                            <ConnectionMenu
                              connection={connection}
                              phase={phase}
                              projects={cardsFor(connection)}
                              server={summary?.server ?? null}
                              onSettings={() => setSettingsFor(connection.key)}
                              onChangeSignIn={() => setSignInFor(connection)}
                              onRemove={
                                connection.id === "local"
                                  ? undefined
                                  : () => removeConnection(connection)
                              }
                            />
                          }
                        />
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </main>
        </div>
      </div>

      {/* Outside the page, centred on the strip above and the version line below. */}
      {more.up && (
        <button
          type="button"
          data-direction="up"
          onClick={() => scrollPage(-1)}
          aria-label="Scroll up"
          className="home-chevron absolute top-2.5 left-1/2 z-30 flex h-7 w-10 -translate-x-1/2 cursor-pointer items-center justify-center transition-opacity starting:opacity-0 [&>svg]:h-5 [&>svg]:w-5"
        >
          <ChevronUp strokeWidth={2.4} />
        </button>
      )}
      {more.down && !importing && (
        <button
          type="button"
          data-direction="down"
          onClick={() => scrollPage(1)}
          aria-label="Scroll down"
          className="home-chevron absolute bottom-2.5 left-1/2 z-30 flex h-7 w-10 -translate-x-1/2 cursor-pointer items-center justify-center transition-opacity starting:opacity-0 [&>svg]:h-5 [&>svg]:w-5"
        >
          <ChevronDown strokeWidth={2.4} />
        </button>
      )}

      <VersionBadge />

      {importing && (
        <div className="home-pill absolute bottom-6 left-1/2 z-40 -translate-x-1/2 rounded-lg px-3 py-1.5 text-xs">
          Moving this project's board to its server…
        </div>
      )}

      <Dialog open={settingsFor !== null} onOpenChange={(open) => !open && setSettingsFor(null)}>
        {/* The close button defaults to `top-4`, which centres a 32px control against a 64px
            header — this one sits in a 48px strip, so it needs `top-2` to line up. */}
        <DialogContent className="flex h-[85vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl [&>[data-slot=dialog-close]]:top-2">
          <DialogTitle className="sr-only">Settings</DialogTitle>
          <div className="min-h-0 flex-1">
            <SettingsPage
              headerPadEnd
              framed={false}
              connection={settingsFor === "app" || settingsFor === null ? undefined : settingsFor}
            />
          </div>
        </DialogContent>
      </Dialog>

      <AddProjectDialog
        connection={addingTo}
        onClose={() => setAddingTo(null)}
        onOpenPath={(path) => openFolder(path, addingTo ?? connections[0])}
        onOpenProject={(projectId) => openProject(projectId)}
      />
      <SshAuthModal
        open={signInFor !== null}
        username={signInFor?.ssh?.username ?? ""}
        host={signInFor?.ssh?.host}
        onSubmit={(submission) => void changeSignIn(submission)}
        onCancel={() => setSignInFor(null)}
        loading={signingIn}
      />
      {dialogs}
    </div>
  );
}
