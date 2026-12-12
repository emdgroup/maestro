import { useState, useRef, useEffect, type SetStateAction } from "react";
import { AskCard } from "@/components/common/AskCard";
import { useAsksQuery } from "@/services/bot.service";
import { SegmentThumb } from "@/components/common/SegmentThumb";
import { AnimatePresence, motion } from "framer-motion";
import { zoomDialogToCard } from "@/components/kanban/taskZoom";
import {
  Ban,
  Bot,
  BotMessageSquare,
  Play,
  Repeat,
  RotateCcw,
  ScanEye,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useBoardActionsContext, useTaskSession } from "@/contexts/BoardActionsContext";
import { LoopActions } from "@/components/kanban/loop/LoopActions";
import {
  LoopDetailsSection,
  type LoopDetailsHandle,
} from "@/components/kanban/loop/LoopDetailsSection";
import { useNavigate } from "@/store/navigationStore";
import { useBoardActions } from "@/store/boardStore";
import type { BranchMode, TaskPriority, WorkspaceMode, WorktreeWithStatus } from "@/types/bindings";
import { MAESTRO_BRANCH_PREFIX, taskBranchName } from "@/lib/generateSessionName";
import { Button } from "@/ui/button";
import { cn } from "@/lib/utils";
import { IssueTypeChip } from "@/components/kanban/shared/IssueTypeChip";
import { Dialog, DialogContent, DialogTitle, DialogHeader } from "@/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/ui/tabs";
import { SEGMENT_LIST, SEGMENT_TRIGGER } from "@/lib/segmented";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/ui/alert-dialog";
import {
  useTasksQuery,
  useUpdateTask,
  useArchiveTaskMutation,
  useCancelTaskMutation,
  useDeleteTaskMutation,
  useAddTaskAttachmentMutation,
  useTaskCommentsQuery,
  useStopTaskMutation,
} from "@/services/task.service";
import { useSelectedProject, useIsGitRepo } from "@/store/projectStore";
import { useNavigationActions } from "@/store/navigationStore";
import { useIsTaskEditable } from "@/hooks/useIsTaskEditable";
import { useTaskHold } from "@/hooks/useTaskHold";
import { useShortcuts } from "@/hooks/useShortcuts";
import { ShortcutHint } from "@/components/common/shortcut-hint/ShortcutHint";
import { EditableField } from "./EditableField";
import { useDraggableFileInput } from "@/components/kanban/shared/useFileInput";
import { DescriptionWithAttachments } from "@/components/kanban/shared/DescriptionWithAttachments";
import { AttachmentSection } from "./AttachmentSection";
import { WorkspaceSelector } from "@/components/common/workspace-mode/WorkspaceSelector";
import { TaskMetadataPills } from "@/components/kanban/shared/TaskMetadataPills";
import { useWorktreesQuery } from "@/services/worktree.service";
import { OutcomeThread } from "./OutcomeThread";
import { TaskStatusChip } from "./TaskStatusChip";
import { StartOverDialog, runControls } from "./StartOverDialog";

/** Execute and Save take each other's place, so one is seen replacing the other. */
const FOOTER_SWAP = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -8 },
  transition: { duration: 0.2, ease: [0.2, 0.8, 0.2, 1] },
} as const;

interface TaskDraft {
  title: string;
  description: string;
  priority: TaskPriority;
  workspaceMode: WorkspaceMode;
  workspaceWorktreeId: number | null;
  baseBranch: string;
  branchMode: BranchMode;
  /** The part after `maestro/`. Empty keeps the name generated from the task at spawn. */
  branchSuffix: string;
  labels: string[];
}

type Tab = "loop" | "details" | "outcome";

interface TaskDetailModalProps {
  taskId: number | null;
}

