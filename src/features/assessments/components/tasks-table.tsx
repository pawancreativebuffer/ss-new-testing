"use client";

/**
 * Goals (Tasks) list — mirrors the legacy TaskController DataTable (CLAUDE.md §4):
 * columns Sr No. · Type · Goal · Total Students · Action (View / Edit / Delete). Filters:
 * Type (skill) and Status (All / Pending = goals with no students).
 */
import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { ROUTES } from "@/config/routes";
import { useCan } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
/*
 * A question with two buttons is not a panel of work — deletes stay centred,
 * where the eye already is when the button is pressed.
 */
import {
  Dialog as ConfirmDialog,
  DialogClose as ConfirmDialogClose,
  DialogContent as ConfirmDialogContent,
  DialogDescription as ConfirmDialogDescription,
  DialogFooter as ConfirmDialogFooter,
  DialogHeader as ConfirmDialogHeader,
  DialogTitle as ConfirmDialogTitle,
} from "@/components/ui/dialog";
import {
  FilterField,
  FilterMenu,
  FormSelect,
  ServerDataTable,
  useOnce,
  usePaginatedList,
  type DataColumn,
} from "@/shared/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import {
  deleteTaskAction,
  getTaskAction,
  kidOptionsAction,
  listTasksAction,
  skillOptionsAction,
} from "../actions";
import type { Option, TaskListItem } from "../types";

// Lazy-loaded detail/edit surfaces: opened in a dialog from the row actions instead of a page.
const GoalDetailView = dynamic(() =>
  import("./goal-detail-view").then((m) => m.GoalDetailView),
);
const TaskForm = dynamic(() => import("./task-form").then((m) => m.TaskForm));

/** View dialog body — fetches the full goal detail once mounted (i.e. when opened). */
function GoalViewBody({ taskId }: { taskId: number }) {
  const { data: task, isLoading } = useQuery({
    queryKey: ["task-detail", taskId],
    queryFn: () => getTaskAction(taskId),
  });
  if (isLoading) {
    return (
      <div className="py-8 text-center text-sm text-muted-foreground">
        Loading…
      </div>
    );
  }
  if (!task) {
    return (
      <div className="py-8 text-center text-sm text-muted-foreground">
        Goal not found.
      </div>
    );
  }
  return <GoalDetailView task={task} />;
}

/** Create dialog body — fetches the student options, then renders the embedded form. */
function GoalCreateBody({
  skillOptions,
  onCancel,
  onSuccess,
}: {
  skillOptions: Option[];
  onCancel: () => void;
  onSuccess: () => void;
}) {
  const { data: kidOptions = [] } = useQuery({
    queryKey: ["kid-options"],
    queryFn: () => kidOptionsAction(),
  });
  return (
    <TaskForm
      mode="create"
      skillOptions={skillOptions}
      kidOptions={kidOptions}
      embedded
      onCancel={onCancel}
      onSuccess={onSuccess}
    />
  );
}

/** Edit dialog body — fetches the goal + student options, then renders the embedded form. */
function GoalEditBody({
  taskId,
  skillOptions,
  onCancel,
  onSuccess,
}: {
  taskId: number;
  skillOptions: Option[];
  onCancel: () => void;
  onSuccess: () => void;
}) {
  const { data: task, isLoading } = useQuery({
    queryKey: ["task-detail", taskId],
    queryFn: () => getTaskAction(taskId),
  });
  const { data: kidOptions = [] } = useQuery({
    queryKey: ["kid-options"],
    queryFn: () => kidOptionsAction(),
  });
  if (isLoading || !task) {
    return (
      <div className="py-8 text-center text-sm text-muted-foreground">
        {isLoading
          ? "Loading…"
          : "We could not find that goal. It may have been removed."}
      </div>
    );
  }
  return (
    <TaskForm
      mode="edit"
      taskId={taskId}
      initial={task}
      skillOptions={skillOptions}
      kidOptions={kidOptions}
      embedded
      onCancel={onCancel}
      onSuccess={onSuccess}
    />
  );
}

type Filters = { skill_id?: number; status: "all" | "pending" };

