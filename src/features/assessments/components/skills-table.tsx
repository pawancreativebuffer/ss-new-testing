"use client";

/**
 * Skills/Types list — mirrors the legacy SkillController DataTable (CLAUDE.md §4):
 * columns Sr No. · Type Name · Associated Goals · Action (Edit / Delete). Add/edit happen
 * in a dialog; delete soft-deletes the type.
 */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ServerDataTable,
  useOnce,
  usePaginatedList,
  type DataColumn,
} from "@/shared/ui";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import {
  createSkillAction,
  deleteSkillAction,
  listSkillsAction,
  updateSkillAction,
} from "../actions";
import type { SkillListItem } from "../types";

export function SkillsTable() {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<SkillListItem | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [toDelete, setToDelete] = useState<SkillListItem | null>(null);
  /* Changing the types is Write on Goal setup for a written role. */
  const canWrite = useCan("goal_setup", "write") ?? true;
  /* Deleting is Admin on Goal setup for a written role. */
  const canDelete = useCan("goal_setup", "admin") ?? true;

  const list = usePaginatedList<SkillListItem, Record<string, never>>({
    // No `urlKey` → list state kept in memory only, not mirrored to the URL.
    // Sorting/search still runs server-side via the API.
    queryKey: ["skills"],
    pageSize: 20,
    /* The order the app opens this list in. */
    initialSort: { sortBy: "id", sortDir: "desc" },
    initialFilters: {},
    fetcher: ({ page, pageSize, search, sortBy, sortDir }) =>
      listSkillsAction({ page, pageSize, search, sortBy, sortDir }),
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["skills"] });

  const openCreate = () => {
    setName("");
    setCreating(true);
  };
  const openEdit = (s: SkillListItem) => {
    setName(s.skill_name ?? "");
    setEditing(s);
  };
  const closeForm = () => {
    setCreating(false);
    setEditing(null);
    setName("");
  };

  const [submit, isSaving] = useOnce(async () => {
    const res = editing
      ? await updateSkillAction(editing.id, { skill_name: name })
      : await createSkillAction({ skill_name: name });
    if (res.ok) {
      toast.success(editing ? "Type updated." : "Type created.");
      closeForm();
      await invalidate();
    } else {
      toast.error(res.fieldErrors?.skill_name ?? res.error);
    }
  });

  const [confirmDelete, isDeleting] = useOnce(async () => {
    if (!toDelete) return;
    const res = await deleteSkillAction(toDelete.id);
    if (!res.ok) {
      /* The type is still on the list, so the question still stands. */
      toast.error(res.error);
      return;
    }
    toast.success("Type deleted.");
    setToDelete(null);
    await invalidate();
  });

  const columns: DataColumn<SkillListItem>[] = [
    {
      id: "name",
      header: "Type Name",
      sortable: true,
      sortKey: "skill_name",
      cell: (r) => <span className="font-medium">{r.skill_name ?? "-"}</span>,
    },
    {
      id: "tasks",
      header: "Associated Goals",
      cell: (r) => r.associated_task,
    },
    {
      id: "action",
      header: "Action",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (r) => (
        <div className="flex items-center justify-end gap-1">
          {canWrite ? (
            <>
              <Button
                variant="soft-success"
                size="icon"
                className="size-8 rounded-chip"
                title="Edit"
                onClick={() => openEdit(r)}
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
        emptyMessage="No types found."
        searchValue={list.searchInput}
        onSearchChange={list.setSearchInput}
        searchPlaceholder="Search types…"
        page={list.page}
        totalPages={list.totalPages}
        total={list.total}
        indexOffset={(list.page - 1) * list.pageSize}
        onPageChange={list.goToPage}
        pageSize={list.pageSize}
        onPageSizeChange={list.setPageSize}
        headerActions={
          canWrite ? (
            <Button onClick={openCreate}>
              <Plus className="size-4" /> Add Type
            </Button>
          ) : undefined
        }
      />

      <Dialog
        open={creating || editing !== null}
        onOpenChange={(open) => !open && closeForm()}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Type" : "Add Type"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="skill_name">
              Type Name <span className="text-destructive">*</span>
            </Label>
            <Input
              id="skill_name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </div>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button onClick={submit} disabled={isSaving}>
              {editing ? "Save" : "Add"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
      >
        <ConfirmDialogContent>
          <ConfirmDialogHeader>
            <ConfirmDialogTitle>Delete type?</ConfirmDialogTitle>
            <ConfirmDialogDescription>
              <strong>{toDelete?.skill_name ?? "This type"}</strong> stops being
              offered when a goal is written. Goals already under it keep what
              they have.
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
    </>
  );
}
