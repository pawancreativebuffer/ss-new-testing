"use client";

/**
 * Shifts list — mirrors the legacy `ShiftController` DataTable (CLAUDE.md §4) on the shared
 * ServerDataTable, with Active / Inactive tabs.
 *
 * Columns: Sr No. · Shift Name · Start Time · End Time · Shift Hours · Status · Action.
 * Active rows: View · Edit · Delete · Deactivate. Inactive rows: Activate. Manage actions
 * are hidden from plain Teachers; the Inactive tab is the office's.
 */
import { useState, useTransition } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { OFFICE_ROLES, ROLE, type Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { formatTimeLabel } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useAuth, useCan } from "@/providers/auth-provider";
import { Badge } from "@/components/ui/badge";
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
  activateShiftAction,
  deactivateShiftAction,
  deleteShiftAction,
  getShiftAction,
  listShiftsAction,
} from "../actions";
import type { ShiftListItem } from "../types";

// Lazy-loaded detail/edit surfaces: opened in a dialog from the row actions instead of a page.
const ShiftDetailView = dynamic(() =>
  import("./shift-detail-view").then((m) => m.ShiftDetailView),
);
const ShiftForm = dynamic(() =>
  import("./shift-form").then((m) => m.ShiftForm),
);

/** View dialog body — fetches the full shift once mounted (i.e. when opened). */
function ShiftViewBody({ shiftId }: { shiftId: number }) {
  const { data: shift, isLoading } = useQuery({
    queryKey: ["shift-detail", shiftId],
    queryFn: () => getShiftAction(shiftId),
  });
  if (isLoading) {
    return (
      <div className="py-8 text-center text-sm text-muted-foreground">
        Loading…
      </div>
    );
  }
  if (!shift) {
    return (
      <div className="py-8 text-center text-sm text-muted-foreground">
        Shift not found.
      </div>
    );
  }
  return <ShiftDetailView shift={shift} />;
}

/** Edit dialog body — fetches the shift, then renders the embedded form. */
function ShiftEditBody({
  shiftId,
  onCancel,
  onSuccess,
}: {
  shiftId: number;
  onCancel: () => void;
  onSuccess: () => void;
}) {
  const { data: shift, isLoading } = useQuery({
    queryKey: ["shift-detail", shiftId],
    queryFn: () => getShiftAction(shiftId),
  });
  if (isLoading || !shift) {
    return (
      <div className="py-8 text-center text-sm text-muted-foreground">
        {isLoading
          ? "Loading…"
          : "We could not find that shift. It may have been removed."}
      </div>
    );
  }
  return (
    <ShiftForm
      mode="edit"
      shiftId={shiftId}
      initial={shift}
      embedded
      onCancel={onCancel}
      onSuccess={onSuccess}
    />
  );
}

