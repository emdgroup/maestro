import { useEffect, useState, useRef, lazy, Suspense, useCallback, useMemo } from "react";
import { useAsksQuery, useBotsQuery, useSuggestionsQuery } from "@/services/bot.service";
import { useAskNotifications } from "@/hooks/useAskNotifications";
import { useSuggestionNotifications } from "@/hooks/useSuggestionNotifications";
import { useQueryClient } from "@tanstack/react-query";
import { listen } from "@tauri-apps/api/event";
import { toast } from "sonner";
import { ShortcutHintProvider } from "@/components/common/shortcut-hint/ShortcutHintProvider";
import { useShortcuts } from "@/hooks/useShortcuts";
import { motion, useAnimationControls } from "framer-motion";
import { useSelectedProject, useSelectedProjectActions } from "@/store/projectStore";
import { AppHeader } from "@/components/layout/app-header/AppHeader";
import { HomeView } from "@/views/home/HomeView";
import { AccentBubbles } from "@/components/common/accent-bubbles/AccentBubbles";
import { useSettings } from "@/services/settings.service";
import { useActiveSessionsQuery } from "@/services/execution.service";
import { useSessionNotifications } from "@/hooks/useSessionNotifications";
import {
  useCleanupZombieWorktreesMutation,
  usePrefetchWorktrees,
} from "@/services/worktree.service";
import { useConnectionHealth } from "@/hooks/useConnectionHealth";
import { useServerEventSync } from "@/services/tauri-events";
import { useConnectionLossEvents } from "@/services/connection.service";
import { DisconnectBackdrop } from "@/components/common/disconnect-backdrop/DisconnectBackdrop";
import {
  useActiveTab,
  useSlideDirection,
  useNavigationActions,
  type ViewType,
} from "@/store/navigationStore";
import { useProjectSettings } from "@/services/project.service";
import { PAGE_TRANSITION_DURATION, PAGE_TRANSITION_EASING } from "@/utils/constants/animations";
import { KanbanProvider } from "@/contexts/KanbanContext";
import { BoardActionsProvider } from "@/contexts/BoardActionsContext";
import { connectionKeyFromProject } from "@/lib/connection-utils";
import { TooltipProvider } from "@/ui/tooltip";
import { cn } from "@/lib/utils";
import {
  integrationQueryKeys,
  useDetectIssueTracking,
  useListIntegrations,
  useProjectIssueTrackingConfig,
} from "@/services/integration.service";
import { IntegrationMissingDialog } from "@/views/home/integrations/IntegrationMissingDialog";
import { useUpdater } from "@/hooks/useUpdater";
import { useProjectStartupTab } from "@/hooks/useProjectStartupTab";
import { useDefaultAgentFallback } from "@/hooks/useDefaultAgentFallback";
import { useProjectAgentIntro } from "@/hooks/useProjectAgentIntro";
import { UpdateSplashScreen } from "@/components/execution/UpdateSplashScreen";
import { ProjectTakeoverDialog } from "@/components/common/ProjectTakeoverDialog";
import { basename } from "@/lib/path-utils";
import {
  registerProjectMain,
  slideIn,
} from "@/components/layout/project-transition/projectTransition";
import "./App.css";

// Lazy load views for code splitting (performance optimization)
const KanbanView = lazy(() =>
  import("@/views/kanban/KanbanView").then((m) => ({ default: m.KanbanView })),
);
const AgentsView = lazy(() =>
  import("@/views/agents/AgentsView").then((m) => ({ default: m.AgentsView })),
);
const WorktreesView = lazy(() =>
  import("@/views/worktrees/WorktreesView").then((m) => ({ default: m.WorktreesView })),
);
const CollectionsView = lazy(() =>
  import("@/views/collections/CollectionsView").then((m) => ({ default: m.CollectionsView })),
);
const SettingsDialog = lazy(() =>
  import("@/views/settings/SettingsDialog").then((m) => ({ default: m.SettingsDialog })),
);

const NOOP = () => {};

