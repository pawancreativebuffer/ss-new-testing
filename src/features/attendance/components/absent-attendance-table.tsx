"use client";

/**
 * Absent students on a date — only students **explicitly marked absent** (legacy `absentindex`
 * with `attendance_status=0`: a student attendance row with status 0 + an `absent_date`), NOT
 * everyone who isn't present. Columns: Student Name · Date · Room · Absent Time · Absent Note ·
 * Action (delete, School-Admin only). Filters: Name + Date.
 */
import { useState, useTransition, type ReactNode } from "react";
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
import { schoolToday } from "@/shared/school-day";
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
  exportAbsentAttendanceAction,
  listAbsentAttendanceAction,
} from "../actions";
import type { AbsentAttendanceItem } from "../types";

export function AbsentAttendanceTable({ tabs }: { tabs?: ReactNode }) {
  const queryClient = useQueryClient();
  /* Removing a record is Admin on Attendance for a written role. */
  const canDelete = useCan("student_attendance", "admin") ?? true;
  const [toDelete, setToDelete] = useState<AbsentAttendanceItem | null>(null);
  const [isDeleting, startDelete] = useTransition();

  const list = usePaginatedList<AbsentAttendanceItem, { date: string }>({
    // No `urlKey` → list state kept in memory only (not mirrored to the URL).
    queryKey: ["attendance", "absent"],
    pageSize: 20,
    initialFilters: { date: schoolToday() },
    fetcher: ({ page, pageSize, search, date }) =>
      listAbsentAttendanceAction({ page, pageSize, search, date }),
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["attendance", "absent"] });

  const onConfirmDelete = () => {
    if (!toDelete?.attendance_id) return;
    const attendanceId = toDelete.attendance_id;
    startDelete(async () => {
      const res = await deleteAttendanceAction(attendanceId);
      if (!res.ok) {
        /* The absence is still on the register, so the question still stands. */
        toast.error(res.error);
        return;
      }
      toast.success("Absence removed.");
      setToDelete(null);
      await invalidate();
    });
  };

  const [confirmDelete] = useOnce(onConfirmDelete);

  const exportData = async (): Promise<ExportDataset> => {
    const items = await exportAbsentAttendanceAction({
      search: list.searchInput || undefined,
      date: list.filters.date,
    });
    return {
      filename: `absent-${list.filters.date}`,
      title: `Absent Students — ${list.filters.date}`,
      headers: ["Student Name", "Date", "Room", "Absent Time", "Absent Note"],
      rows: items.map((a) => [
        a.name ?? "",
        a.absent_date ?? "",
        a.room ?? "",
        formatTimeLabel(a.absent_time) ?? "",
        a.absent_note ?? "",
      ]),
    };
  };

  const columns: DataColumn<AbsentAttendanceItem>[] = [
    { id: "name", header: "Student Name", cell: (a) => a.name ?? "N/A" },
    {
      id: "date",
      header: "Date",
      cell: (a) => (a.absent_date ? formatDate(a.absent_date) : "N/A"),
    },
    { id: "room", header: "Room", cell: (a) => a.room ?? "N/A" },
    {
      id: "time",
      header: "Absent Time",
      cell: (a) => formatTimeLabel(a.absent_time) ?? "N/A",
    },
    { id: "note", header: "Absent Note", cell: (a) => a.absent_note ?? "N/A" },
    {
      id: "action",
      header: "Action",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (a) =>
        a.attendance_id && canDelete ? (
          <Button
            variant="soft-danger"
            size="icon"
            className="size-8 rounded-chip"
            title="Delete"
            onClick={() => setToDelete(a)}
          >
            <Trash2 className="size-4" />
          </Button>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
  ];

  return (
    <>
      <ServerDataTable
        columns={columns}
        rows={list.rows}
        rowKey={(a) => a.kid_id}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        emptyMessage="No data available in table"
        exportData={exportData}
        leading={tabs}
        searchValue={list.searchInput}
        onSearchChange={list.setSearchInput}
        searchPlaceholder="Student Name"
        filters={
          <FilterMenu
            values={list.filters}
            defaults={{ date: schoolToday() }}
            onApply={list.applyFilters}
          >
            {(draft, set) => (
              <FilterField label="Date" htmlFor="absent-date">
                <Input
                  id="absent-date"
                  type="date"
                  value={draft.date}
                  onChange={(e) => set("date", e.target.value || schoolToday())}
                />
              </FilterField>
            )}
          </FilterMenu>
        }
        page={list.page}
        totalPages={list.totalPages}
        total={list.total}
        indexOffset={(list.page - 1) * list.pageSize}
        onPageChange={list.goToPage}
        pageSize={list.pageSize}
        onPageSizeChange={list.setPageSize}
        sort={list.sort}
        onToggleSort={list.toggleSort}
      />

      <Dialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove absence?</DialogTitle>
            <DialogDescription>
              The absence for{" "}
              <strong>{toDelete?.name ?? "this student"}</strong> comes off the
              register. The school keeps a record of it.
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
