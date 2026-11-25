"use client";

/**
 * Present students on a date — the counterpart to the Absent tab. Lists students marked
 * present (status 1) for the selected date: Sr No. · Student · Room · Check In · Check Out ·
 * Dropped By · Picked By · Status. Read-only (marking happens on the Students tab).
 */
import type { ExportDataset } from "@/lib/export";
import { getInitials } from "@/lib/format";
import { formatTimeLabel } from "@/lib/time";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { schoolToday } from "@/shared/school-day";
import {
  FilterField,
  FilterMenu,
  ServerDataTable,
  usePaginatedList,
  type DataColumn,
} from "@/shared/ui";

import {
  exportPresentAttendanceAction,
  listPresentAttendanceAction,
} from "../actions";
import { statusLabel } from "../status";
import type { PresentAttendanceItem } from "../types";

export function PresentAttendanceTable() {
  const list = usePaginatedList<PresentAttendanceItem, { date: string }>({
    // No `urlKey` → list state kept in memory only (not mirrored to the URL).
    queryKey: ["attendance", "present"],
    pageSize: 20,
    initialFilters: { date: schoolToday() },
    fetcher: ({ page, pageSize, search, sortBy, sortDir, date }) =>
      listPresentAttendanceAction({
        page,
        pageSize,
        search,
        sortBy,
        sortDir,
        date,
      }),
  });

  const exportData = async (): Promise<ExportDataset> => {
    const items = await exportPresentAttendanceAction({
      search: list.searchInput || undefined,
      date: list.filters.date,
    });
    return {
      filename: `present-${list.filters.date}`,
      title: `Present Students — ${list.filters.date}`,
      headers: [
        "Sr No.",
        "Student",
        "Room",
        "Check In",
        "Check Out",
        "Dropped By",
        "Picked By",
        "Status",
      ],
      rows: items.map((p, i) => [
        i + 1,
        p.name ?? "",
        p.room ?? "",
        formatTimeLabel(p.intime) ?? "",
        formatTimeLabel(p.outtime) ?? "",
        p.droped_by_name ?? "",
        p.picked_by_name ?? "",
        statusLabel(p.status),
      ]),
    };
  };

  const columns: DataColumn<PresentAttendanceItem>[] = [
    {
      id: "name",
      header: "Student",
      cell: (p) => (
        <div className="flex items-center gap-2">
          <Avatar className="size-8">
            {p.image_url ? (
              <AvatarImage src={p.image_url} alt={p.name ?? ""} />
            ) : null}
            <AvatarFallback>{getInitials(p.name)}</AvatarFallback>
          </Avatar>
          <span className="font-medium">{p.name ?? "-"}</span>
        </div>
      ),
    },
    { id: "room", header: "Room", cell: (p) => p.room ?? "-" },
    {
      id: "intime",
      header: "Check In",
      cell: (p) => formatTimeLabel(p.intime) ?? "-",
    },
    {
      id: "outtime",
      header: "Check Out",
      cell: (p) => formatTimeLabel(p.outtime) ?? "-",
    },
    {
      id: "droped",
      header: "Dropped By",
      cell: (p) => p.droped_by_name ?? "-",
    },
    {
      id: "picked",
      header: "Picked By",
      cell: (p) => p.picked_by_name ?? "-",
    },
    {
      id: "status",
      header: "Status",
      cell: (p) => (
        <Badge className="bg-chart-2/15 text-chart-2">
          {statusLabel(p.status)}
        </Badge>
      ),
    },
  ];

  return (
    <ServerDataTable
      columns={columns}
      rows={list.rows}
      rowKey={(p) => p.attendance_id}
      isFetching={list.isFetching}
      isError={list.isError}
      onRetry={list.retry}
      emptyMessage="No students marked present for this date."
      searchValue={list.searchInput}
      onSearchChange={list.setSearchInput}
      searchPlaceholder="Student Name"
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
          defaults={{ date: schoolToday() }}
          onApply={list.applyFilters}
        >
          {(draft, set) => (
            <FilterField label="Date" htmlFor="present-date">
              <Input
                id="present-date"
                type="date"
                value={draft.date}
                onChange={(e) => set("date", e.target.value || schoolToday())}
              />
            </FilterField>
          )}
        </FilterMenu>
      }
    />
  );
}