function App() {
  const [dismissedForProjectId, setDismissedForProjectId] = useState<number | null>(null);

  // Subscribe to project store for project selection
  const currentProject = useSelectedProject();
  const { clearSelectedProject } = useSelectedProjectActions();

  // Query hooks for settings
  const { isLoading: settingsLoading, error: settingsError, data: appSettings } = useSettings();

  // Updater — startup check fires once when settings are ready
  const { status: updateStatus, checkForUpdates } = useUpdater();
  const autoUpdate = appSettings?.auto_update ?? false;

  useEffect(() => {
    if (!settingsLoading && !settingsError) {
      checkForUpdates(autoUpdate);
    }
    // Run once on mount after settings resolve
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsLoading]);

  // Raised here rather than inside AgentsView, which is lazy: an automation that fires while the
  // user is on another tab asks its question to a view that may never have been mounted, and the
  // whole point of a scheduled run is that nobody is watching it.
  const { data: sessions = [] } = useActiveSessionsQuery(currentProject?.id);
  useSessionNotifications(sessions, appSettings);
  const { data: asks } = useAsksQuery(currentProject?.id ?? null);
  useAskNotifications(currentProject?.id, asks, sessions, appSettings);
  const { data: suggestions } = useSuggestionsQuery(currentProject?.id ?? null);
  const { data: bots } = useBotsQuery(currentProject?.id ?? null);
  useSuggestionNotifications(currentProject?.id, suggestions, bots);

  // Page routing backed by navigationStore
  const activeTab = useActiveTab();
  const slideDirection = useSlideDirection();
  const { setActiveTab, openSettings } = useNavigationActions();

  useShortcuts("global", {
    "tab-board": () => setActiveTab("kanban"),
    "tab-agents": () => setActiveTab("agents"),
    "tab-worktrees": () => setActiveTab("worktrees"),
    "tab-collections": () => setActiveTab("collections"),
    "open-settings": () => openSettings(),
    "prevent-reload": () => {},
    "prevent-reload-shift": () => {},
    "prevent-reload-f5": () => {},
  });

  const agentsControls = useAnimationControls();
  const kanbanControls = useAnimationControls();
  const worktreesControls = useAnimationControls();
  const collectionsControls = useAnimationControls();
  const prevTabRef = useRef<ViewType>(activeTab);

  const projectControls = useAnimationControls();
  const hasProject = currentProject !== null;
  useEffect(() => {
    if (hasProject) return registerProjectMain(projectControls);
  }, [hasProject, projectControls]);
  // A switch from the header's menus slid the last project out; this brings the new one in.
  const shownProjectId = currentProject?.id;
  useEffect(() => {
    if (shownProjectId !== undefined) slideIn();
  }, [shownProjectId]);

  const viewControls = useMemo(
    () =>
      ({
        kanban: kanbanControls,
        agents: agentsControls,
        worktrees: worktreesControls,
        collections: collectionsControls,
      }) satisfies Record<ViewType, ReturnType<typeof useAnimationControls>>,
    [kanbanControls, agentsControls, worktreesControls, collectionsControls],
  );

  // Zombie worktree cleanup on project open (REQ-36)
  const { mutate: cleanupZombies } = useCleanupZombieWorktreesMutation();
  const prefetchWorktrees = usePrefetchWorktrees();

  // D-19 cascade check: verify issue tracking integration is still connected after project opens
  const { data: integrations, isLoading: integrationsLoading } = useListIntegrations();
  const { data: issueTrackingConfig, isLoading: issueTrackingLoading } =
    useProjectIssueTrackingConfig(currentProject?.id ?? 0);

  // Derive issue tracking from the git remote on project open. The command only writes
  // when the project has no config yet, so this settles to a no-op after the first open.
  const queryClient = useQueryClient();
  const projectId = currentProject?.id;
  const { data: detectedIssueTracking } = useDetectIssueTracking(projectId ?? 0);
  useEffect(() => {
    if (projectId === undefined || !detectedIssueTracking?.applied) return;
    void queryClient.invalidateQueries({
      queryKey: integrationQueryKeys.projectIssueTracking(projectId),
    });
  }, [projectId, detectedIssueTracking?.applied, queryClient]);

  // Derived: true only when the user dismissed the dialog for the current project specifically.
  const integrationDismissed = dismissedForProjectId === currentProject?.id;

  // Derived: show the dialog when project is loaded, queries settled, config present, and not connected.
  const showMissingDialog =
    !integrationDismissed &&
    !!currentProject &&
    !integrationsLoading &&
    !issueTrackingLoading &&
    !!issueTrackingConfig &&
    !integrations?.find((i) => i.provider === issueTrackingConfig.provider && i.connected);

  // Stable connection key — memoized so downstream hooks don't churn on every render.
  const connection = useMemo(
    () => (currentProject ? connectionKeyFromProject(currentProject) : { type: "local" as const }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      currentProject?.id,
      currentProject?.connection_id,
      currentProject?.wsl_connection_id,
      currentProject?.docker_connection_id,
    ],
  );

  // The backend's change events, subscribed once here rather than inside each list hook — those
  // are called per card, so a listener in the hook was one native subscription per card.
  useServerEventSync(projectId);
  // Here rather than in Home, which is unmounted while a project is open: a connection that drops
  // then has to read as unreachable when the user goes back, not as up.
  useConnectionLossEvents();

  // Health of whichever connection this project lives on — every type, not just SSH.
  const {
    state: connectionHealth,
    attempt: reconnectAttempt,
    maxAttempts: reconnectMaxAttempts,
    dismiss: dismissBackdrop,
  } = useConnectionHealth(currentProject ? connection : null);

  // Leave Connection: reset health state then navigate back to project picker
  const handleLeaveConnection = useCallback(() => {
    dismissBackdrop();
    clearSelectedProject();
  }, [dismissBackdrop, clearSelectedProject]);

  // This window lost its project to another one, or went quiet long enough for the server to take
  // it. Back to the picker either way; the app itself stays open.
  useEffect(() => {
    const unlisten = listen<{
      project_path: string;
      reason: { kind: "taken_over"; by: string } | { kind: "stale" };
    }>("project-kicked", ({ payload }) => {
      clearSelectedProject();
      const project = basename(payload.project_path);
      toast.info(
        payload.reason.kind === "taken_over"
          ? `Maestro on ${payload.reason.by} took over ${project}`
          : `${project} was released after this window stopped answering its server`,
      );
    });
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, [clearSelectedProject]);

  useEffect(() => {
    const prevTab = prevTabRef.current;
    prevTabRef.current = activeTab;
    if (prevTab === activeTab) return;

    const exitingTab = prevTab;
    viewControls[exitingTab]
      .start({
        x: `${-100 * slideDirection}%`,
        opacity: 0,
        transition: { duration: PAGE_TRANSITION_DURATION, ease: PAGE_TRANSITION_EASING },
      })
      .then(() => {
        // Reset x to 0 so stale percentage pixels don't affect layout on window resize.
        // Guard: only reset if this tab is still inactive.
        if (prevTabRef.current !== exitingTab) {
          viewControls[exitingTab].set({ x: 0, opacity: 0 });
        }
      });

    viewControls[activeTab].set({ x: `${100 * slideDirection}%`, opacity: 0 });
    viewControls[activeTab].start({
      x: 0,
      opacity: 1,
      transition: { duration: PAGE_TRANSITION_DURATION, ease: PAGE_TRANSITION_EASING },
    });
  }, [activeTab, slideDirection, viewControls]);

  useEffect(() => {
    if (currentProject) {
      prefetchWorktrees(currentProject.id, currentProject.path);
      cleanupZombies({
        projectId: currentProject.id,
        repoPath: currentProject.path,
      });
    }
  }, [currentProject, cleanupZombies, prefetchWorktrees]);

  // Startup preferences — applied once per project open.
  const projectSettingsQuery = useProjectSettings(currentProject?.id ?? 0);
  const projectSettings = projectSettingsQuery.data;
  useProjectStartupTab(currentProject?.id ?? null, projectSettings?.startup_tab, setActiveTab);

  // A project with no default agent gets the first one installed, so its first task can run, and
  // its first open shows the user where that came from and how to change it.
  useDefaultAgentFallback(currentProject?.id ?? null, connection);
  useProjectAgentIntro(
    currentProject?.id ?? null,
    projectSettings?.startup_tab,
    projectSettingsQuery.isSuccess,
  );

  if (settingsLoading) {
    return (
      <div className="app">
        <p>Loading...</p>
      </div>
    );
  }

  if (settingsError) {
    return (
      <div className="app">
        <p>Error loading settings: {settingsError.message}</p>
      </div>
    );
  }

  if (autoUpdate && updateStatus.phase === "downloading") {
    return <UpdateSplashScreen status={updateStatus} />;
  }

  if (!currentProject) {
    return (
      <TooltipProvider>
        <HomeView />
      </TooltipProvider>
    );
  }

  const fallback = (
    <div className="flex items-center justify-center h-full">
      <p className="text-sm text-muted-foreground">Loading...</p>
    </div>
  );

  return (
    <TooltipProvider>
      <ShortcutHintProvider>
        {/* Named so the view transition from Home morphs the project's tile into this window. */}
        <div className="app relative isolate flex flex-col h-screen bg-background [view-transition-name:project-zoom]">
          {/* Every view sits on Home's screen: one accent tint and its bubbles from the top of the
              window down, behind the header and the view alike. Each view's outer layer is
              transparent over it, and only its inner panels are opaque. */}
          <AccentBubbles variant="screen" className="-z-10" />
          <span aria-hidden className="screen-gradient -z-10" />
          <AppHeader
            currentProject={currentProject}
            activeView={activeTab}
            onViewChange={setActiveTab}
            onOpenSettings={openSettings}
            connectionQuiet={connectionHealth === "quiet"}
          />
          <main className="relative flex-1 overflow-hidden">
            {/* Slides up or down when the window switches project; `main` clips it. */}
            <motion.div animate={projectControls} className="absolute inset-0">
              {/* Agents View — always mounted, imperative animation */}
              <motion.div
                initial={{ opacity: activeTab === "agents" ? 1 : 0 }}
                animate={agentsControls}
                className={cn(
                  "absolute inset-0 overflow-hidden",
                  activeTab !== "agents" && "pointer-events-none",
                )}
              >
                <Suspense fallback={fallback}>
                  <AgentsView
                    projectId={currentProject.id}
                    repoPath={currentProject.path}
                    connection={connection}
                  />
                </Suspense>
              </motion.div>
              {/* Kanban View — always mounted, imperative animation */}
              <motion.div
                initial={{ opacity: activeTab === "kanban" ? 1 : 0 }}
                animate={kanbanControls}
                className={cn(
                  "absolute inset-0 overflow-hidden",
                  activeTab !== "kanban" && "pointer-events-none",
                )}
              >
                <Suspense fallback={fallback}>
                  <KanbanProvider
                    projectId={currentProject.id}
                    projectPath={currentProject.path}
                    connection={connection}
                    onTaskClick={NOOP}
                  >
                    <BoardActionsProvider>
                      <KanbanView />
                    </BoardActionsProvider>
                  </KanbanProvider>
                </Suspense>
              </motion.div>

              {/* Worktrees View — always mounted, imperative animation */}
              <motion.div
                initial={{ opacity: activeTab === "worktrees" ? 1 : 0 }}
                animate={worktreesControls}
                className={cn(
                  "absolute inset-0 overflow-hidden",
                  activeTab !== "worktrees" && "pointer-events-none",
                )}
              >
                <Suspense fallback={fallback}>
                  <WorktreesView
                    projectId={currentProject.id}
                    repoPath={currentProject.path}
                    connection={connection}
                  />
                </Suspense>
              </motion.div>

              {/* Collections View — always mounted, imperative animation */}
              <motion.div
                initial={{ opacity: activeTab === "collections" ? 1 : 0 }}
                animate={collectionsControls}
                className={cn(
                  "absolute inset-0 overflow-hidden",
                  activeTab !== "collections" && "pointer-events-none",
                )}
              >
                <Suspense fallback={fallback}>
                  <CollectionsView
                    projectId={currentProject.id}
                    projectPath={currentProject.path}
                    connection={connection}
                  />
                </Suspense>
              </motion.div>
            </motion.div>
          </main>

          {/* Settings, over whichever view is showing. Lazy like the views, so its chunk is only
              fetched once somebody opens it. */}
          <Suspense fallback={null}>
            <SettingsDialog projectId={currentProject.id} connection={connection} />
          </Suspense>

          <ProjectTakeoverDialog />

          {/* D-19 cascade check: block project access when issue tracking integration is missing */}
          <IntegrationMissingDialog
            open={showMissingDialog}
            projectId={currentProject.id}
            provider={issueTrackingConfig?.provider ?? ""}
            onFixIntegration={clearSelectedProject}
            onDropConfig={() => setDismissedForProjectId(currentProject?.id ?? null)}
          />

          {/* Blocks interaction once the connection is actually gone. "quiet" is deliberately
              absent: the server has only stopped answering, the work is still reachable, and the
              header reports it without taking the app away. */}
          {connectionHealth !== "connected" && connectionHealth !== "quiet" && (
            <DisconnectBackdrop
              state={connectionHealth}
              connection={connection}
              attempt={reconnectAttempt}
              maxAttempts={reconnectMaxAttempts}
              onLeaveConnection={handleLeaveConnection}
            />
          )}
        </div>
      </ShortcutHintProvider>
    </TooltipProvider>
  );
}

export default App;