export function TasksTable() {
  // Teachers manage their own goals in the legacy app, so editing is allowed for all
  // portal roles here (list scoping already limits a teacher to their own + admin goals).
  const queryClient = useQueryClient();
  const [toDelete, setToDelete] = useState<TaskListItem | null>(null);
  /* Changing the goal library is Write on Goal setup for a written role. */
  const canWrite = useCan("goal_setup", "write") ?? true;
  /* Deleting is Admin on Goal setup for a written role. */
  const canDelete = useCan("goal_setup", "admin") ?? true;
  const [viewing, setViewing] = useState<TaskListItem | null>(null);
  const [editing, setEditing] = useState<TaskListItem | null>(null);
  const [creating, setCreating] = useState(false);

  const { data: skillOptions = [] } = useQuery({
    queryKey: ["skill-options"],
    queryFn: () => skillOptionsAction(),
  });

  const list = usePaginatedList<TaskListItem, Filters>({
    // No `urlKey` → list state kept in memory only (not mirrored to the URL).
    queryKey: ["tasks"],
    pageSize: 20,
    /* The order the app opens this list in. */
    initialSort: { sortBy: "id", sortDir: "desc" },
    initialFilters: { status: "all" },
    fetcher: ({ page, pageSize, search, sortBy, sortDir, skill_id, status }) =>
      listTasksAction({
        page,
        pageSize,
        search,
        sortBy,
        sortDir,
        skill_id,
        status,
      }),
  });

  const [confirmDelete, isDeleting] = useOnce(async () => {
    if (!toDelete) return;
    const res = await deleteTaskAction(toDelete.id);
    if (!res.ok) {
      /* The goal is still on the list, so the question still stands. */
      toast.error(res.error);
      return;
    }
    toast.success("Goal deleted.");
    setToDelete(null);
    await queryClient.invalidateQueries({ queryKey: ["tasks"] });
  });

  const columns: DataColumn<TaskListItem>[] = [
    { id: "type", header: "Type", cell: (r) => r.skill_name ?? "-" },
    {
      id: "goal",
      header: "Goal",
      sortable: true,
      sortKey: "task_name",
      cell: (r) => (
        <Link
          href={ROUTES.schoolAdmin.goalDetail(r.id)}
          className="font-medium hover:underline"
        >
          {r.task_name ?? "-"}
        </Link>
      ),
    },
    {
      id: "students",
      header: "Total Students",
      cell: (r) => (r.total_students > 0 ? r.total_students : "-"),
    },
    {
      id: "action",
      header: "Action",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (r) => (
        <div className="flex items-center justify-end gap-1">
          <Button
            variant="soft-info"
            size="icon"
            className="size-8 rounded-chip"
            title="View"
            onClick={() => setViewing(r)}
          >
            <Eye className="size-4" />
          </Button>
          {canWrite ? (
            <>
              <Button
                variant="soft-success"
                size="icon"
                className="size-8 rounded-chip"
                title="Edit"
                onClick={() => setEditing(r)}
              >
                <Pencil className="size-4" />
              </Button>
              {canDelete ? (
                <Button
                  variant="soft-danger"
                  size="icon"
                  className="size-8 rounded-chip"
                  title="Delete"
                  onClick={() => setToDelete(r)}
                >
                  <Trash2 className="size-4" />
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      ),
    },
  ];

  const filterControls = (
    <FilterMenu
      values={list.filters}
      defaults={{ status: "all" as Filters["status"], skill_id: undefined }}
      onApply={list.applyFilters}
    >
      {(draft, set) => (
        <>
          <FilterField label="Type">
            <FormSelect
              value={draft.skill_id ? String(draft.skill_id) : "all"}
              onChange={(v) =>
                set("skill_id", v === "all" ? undefined : Number(v))
              }
              options={[
                { value: "all", label: "All Types" },
                ...skillOptions.map((o) => ({
                  value: String(o.value),
                  label: o.label,
                })),
              ]}
              className="w-full"
            />
          </FilterField>
          <FilterField label="Status">
            <FormSelect
              value={draft.status}
              onChange={(v) => set("status", v as Filters["status"])}
              options={[
                { value: "all", label: "All" },
                { value: "pending", label: "Pending (no students)" },
              ]}
              className="w-full"
            />
          </FilterField>
        </>
      )}
    </FilterMenu>
  );

  return (
    <>
      <ServerDataTable
        columns={columns}
        rows={list.rows}
        rowKey={(r) => r.id}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        sort={list.sort}
        onToggleSort={list.toggleSort}
        emptyMessage="No goals found."
        searchValue={list.searchInput}
        onSearchChange={list.setSearchInput}
        searchPlaceholder="Search goals…"
        filters={filterControls}
        page={list.page}
        totalPages={list.totalPages}
        total={list.total}
        indexOffset={(list.page - 1) * list.pageSize}
        onPageChange={list.goToPage}
        pageSize={list.pageSize}
        onPageSizeChange={list.setPageSize}
        headerActions={
          canWrite ? (
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" /> Add Goal
            </Button>
          ) : undefined
        }
      />

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Goal</DialogTitle>
            <DialogDescription>Create an assessment goal.</DialogDescription>
          </DialogHeader>
          {creating ? (
            <GoalCreateBody
              skillOptions={skillOptions}
              onCancel={() => setCreating(false)}
              onSuccess={async () => {
                setCreating(false);
                await queryClient.invalidateQueries({ queryKey: ["tasks"] });
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
      >
        <ConfirmDialogContent>
          <ConfirmDialogHeader>
            <ConfirmDialogTitle>Delete goal?</ConfirmDialogTitle>
            <ConfirmDialogDescription>
              <strong>{toDelete?.task_name ?? "This goal"}</strong> comes off
              the list along with the students working on it. Nothing already
              recorded against it is erased.
            </ConfirmDialogDescription>
          </ConfirmDialogHeader>
          <ConfirmDialogFooter>
            <ConfirmDialogClose render={<Button variant="outline" />}>
              Cancel
            </ConfirmDialogClose>
            <Button
              variant="destructive"
              onClick={confirmDelete}
              disabled={isDeleting}
            >
              Delete
            </Button>
          </ConfirmDialogFooter>
        </ConfirmDialogContent>
      </ConfirmDialog>

      <Dialog
        open={viewing !== null}
        onOpenChange={(open) => !open && setViewing(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{viewing?.task_name ?? "Goal Detail"}</DialogTitle>
            <DialogDescription>
              Students and assessment results.
            </DialogDescription>
          </DialogHeader>
          {viewing ? <GoalViewBody taskId={viewing.id} /> : null}
        </DialogContent>
      </Dialog>

      <Dialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Goal</DialogTitle>
            <DialogDescription>
              Update goal details and students.
            </DialogDescription>
          </DialogHeader>
          {editing ? (
            <GoalEditBody
              taskId={editing.id}
              skillOptions={skillOptions}
              onCancel={() => setEditing(null)}
              onSuccess={async () => {
                setEditing(null);
                await queryClient.invalidateQueries({ queryKey: ["tasks"] });
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
