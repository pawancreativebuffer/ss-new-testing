"use client";

/**
 * One per-student Daily Activity table (legacy DataTables in `dailyActivity/index.blade.php`).
 * Identical column set across all three tabs: Sr No. · Student Name · Room Name · Activity ·
 * Action. Driven by the shared student/session/date filters (passed as props); the parent
 * remounts this via `key` when a filter changes, so `initialFilters` re-reads them.
 */
import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Eye } from "lucide-react";

import type { PageResult } from "@/server/repositories/_shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ServerDataTable,
  usePaginatedList,
  type DataColumn,
} from "@/shared/ui";

import type { DailyActivityQuery } from "../schemas";
import type { ActivitySession, DailyActivityRow } from "../types";
import {
  StudentActivityDialog,
  type StudentActivityMode,
} from "./student-activity-dialog";

export type ActivityFilters = {
  studentId: string;
  session: ActivitySession;
  date: string;
};

export function DailyActivityTable({
  mode,
  filters,
  queryKey,
  fetchList,
  emptyMessage,
  filterMenu,
}: {
  mode: StudentActivityMode;
  filters: ActivityFilters;
  queryKey: string;
  fetchList: (
    input: DailyActivityQuery,
  ) => Promise<PageResult<DailyActivityRow>>;
  emptyMessage: string;
  /** The shared filters, on the right of the toolbar. */
  filterMenu?: ReactNode;
}) {
  const queryClient = useQueryClient();
  const [detailRow, setDetailRow] = useState<DailyActivityRow | null>(null);

  const list = usePaginatedList<DailyActivityRow, ActivityFilters>({
    queryKey: ["daily-activity", queryKey],
    pageSize: 20,
    initialFilters: filters,
    fetcher: ({ page, pageSize, search, studentId, session, date }) =>
      fetchList({
        page,
        pageSize,
        search,
        student_id: studentId ? Number(studentId) : undefined,
        session,
        date,
        sortDir: "asc",
      }),
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["daily-activity"] });

  const columns: DataColumn<DailyActivityRow>[] = [
    {
      id: "name",
      header: "Student Name",
      cell: (r) => <span className="font-medium">{r.name ?? "N/A"}</span>,
    },
    {
      id: "room_name",
      header: "Room Name",
      cell: (r) => r.room_name,
    },
    {
      id: "activity",
      header: "Activity",
      cell: (r) => {
        const badges: ReactNode[] = [];
        if (r.media_count > 0)
          badges.push(
            <Badge key="m" variant="success">
              Media: {r.media_count}
            </Badge>,
          );
        if (r.notes_count > 0)
          badges.push(
            <Badge key="n" variant="warning">
              Notes: {r.notes_count}
            </Badge>,
          );
        return badges.length > 0 ? (
          <div className="flex flex-wrap gap-1">{badges}</div>
        ) : (
          <span className="text-muted-foreground">—</span>
        );
      },
    },
    {
      id: "action",
      header: "Action",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (r) => (
        <div className="flex items-center justify-end">
          <Button
            variant="soft-info"
            size="icon"
            className="size-8 rounded-chip"
            title="View"
            onClick={() => setDetailRow(r)}
          >
            <Eye className="size-4" />
          </Button>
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
        emptyMessage={emptyMessage}
        searchValue={list.searchInput}
        onSearchChange={list.setSearchInput}
        searchPlaceholder="Search students…"
        filters={filterMenu}
        page={list.page}
        totalPages={list.totalPages}
        total={list.total}
        indexOffset={(list.page - 1) * list.pageSize}
        onPageChange={list.goToPage}
        pageSize={list.pageSize}
        onPageSizeChange={list.setPageSize}
      />
      <StudentActivityDialog
        row={detailRow}
        mode={mode}
        session={filters.session}
        date={filters.date}
        open={detailRow !== null}
        onOpenChange={(open) => !open && setDetailRow(null)}
        onDone={invalidate}
      />
    </>
  );
}
