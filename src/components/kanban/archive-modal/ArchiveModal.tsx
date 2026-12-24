import { InlineCode } from "@/components/common/InlineCode";
import { useState, useMemo } from "react";
import { SegmentThumb } from "@/components/common/SegmentThumb";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/ui/dialog";
import { Input } from "@/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/ui/tabs";
import { SEGMENT_LIST, SEGMENT_TRIGGER } from "@/lib/segmented";
import { Button } from "@/ui/button";
import { useTasksQuery } from "@/services/task.service";
import { useNavigationActions } from "@/store/navigationStore";
import type { Task, TaskStatus } from "@/types/bindings";
import { PRIORITY_BADGE_CLASSES } from "@/utils/constants/priority";

type ArchiveFilter = "all" | "Done" | "Cancelled";

const STATUS_BADGE_CLASSES: Partial<Record<TaskStatus, string>> = {
  Done: "bg-green-100 text-green-700 border border-green-300 dark:bg-green-950 dark:text-green-300 dark:border-green-800",
  Cancelled: "bg-destructive/15 text-destructive border border-destructive/30",
};

function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "N/A";
  try {
    return new Date(dateStr).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return "N/A";
  }
}

interface ArchiveModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectId: number;
}

export function ArchiveModal({ isOpen, onClose, projectId }: ArchiveModalProps) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<ArchiveFilter>("all");

  const { data: tasks, isLoading } = useTasksQuery(projectId);
  const { setActiveTaskId } = useNavigationActions();

  // Closing the modal clears its filters so the next open starts fresh. Adjusted during
  // render rather than from an effect — nothing external is being synchronised.
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  if (prevIsOpen !== isOpen) {
    setPrevIsOpen(isOpen);
    if (!isOpen) {
      setSearch("");
      setFilter("all");
    }
  }

  const archiveTasks = useMemo<Task[]>(() => {
    return (
      (tasks ?? [])
        // Include archived tasks and Cancelled tasks (cancel_task always sets archived_at, but guard by status too)
        .filter((t) => t.archived_at != null || t.status === "Cancelled")
        .filter((t) => filter === "all" || t.status === filter)
        .filter((t) => !search || t.title.toLowerCase().includes(search.toLowerCase()))
        .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
    );
  }, [tasks, filter, search]);

  function handleTaskClick(task: Task) {
    setActiveTaskId(task.id);
    onClose();
  }

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-2xl flex flex-col max-h-[80vh]">
        {/* Home's sheet header: the eyebrow over a 2xl title. */}
        <div>
          <DialogDescription className="text-[11px] tracking-[0.14em] uppercase text-muted-foreground">
            Archived and cancelled
          </DialogDescription>
          <DialogTitle className="mt-0.5 text-2xl font-semibold tracking-[-0.025em] normal-case text-foreground">
            Archive
          </DialogTitle>
        </div>

        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search archived tasks..."
          className="home-field h-9 rounded-xl"
        />

        <Tabs value={filter} onValueChange={(v) => setFilter(v as ArchiveFilter)}>
          <TabsList className={SEGMENT_LIST}>
            <SegmentThumb />
            <TabsTrigger value="all" className={SEGMENT_TRIGGER}>
              All
            </TabsTrigger>
            <TabsTrigger value="Done" className={SEGMENT_TRIGGER}>
              Done
            </TabsTrigger>
            <TabsTrigger value="Cancelled" className={SEGMENT_TRIGGER}>
              Cancelled
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="flex-1 overflow-y-auto min-h-0">
          {isLoading ? (
            <p className="text-sm text-muted-foreground p-4">Loading...</p>
          ) : archiveTasks.length === 0 ? (
            <div className="flex items-center justify-center h-full">
              <p className="text-sm text-muted-foreground">No archived tasks</p>
            </div>
          ) : (
            <div className="flex flex-col gap-2 p-1">
              {archiveTasks.map((task) => (
                <Button
                  key={task.id}
                  variant="ghost"
                  className="home-pane flex items-center gap-3 rounded-xl px-4 py-3 h-auto text-left w-full justify-start"
                  onClick={() => handleTaskClick(task)}
                >
                  <div className="flex-1 min-w-0">
                    <span className="text-sm font-medium text-foreground truncate block">
                      <InlineCode text={task.title} />
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs text-muted-foreground">
                      {formatDate(task.updated_at)}
                    </span>

                    <span
                      className={`text-xs font-medium px-2 py-0.5 rounded-full ${PRIORITY_BADGE_CLASSES[task.priority]}`}
                    >
                      {task.priority}
                    </span>

                    <span
                      className={`text-xs font-medium px-2 py-0.5 rounded-full ${STATUS_BADGE_CLASSES[task.status] ?? ""}`}
                    >
                      {task.status}
                    </span>
                  </div>
                </Button>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
