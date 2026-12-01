"use client";

/**
 * Teacher attendance — mirrors the legacy `teacherAttendanceList` DataTable (CLAUDE.md §4):
 * Sr No. · Teacher · Date · Check In · Check Out · Action (Delete). Optional date filter.
 */
import { useState, useTransition } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

import type { ExportDataset } from "@/lib/export";
import { formatDate } from "@/lib/format";
import { formatTimeLabel } from "@/lib/time";
import { useCan } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { schoolMonthStart, schoolToday } from "@/shared/school-day";
import {
  FilterField,
  FilterMenu,
  ServerDataTable,
  useOnce,
  usePaginatedList,
  type DataColumn,
} from "@/shared/ui";

import {
  deleteAttendanceAction,
  exportTeacherAttendanceAction,
  listTeacherAttendanceAction,
} from "../actions";
import type { TeacherAttendanceItem } from "../types";

export function TeacherAttendanceTable() {
  const queryClient = useQueryClient();
  /* Removing a punch is Admin on Staff attendance for a written role. */
  const canDelete = useCan("staff_attendance", "admin") ?? true;
  const [toDelete, setToDelete] = useState<TeacherAttendanceItem | null>(null);
  const [isDeleting, startDelete] = useTransition();

  /* The month so far, as the app opens a teacher's own attendance: their record
     is a run of days, and a page opening on one they did not work looks empty. */
  const list = usePaginatedList<
    TeacherAttendanceItem,
    { from: string; to: string }
  >({
    // No `urlKey` → list state kept in memory only (not mirrored to the URL).
    queryKey: ["attendance", "teachers"],
    pageSize: 20,
    /* The order the app opens this list in. */
    initialSort: { sortBy: "id", sortDir: "desc" },
    initialFilters: { from: schoolMonthStart(), to: schoolToday() },
    fetcher: ({ page, pageSize, sortBy, sortDir, from, to }) =>
      listTeacherAttendanceAction({
        page,
        pageSize,
        sortBy,
        sortDir,
        from: from || undefined,
        to: to || undefined,
      }),
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["attendance", "teachers"] });

  const onConfirmDelete = () => {
    if (!toDelete) return;
    startDelete(async () => {
      const res = await deleteAttendanceAction(toDelete.attendance_id);
      if (!res.ok) {
        /* The day is still on the register, so the question still stands. */
        toast.error(res.error);
        return;
      }
      toast.success("Attendance removed.");
      setToDelete(null);
      await invalidate();
    });
  };

  const [confirmDelete] = useOnce(onConfirmDelete);

  const exportData = async (): Promise<ExportDataset> => {
    const items = await exportTeacherAttendanceAction({
      from: list.filters.from || undefined,
      to: list.filters.to || undefined,
    });
    return {
      filename: "teacher-attendance",
      title: "Staff Attendance",
      headers: ["Sr No.", "Staff", "Date", "Check In", "Check Out"],
      rows: items.map((t, i) => [
        i + 1,
        t.name ?? "",
        t.date ?? "",
        formatTimeLabel(t.intime) ?? "",
        formatTimeLabel(t.outtime) ?? "",
      ]),
    };
  };

  const columns: DataColumn<TeacherAttendanceItem>[] = [
    { id: "name", header: "Staff", cell: (t) => t.name ?? "-" },
    {
      id: "date",
      header: "Date",
      sortable: true,
      cell: (t) => (t.date ? formatDate(t.date) : "-"),
    },
    {
      id: "intime",
      header: "Check In",
      sortable: true,
      cell: (t) => formatTimeLabel(t.intime) ?? "-",
    },
    {
      id: "outtime",
      header: "Check Out",
      sortable: true,
      cell: (t) => formatTimeLabel(t.outtime) ?? "-",
    },
    {
      id: "action",
      header: "Action",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (t) =>
        canDelete ? (
          <Button
            variant="soft-danger"
            size="icon"
            className="size-8 rounded-chip"
            title="Delete"
            onClick={() => setToDelete(t)}
          >
            <Trash2 className="size-4" />
          </Button>
        ) : (
          <span className="text-muted-foreground">-</span>
        ),
    },
  ];

  return (
    <>
      <ServerDataTable
        columns={columns}
        rows={list.rows}
        rowKey={(t) => t.attendance_id}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        emptyMessage="No staff attendance found."
        searchValue={list.searchInput}
        onSearchChange={list.setSearchInput}
        searchPlaceholder="Staff Name"
        page={list.page}
        totalPages={list.totalPages}
        total={list.total}
        indexOffset={(list.page - 1) * list.pageSize}
        onPageChange={list.goToPage}
        pageSize={list.pageSize}
        onPageSizeChange={list.setPageSize}
        sort={list.sort}
        onToggleSort={list.toggleSort}
        exportData={exportData}
        filters={
          <FilterMenu
            values={list.filters}
            defaults={{ from: schoolMonthStart(), to: schoolToday() }}
            onApply={list.applyFilters}
          >
            {(draft, set) => (
              <div className="grid grid-cols-2 gap-2">
                <FilterField label="From" htmlFor="teacher-att-from">
                  <Input
                    id="teacher-att-from"
                    type="date"
                    value={draft.from}
                    onChange={(e) => set("from", e.target.value)}
                  />
                </FilterField>
                <FilterField label="To" htmlFor="teacher-att-to">
                  <Input
                    id="teacher-att-to"
                    type="date"
                    value={draft.to}
                    onChange={(e) => set("to", e.target.value)}
                  />
                </FilterField>
              </div>
            )}
          </FilterMenu>
        }
      />

      <Dialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove attendance?</DialogTitle>
            <DialogDescription>
              The day&apos;s attendance for{" "}
              <strong>{toDelete?.name ?? "this staff member"}</strong> comes off
              the register. The school keeps a record of it.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button
              variant="destructive"
              onClick={confirmDelete}
              disabled={isDeleting}
            >
              {isDeleting ? "Removing…" : "Remove"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