export const TaskDetailModal = ({ taskId }: TaskDetailModalProps) => {
  const selectedProject = useSelectedProject();
  const isGitRepo = useIsGitRepo();
  const projectId = selectedProject?.id ?? null;

  const { data: tasks } = useTasksQuery(projectId);
  const task = (tasks ?? []).find((t) => t.id === taskId) ?? null;
  const { data: worktrees } = useWorktreesQuery(projectId ?? undefined, selectedProject?.path);

  const updateTask = useUpdateTask();
  const archiveTask = useArchiveTaskMutation();
  const cancelTask = useCancelTaskMutation();
  const deleteTask = useDeleteTaskMutation();
  const addAttachment = useAddTaskAttachmentMutation();
  const addAttachmentRef = useRef(addAttachment);
  addAttachmentRef.current = addAttachment;

  // Same query key `OutcomeThread` uses, so the count on the tab costs no extra call.
  const { data: comments = [] } = useTaskCommentsQuery(projectId, taskId ?? undefined);
  const { data: asks } = useAsksQuery(projectId);
  const taskAsks = (asks ?? []).filter((ask) => ask.task_id != null && ask.task_id === taskId);

  const [tab, setTab] = useState<Tab>("details");
  const isLoop = task?.run_mode === "Loop";

  // A different task opens onto its first tab, whatever tab the last one was left on: a loop's is
  // the loop itself.
  // The loop draft is the opened task's, so its unsaved mark does not outlive it either.
  const [loopDirty, setLoopDirty] = useState(false);
  useEffect(() => {
    setTab(isLoop ? "loop" : "details");
    setLoopDirty(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId]);

  const loopDetails = useRef<LoopDetailsHandle>(null);
  const navigate = useNavigate();
  const { execute, canPrepare, executingTaskId } = useBoardActionsContext();
  const { openReview } = useBoardActions();
  const session = useTaskSession(taskId ?? -1);
  const stopTask = useStopTaskMutation();
  const join = () => {
    setActiveTaskId(null);
    if (task) navigate({ agentId: String(task.id) });
  };

  const { setActiveTaskId } = useNavigationActions();

  const isEditable = useIsTaskEditable(taskId);

  // Held while the modal is open, so auto-mode cannot start the task the user is halfway through
  // rewriting — the agent would be given a prompt the user had already moved on from. Only before
  // the task starts: once under way, holding it kept the next stage from starting while the user
  // watched, and a loop sent back from here sat until the modal closed.
  useTaskHold(projectId, taskId, taskId !== null && task?.phase == null);

  const [draft, setDraft] = useState<TaskDraft>({
    title: "",
    description: "",
    priority: "None",
    workspaceMode: "NewWorktree",
    workspaceWorktreeId: null,
    baseBranch: "",
    branchMode: "Create",
    branchSuffix: "",
    labels: [],
  });

  const isDirty = useRef(false);

  // Reset dirty flag whenever a different task is opened.
  useEffect(() => {
    isDirty.current = false;
  }, [taskId]);

  // Sync draft from server when task data changes, but not while the user is editing.
  useEffect(() => {
    if (task && !isDirty.current) {
      setDraft({
        title: task.title,
        description: task.description ?? "",
        priority: task.priority,
        workspaceMode: task.workspace_mode,
        workspaceWorktreeId: task.workspace_worktree_id ?? null,
        baseBranch: task.base_branch ?? "",
        branchMode: task.workspace_branch_mode,
        // Stored with the prefix, edited without it.
        branchSuffix: task.workspace_branch?.replace(MAESTRO_BRANCH_PREFIX, "") ?? "",
        labels: task.labels ?? [],
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task]);

  function markDirtySetDraft(updater: SetStateAction<TaskDraft>) {
    isDirty.current = true;
    setDraft(updater);
  }

  // No description line any more: the attachment list below is the record, and a line the user
  // could delete without detaching anything only made the description look like the registry.
  const { pickFiles, isDragging } = useDraggableFileInput(
    isEditable ?? false,
    (filename, filePath) =>
      addAttachmentRef.current.mutate({
        projectId: task!.project_id,
        taskId: task!.id,
        filename,
        filePath,
      }),
  );

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [startOverOpen, setStartOverOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);

  function handleRequestClose() {
    if ((isEditable && isDirty.current) || loopDirty) {
      setDiscardOpen(true);
      return;
    }
    closeToCard();
  }

  /** Back into the card the dialog grew out of, for the closes that leave that card on the board. */
  function closeToCard() {
    if (taskId === null) return;
    zoomDialogToCard(taskId, () => setActiveTaskId(null));
  }

  useShortcuts("taskDetail", {
    "task-back": () => {
      if (!task) return;
      if (document.querySelector('[role="alertdialog"]')) return;
      handleRequestClose();
    },
    "task-delete": () => {
      if (task !== null && task.status !== "Done") setDeleteOpen(true);
    },
    "task-save": () => {
      if ((isEditable || loopDirty) && task) void handleSave();
    },
  });

  async function handleSave() {
    if (!task || draft.title.trim().length < 3) return;
    try {
      await loopDetails.current?.save();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
      return;
    }
    if (!isEditable) {
      // A queued loop stays open: saving is what brings Execute back, and that is the next move.
      if (task.status !== "Queue") closeToCard();
      return;
    }
    updateTask.mutate(
      {
        projectId: task.project_id,
        taskId: task.id,
        updates: {
          title: draft.title.trim(),
          description: draft.description || null,
          priority: draft.priority,
          // A non-git project offers no workspace choice, so it can only be the project directory.
          workspace_mode: isGitRepo ? draft.workspaceMode : "RepositoryDirectory",
          workspace_worktree_id: draft.workspaceWorktreeId ?? undefined,
          workspace_branch_mode: draft.branchMode,
          workspace_branch: draft.branchSuffix.trim()
            ? `${MAESTRO_BRANCH_PREFIX}${draft.branchSuffix.trim()}`
            : undefined,
          base_branch: draft.baseBranch || undefined,
          labels: draft.labels,
        },
      },
      {
        onSuccess: () => {
          isDirty.current = false;
          closeToCard();
        },
      },
    );
  }

  const isPendingDeleteOrArchive = deleteTask.isPending || archiveTask.isPending;
  const controls = task ? runControls(task) : { live: false, startOver: false };

  return (
    <Dialog
      open={taskId !== null}
      onOpenChange={(open) => {
        if (!open) handleRequestClose();
      }}
      disablePointerDismissal={isEditable ?? false}
    >
      <DialogContent
        data-task-dialog
        showCloseButton={false}
        // Fixed rather than sized to content: with the body in tabs, `w-fit`/`max-h` resized and
        // re-centred the whole dialog on every tab click, because the two panels do not measure
        // the same. The description is `flex-1`, so the fixed height is spent on it.
        className="sm:w-320 sm:max-w-[90vw] h-[85vh] flex flex-col p-0 gap-0 overflow-hidden"
      >
        {task === null ? (
          <div className="flex flex-col items-center justify-center gap-4 py-16">
            <p className="text-muted-foreground">Task not found</p>
            <Button variant="outline" onClick={() => setActiveTaskId(null)}>
              Close
            </Button>
          </div>
        ) : (
          <>
            {/* Header */}
            <DialogHeader className="flex-row items-center gap-3 px-6 pt-4 shrink-0">
              <DialogTitle>
                {isEditable ? "Edit task" : "Task detail"} ·{" "}
                {task.is_imported ? task.external_id : `task-${task.id}`}
              </DialogTitle>
              {isLoop && (
                <span className="flex items-center gap-1 rounded bg-accent/12 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent">
                  <Repeat className="size-3" />
                  Loop
                </span>
              )}
              <div className="flex-1" />
              <TaskStatusChip task={task} />
              <ShortcutHint shortcutId="task-back">
                <Button
                  variant="ghost"
                  size="icon"
                  className="shrink-0 size-7 rounded-full"
                  onClick={handleRequestClose}
                >
                  <X className="size-4" />
                  <span className="sr-only">Close</span>
                </Button>
              </ShortcutHint>
            </DialogHeader>

            {/* Body */}
            <div className="flex flex-1 min-h-0">
              <Tabs
                value={tab}
                onValueChange={(v) => setTab(v as Tab)}
                className="flex-1 min-w-0 min-h-0 px-6 py-4 gap-4"
              >
                <TabsList className={cn("shrink-0", SEGMENT_LIST)}>
                  <SegmentThumb />
                  {isLoop && (
                    <TabsTrigger value="loop" className={SEGMENT_TRIGGER}>
                      Loop
                    </TabsTrigger>
                  )}
                  <TabsTrigger value="details" className={SEGMENT_TRIGGER}>
                    Details
                  </TabsTrigger>
                  <TabsTrigger value="outcome" className={SEGMENT_TRIGGER}>
                    Outcome{comments.length > 0 ? ` (${comments.length})` : ""}
                  </TabsTrigger>
                </TabsList>

                {/* Above every tab's content: the task waits on these, whichever tab is open. */}
                {projectId !== null &&
                  taskAsks.map((ask) => (
                    <AskCard key={ask.id} ask={ask} projectId={projectId} className="shrink-0" />
                  ))}

                {/* An automation's agent drafted it: nothing runs until the user has read it. */}
                {task.drafted_by && task.status === "Planning" && (
                  <div className="flex shrink-0 items-start gap-3 rounded-xl border border-foreground/7 bg-background/50 p-3 text-xs">
                    <Bot className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    <div className="flex-1 space-y-1">
                      <div className="font-medium">
                        Drafted by the automation “{task.drafted_by.automation}”
                        {task.drafted_by.run != null && <> #{task.drafted_by.run}</>}
                      </div>
                      <div className="text-muted-foreground">
                        Check the goal{isLoop ? ", the checks and the limits" : ""}, then queue it
                        to run it. Nothing runs before that.
                      </div>
                    </div>
                  </div>
                )}

                {/* `keepMounted`, on the editing panels, because the editors here commit on blur:
                  an unmounted panel never blurs, so a tab click mid-edit would drop what was
                  typed. The loop's steps, checks, hidden files and limits are saved with the rest of the
                  task. */}
                {isLoop && (
                  <TabsContent
                    value="loop"
                    keepMounted
                    // A scroll box clips at its padding edge, so a field flush with it loses its
                    // 3px focus ring. The padding is that room, the negative margin keeps the layout.
                    className="-mx-1 -mt-1 min-h-0 overflow-y-auto px-1 pt-1"
                  >
                    <LoopDetailsSection
                      ref={loopDetails}
                      task={task}
                      onDirtyChange={setLoopDirty}
                      onJoin={join}
                      onPrepare={
                        task.status === "Planning" &&
                        (task.phase == null || task.phase_status === "Failed") &&
                        canPrepare
                          ? () => {
                              setActiveTaskId(null);
                              void execute(task, { role: "Preparer", canPickAgent: true });
                            }
                          : null
                      }
                    />
                  </TabsContent>
                )}

                <TabsContent
                  value="details"
                  keepMounted
                  className={cn("flex flex-col min-h-0 gap-4", isLoop && "overflow-y-auto pr-1")}
                >
                  <div className="shrink-0">
                    <EditableField
                      value={draft.title}
                      onSave={(v) => markDirtySetDraft((d) => ({ ...d, title: v }))}
                      isEditable={isEditable ?? false}
                      placeholder="Add a title..."
                      className="text-2xl font-semibold tracking-[-0.025em]"
                    />
                  </div>

                  {/* Description + attachment */}
                  <DescriptionWithAttachments
                    value={draft.description}
                    onSave={(v) => markDirtySetDraft((d) => ({ ...d, description: v }))}
                    isEditable={isEditable ?? false}
                    isDragging={isDragging}
                    placeholder="Add a description..."
                  />

                  {/* Attachments */}
                  {projectId !== null && (
                    <div className="shrink-0">
                      <AttachmentSection
                        taskId={task.id}
                        projectId={projectId}
                        isEditable={isEditable ?? false}
                        onPickFiles={pickFiles}
                        isDragging={isDragging}
                      />
                    </div>
                  )}

                  {/* Labels */}
                  {draft.labels.length > 0 && (
                    <div className="flex flex-wrap gap-1 shrink-0">
                      {draft.labels.map((label) => (
                        <IssueTypeChip
                          key={label}
                          type={label}
                          onRemove={
                            isEditable
                              ? () =>
                                  markDirtySetDraft((d) => ({
                                    ...d,
                                    labels: d.labels.filter((l) => l !== label),
                                  }))
                              : undefined
                          }
                        />
                      ))}
                    </div>
                  )}

                  {/* Workspace */}
                  {isGitRepo && (
                    <div className="shrink-0">
                      <WorkspaceSelector
                        mode={draft.workspaceMode}
                        onModeChange={(m) => markDirtySetDraft((d) => ({ ...d, workspaceMode: m }))}
                        baseBranch={draft.baseBranch}
                        onBaseBranchChange={(b) =>
                          markDirtySetDraft((d) => ({ ...d, baseBranch: b }))
                        }
                        branchMode={draft.branchMode}
                        onBranchModeChange={(m) =>
                          markDirtySetDraft((d) => ({ ...d, branchMode: m }))
                        }
                        branchSuffix={draft.branchSuffix}
                        onBranchSuffixChange={(s) =>
                          markDirtySetDraft((d) => ({ ...d, branchSuffix: s }))
                        }
                        generatedBranchSuffix={taskBranchName(task.id, task.title).replace(
                          MAESTRO_BRANCH_PREFIX,
                          "",
                        )}
                        worktrees={worktrees ?? []}
                        repoPath={selectedProject?.path ?? ""}
                        selectedWorktreePath={
                          worktrees?.find((wt) => wt.id === draft.workspaceWorktreeId)?.path ?? null
                        }
                        onSelectedWorktreeChange={(wt: WorktreeWithStatus | null) =>
                          markDirtySetDraft((d) => ({ ...d, workspaceWorktreeId: wt?.id ?? null }))
                        }
                        claimsOwnership
                        ownerTaskId={task.id}
                        readOnly={!isEditable}
                      />
                    </div>
                  )}

                  {/* Metadata pills */}
                  <div className="shrink-0 space-y-3 pt-2 border-t border-foreground/7">
                    <TaskMetadataPills
                      priority={draft.priority}
                      onPriorityChange={
                        isEditable
                          ? (p) => markDirtySetDraft((d) => ({ ...d, priority: p }))
                          : undefined
                      }
                    />
                  </div>
                </TabsContent>

                {/* The only record a Done or archived task has: once the session closes, its
                  transcript is gone and this is what remains. */}
                <TabsContent value="outcome" keepMounted className="flex flex-col min-h-0">
                  <OutcomeThread projectId={task.project_id} taskId={task.id} />
                </TabsContent>
              </Tabs>
            </div>

            {/* Footer */}
            <div className="px-6 pt-1 pb-4 flex items-center gap-2 shrink-0 [&_[data-slot=button]]:h-9 [&_[data-slot=button]]:rounded-xl [&_[data-slot=button]]:px-4 [&_[data-slot=button]]:text-xs">
              {/* Left: delete */}
              {task.status !== "Done" && (
                <>
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={isPendingDeleteOrArchive}
                    onClick={() => setDeleteOpen(true)}
                  >
                    <Trash2 className="size-4" />
                    Delete task
                  </Button>
                  <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Delete this task?</AlertDialogTitle>
                        <AlertDialogDescription>This cannot be undone.</AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel onClick={() => setDeleteOpen(false)}>
                          Keep Task
                        </AlertDialogCancel>
                        <AlertDialogAction
                          variant="destructive"
                          onClick={() => {
                            setDeleteOpen(false);
                            deleteTask.mutate(
                              { projectId: task.project_id, taskId: task.id },
                              {
                                onSuccess: () => setActiveTaskId(null),
                              },
                            );
                          }}
                        >
                          Delete Task
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </>
              )}

              {/* The way off the board that keeps the record. Delete destroys the task and is
                  hidden once it is Done; without this a task that should never have been started
                  had no exit at all from Review or Done. */}
              {task.status !== "Cancelled" && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={cancelTask.isPending}
                    onClick={() => setCancelOpen(true)}
                  >
                    <Ban className="size-4" />
                    Cancel task
                  </Button>
                  <AlertDialog open={cancelOpen} onOpenChange={setCancelOpen}>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Cancel this task?</AlertDialogTitle>
                        <AlertDialogDescription>
                          It leaves the board and moves to the archive. Nothing on disk is touched:
                          any worktree and branch stay where they are.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel onClick={() => setCancelOpen(false)}>
                          Keep task
                        </AlertDialogCancel>
                        <AlertDialogAction
                          variant="destructive"
                          onClick={() => {
                            setCancelOpen(false);
                            cancelTask.mutate(
                              { projectId: task.project_id, taskId: task.id },
                              {
                                onSuccess: () => setActiveTaskId(null),
                              },
                            );
                          }}
                        >
                          Cancel task
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </>
              )}

              <StartOverDialog
                task={task}
                branch={
                  worktrees?.find((w) => w.task_id === task.id)?.branch_name ??
                  task.workspace_branch ??
                  null
                }
                open={startOverOpen}
                onOpenChange={setStartOverOpen}
              />

              <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Discard changes?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Your unsaved changes will be lost.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel onClick={() => setDiscardOpen(false)}>
                      Keep editing
                    </AlertDialogCancel>
                    <AlertDialogAction
                      variant="destructive"
                      onClick={() => {
                        setDiscardOpen(false);
                        setActiveTaskId(null);
                      }}
                    >
                      Discard
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>

              <div className="flex-1" />

              {/* Starting now would run what is stored, not the edits on screen. Save takes its place. */}
              <AnimatePresence mode="popLayout" initial={false}>
                {task.status === "Queue" && !loopDirty && (
                  <motion.div key="execute" {...FOOTER_SWAP}>
                    <Button
                      size="sm"
                      disabled={executingTaskId === task.id || task.phase === "Spawning"}
                      onClick={() =>
                        void execute(task, { respectCapacity: true, canPickAgent: true })
                      }
                    >
                      <Play className="size-3 fill-current" />
                      {executingTaskId === task.id || task.phase === "Spawning"
                        ? "Starting…"
                        : "Execute"}
                    </Button>
                  </motion.div>
                )}
              </AnimatePresence>
              {isLoop ? (
                <LoopActions
                  task={task}
                  beforeResume={async () => {
                    await loopDetails.current?.save();
                  }}
                />
              ) : (
                <>
                  {controls.live && session && (
                    <Button size="sm" variant="outline" onClick={join}>
                      <BotMessageSquare className="size-3" />
                      Join
                    </Button>
                  )}
                  {controls.live && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={stopTask.isPending}
                      onClick={() =>
                        stopTask.mutate({ projectId: task.project_id, taskId: task.id })
                      }
                    >
                      <Square className="size-3 fill-current" />
                      Stop
                    </Button>
                  )}
                </>
              )}

              {controls.startOver && (
                <Button size="sm" variant="outline" onClick={() => setStartOverOpen(true)}>
                  <RotateCcw className="size-3" />
                  Start over
                </Button>
              )}

              {/* A loop at sign-off waits on this review: it is the move to make. */}
              {isLoop && task.phase === "Approval" && (
                <Button size="sm" onClick={() => openReview(task.id)}>
                  <ScanEye className="size-3" />
                  Review
                </Button>
              )}

              <AnimatePresence mode="popLayout" initial={false}>
                {(isEditable || loopDirty) && (
                  <motion.div key="save" {...FOOTER_SWAP}>
                    <Button
                      size="sm"
                      onClick={() => void handleSave()}
                      disabled={updateTask.isPending || draft.title.trim().length < 3}
                    >
                      {updateTask.isPending ? "Saving..." : "Save"}
                    </Button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};
