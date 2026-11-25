"use client";

/**
 * Seizure student picker — mirrors the legacy `TrackSeizureController@index` student list
 * (CLAUDE.md §4, Phase 5c) on the shared ServerDataTable. Search by name; click a student
 * (or the "Logs" action) to open that kid's seizure logs. TEACHER scope is enforced in the
 * service (only their-room kids).
 *
 * Columns: Sr No. · Student's Name · Action [View Logs].
 */
import Link from "next/link";
import { FileText } from "lucide-react";

import { ROUTES } from "@/config/routes";
import { Button } from "@/components/ui/button";
import {
  ServerDataTable,
  usePaginatedList,
  type DataColumn,
} from "@/shared/ui";

import { listSeizureStudentsAction } from "../actions";
import type { SeizureStudentRow } from "../types";

export function SeizureStudentsTable() {
  const list = usePaginatedList<SeizureStudentRow, Record<string, never>>({
    // No `urlKey` → list state kept in memory only (not mirrored to the URL).
    queryKey: ["seizures", "students"],
    pageSize: 20,
    /* A→Z by name, the order the app opens this list in — the server's
       own default sorts by last name, which read as no order at all. */
    initialSort: { sortBy: "name", sortDir: "asc" },
    initialFilters: {},
    fetcher: ({ page, pageSize, search, sortBy, sortDir }) =>
      listSeizureStudentsAction({ page, pageSize, search, sortBy, sortDir }),
  });

  const columns: DataColumn<SeizureStudentRow>[] = [
    {
      id: "name",
      header: "Student's Name",
      cell: (r) => (
        <Link
          href={ROUTES.schoolAdmin.seizureLogs(r.id)}
          className="font-semibold hover:underline"
        >
          {r.name ?? "-"}
        </Link>
      ),
    },
    {
      id: "room",
      header: "Room",
      cell: (r) => r.room_name ?? "N/A",
    },
    {
      id: "action",
      header: "Action",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (r) => (
        <Button
          variant="outline"
          size="sm"
          render={<Link href={ROUTES.schoolAdmin.seizureLogs(r.id)} />}
        >
          <FileText className="size-4" /> Logs
        </Button>
      ),
    },
  ];

  return (
    <ServerDataTable
      columns={columns}
      rows={list.rows}
      rowKey={(r) => r.id}
      isFetching={list.isFetching}
      isError={list.isError}
      onRetry={list.retry}
      sort={list.sort}
      onToggleSort={list.toggleSort}
      emptyMessage="No students found."
      searchValue={list.searchInput}
      onSearchChange={list.setSearchInput}
      searchPlaceholder="Search students…"
      page={list.page}
      totalPages={list.totalPages}
      total={list.total}
      indexOffset={(list.page - 1) * list.pageSize}
      onPageChange={list.goToPage}
      pageSize={list.pageSize}
      onPageSizeChange={list.setPageSize}
    />
  );
}