export function ShiftsTable() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  /* The inactive shifts: the office, or Read on Shifts. Changing shifts:
     staff other than a teacher, or Write on Shifts for a written role. */
  const isSchoolAdmin =
    useCan("shifts", "read") ?? OFFICE_ROLES.includes(user?.role as Role);
  const canManage = useCan("shifts", "write") ?? user?.role !== ROLE.TEACHER;
  /* Deleting, deactivating and activating is Admin on Shifts for a written
     role. */
  const canRemove = useCan("shifts", "admin") ?? user?.role !== ROLE.TEACHER;

  const [toDeactivate, setToDeactivate] = useState<ShiftListItem | null>(null);
  const [toDelete, setToDelete] = useState<ShiftListItem | null>(null);
  const [toView, setToView] = useState<ShiftListItem | null>(null);
  const [toEdit, setToEdit] = useState<ShiftListItem | null>(null);
  const [isDeactivating, startDeactivate] = useTransition();
  const [isDeleting, startDelete] = useTransition();
  const [isActivating, startActivate] = useTransition();

  const list = usePaginatedList<ShiftListItem, { view: "active" | "inactive" }>(
    {
      // No `urlKey` → list state kept in memory only (not mirrored to the URL).
      queryKey: ["shifts"],
      pageSize: 20,
      /* The order the app opens this list in. */
      initialSort: { sortBy: "name", sortDir: "asc" },
      initialFilters: { view: "active" },
      fetcher: ({ page, pageSize, search, sortBy, sortDir, view }) =>
        listShiftsAction({ page, pageSize, search, sortBy, sortDir, view }),
    },
  );

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["shifts"] });
  const isActiveView = list.filters.view === "active";

  const onConfirmDeactivate = () => {
    if (!toDeactivate) return;
    startDeactivate(async () => {
      const result = await deactivateShiftAction(toDeactivate.id);
      if (!result.ok) {
        /* The shift is still offered, so the question still stands. */
        toast.error(result.error);
        return;
      }
      toast.success(`${toDeactivate.name ?? "Shift"} deactivated.`);
      setToDeactivate(null);
      await invalidate();
    });
  };

  const onConfirmDelete = () => {
    if (!toDelete) return;
    startDelete(async () => {
      const result = await deleteShiftAction(toDelete.id);
      if (!result.ok) {
        /* The shift is still on the list, so the question still stands — a
           shift somebody is on is refused, and that answer belongs beside it. */
        toast.error(result.error);
        return;
      }
      toast.success(`${toDelete.name ?? "Shift"} deleted.`);
      setToDelete(null);
      await invalidate();
    });
  };

  const onActivate = (shift: ShiftListItem) =>
    startActivate(async () => {
      const result = await activateShiftAction(shift.id);
      if (result.ok) {
        toast.success(`${shift.name ?? "Shift"} activated.`);
        await invalidate();
      } else {
        toast.error(result.error);
      }
    });

  const [confirmDeactivate] = useOnce(onConfirmDeactivate);
  const [confirmDelete] = useOnce(onConfirmDelete);
  const [activate] = useOnce(onActivate);

  const columns: DataColumn<ShiftListItem>[] = [
    {
      id: "name",
      header: "Shift Name",
      sortable: true,
      cell: (s) => (
        <Link
          href={ROUTES.schoolAdmin.shiftDetail(s.id)}
          className="font-medium hover:underline"
        >
          {s.name ?? "-"}
        </Link>
      ),
    },
    {
      id: "start",
      header: "Start Time",
      sortable: true,
      sortKey: "start_time",
      cell: (s) => formatTimeLabel(s.start_time) ?? "-",
    },
    {
      id: "end",
      header: "End Time",
      sortable: true,
      sortKey: "end_time",
      cell: (s) => formatTimeLabel(s.end_time) ?? "-",
    },
    {
      id: "hours",
      header: "Shift Hours",
      sortable: true,
      sortKey: "shift_hours",
      cell: (s) => s.shift_hours ?? "-",
    },
    {
      id: "status",
      header: "Status",
      sortable: true,
      sortKey: "is_active",
      cell: (s) =>
        s.is_active ? (
          <Badge variant="success">Active</Badge>
        ) : (
          <Badge variant="neutral">Deactive</Badge>
        ),
    },
    {
      id: "action",
      header: "Action",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (s) => (
        <div className="flex items-center justify-end gap-1">
          {isActiveView ? (
            <>
              <Button
                variant="soft-info"
                size="icon"
                className="size-8 rounded-chip"
                title="View"
                onClick={() => setToView(s)}
              >
                <Eye className="size-4" />
              </Button>
              {canManage ? (
                <>
                  <Button
                    variant="soft-success"
                    size="icon"
                    className="size-8 rounded-chip"
                    title="Edit"
                    onClick={() => setToEdit(s)}
                  >
                    <Pencil className="size-4" />
                  </Button>
                  {canRemove ? (
                    <>
                      <Button
                        variant="soft-danger"
                        size="icon"
                        className="size-8 rounded-chip"
                        title="Delete"
                        onClick={() => setToDelete(s)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={() => setToDeactivate(s)}
                      >
                        Deactivate
                      </Button>
                    </>
                  ) : null}
                </>
              ) : null}
            </>
          ) : canRemove ? (
            <Button
              size="sm"
              className="bg-success text-white hover:bg-success/90"
              disabled={isActivating}
              onClick={() => activate(s)}
            >
              Activate
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const tabs = (
    <div className="flex flex-wrap items-center gap-1.5">
      {(
        [
          ["active", "Active Shifts"],
          ["inactive", "Inactive Shifts"],
        ] as const
      )
        .filter(([view]) => view === "active" || isSchoolAdmin)
        .map(([view, label]) => (
          <button
            key={view}
            type="button"
            onClick={() => list.setFilter("view", view)}
            aria-current={list.filters.view === view ? "page" : undefined}
            className={cn(
              "rounded-control border px-3.5 py-1.5 text-sm font-semibold transition-colors",
              list.filters.view === view
                ? "border-warning-soft bg-warning-soft text-warning-foreground"
                : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
    </div>
  );

  return (
    <div className="space-y-4">
      <ServerDataTable
        leading={tabs}
        columns={columns}
        rows={list.rows}
        rowKey={(s) => s.id}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        emptyMessage="No shifts found."
        sort={list.sort}
        onToggleSort={list.toggleSort}
        searchValue={list.searchInput}
        onSearchChange={list.setSearchInput}
        searchPlaceholder="Search shifts…"
        page={list.page}
        totalPages={list.totalPages}
        total={list.total}
        indexOffset={(list.page - 1) * list.pageSize}
        onPageChange={list.goToPage}
        pageSize={list.pageSize}
        onPageSizeChange={list.setPageSize}
        headerActions={
          canRemove ? (
            <Button render={<Link href={ROUTES.schoolAdmin.shiftNew} />}>
              <Plus className="size-4" /> Add Shift
            </Button>
          ) : null
        }
      />

      <Dialog
        open={toView !== null}
        onOpenChange={(open) => !open && setToView(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{toView?.name ?? "Shift"}</DialogTitle>
            <DialogDescription>
              Shift details and assigned staff.
            </DialogDescription>
          </DialogHeader>
          {toView ? <ShiftViewBody shiftId={toView.id} /> : null}
        </DialogContent>
      </Dialog>

      <Dialog
        open={toEdit !== null}
        onOpenChange={(open) => !open && setToEdit(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Shift</DialogTitle>
            <DialogDescription>Update the shift name.</DialogDescription>
          </DialogHeader>
          {toEdit ? (
            <ShiftEditBody
              shiftId={toEdit.id}
              onCancel={() => setToEdit(null)}
              onSuccess={async () => {
                setToEdit(null);
                await invalidate();
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={toDeactivate !== null}
        onOpenChange={(open) => !open && setToDeactivate(null)}
      >
        <ConfirmDialogContent>
          <ConfirmDialogHeader>
            <ConfirmDialogTitle>Deactivate shift?</ConfirmDialogTitle>
            <ConfirmDialogDescription>
              <strong>{toDeactivate?.name ?? "This shift"}</strong> stops being
              offered when staff hours are set. You can switch it back on from
              Inactive Shifts.
            </ConfirmDialogDescription>
          </ConfirmDialogHeader>
          <ConfirmDialogFooter>
            <ConfirmDialogClose render={<Button variant="outline" />}>
              Cancel
            </ConfirmDialogClose>
            <Button
              variant="destructive"
              onClick={confirmDeactivate}
              disabled={isDeactivating}
            >
              {isDeactivating ? "Deactivating…" : "Deactivate"}
            </Button>
          </ConfirmDialogFooter>
        </ConfirmDialogContent>
      </ConfirmDialog>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
      >
        <ConfirmDialogContent>
          <ConfirmDialogHeader>
            <ConfirmDialogTitle>Delete shift?</ConfirmDialogTitle>
            <ConfirmDialogDescription>
              <strong>{toDelete?.name ?? "This shift"}</strong> comes off the
              list. A shift somebody is on, or one with attendance recorded
              against it, cannot be removed — deactivate it instead.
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
              {isDeleting ? "Deleting…" : "Delete"}
            </Button>
          </ConfirmDialogFooter>
        </ConfirmDialogContent>
      </ConfirmDialog>
    </div>
  );
}
