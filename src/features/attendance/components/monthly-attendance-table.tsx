"use client";

/**
 * Monthly student-attendance summary — mirrors the legacy `monthlyindex` DataTable
 * (CLAUDE.md §4): per-student days attended / absent, hours attended and no-sign-out count over a
 * month range. Whole-school (not teacher-scoped, per legacy). Filters: Name + Start/End Month.
 * Read-only.
 */
import type { ReactNode } from "react";

import type { ExportDataset } from "@/lib/export";
import { Input } from "@/components/ui/input";
import {
  FilterField,
  FilterMenu,
  ServerDataTable,
  usePaginatedList,
  type DataColumn,
} from "@/shared/ui";

import {
  exportMonthlyAttendanceAction,
  listMonthlyAttendanceAction,
} from "../actions";
import type { MonthlyAttendanceItem } from "../types";

/** Current month as "YYYY-MM" (the `<input type="month">` value + legacy default). */
function currentMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** "YYYY-MM" → first day "YYYY-MM-01". */
function monthStartDate(ym: string) {
  return `${ym}-01`;
}

/** "YYYY-MM" → last day "YYYY-MM-DD" (legacy `date('Y-m-t')`). */
function monthEndDate(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  const last = new Date(y!, m!, 0); // day 0 of next month = last day of this month
  return `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, "0")}-${String(last.getDate()).padStart(2, "0")}`;
}

type MonthlyFilters = { start_month: string; end_month: string };

export function MonthlyAttendanceTable({ tabs }: { tabs?: ReactNode }) {
  const list = usePaginatedList<MonthlyAttendanceItem, MonthlyFilters>({
    // No `urlKey` → list state kept in memory only (not mirrored to the URL).
    queryKey: ["attendance", "monthly"],
    pageSize: 20,
    initialFilters: { start_month: currentMonth(), end_month: currentMonth() },
    fetcher: ({ page, pageSize, search, start_month, end_month }) =>
      listMonthlyAttendanceAction({
        page,
        pageSize,
        search,
        from: monthStartDate(start_month),
        to: monthEndDate(end_month),
      }),
  });

  const exportData = async (): Promise<ExportDataset> => {
    const items = await exportMonthlyAttendanceAction({
      search: list.searchInput || undefined,
      from: monthStartDate(list.filters.start_month),
      to: monthEndDate(list.filters.end_month),
    });
    return {
      filename: `monthly-attendance-${list.filters.start_month}_${list.filters.end_month}`,
      title: "Monthly Attendance",
      headers: [
        "Student Name",
        "Sign In Room",
        "Days Attended",
        "Days Absent",
        "Hours Attended",
        "No Sign Out",
      ],
      rows: items.map((m) => [
        m.name ?? "",
        m.room ?? "",
        m.days_attended,
        m.absent_days,
        m.hours_attended,
        m.no_sign_out,
      ]),
    };
  };

  const columns: DataColumn<MonthlyAttendanceItem>[] = [
    { id: "name", header: "Student Name", cell: (m) => m.name ?? "N/A" },
    { id: "room", header: "Sign In Room", cell: (m) => m.room ?? "N/A" },
    { id: "days", header: "Days Attended", cell: (m) => m.days_attended },
    { id: "absent", header: "Days Absent", cell: (m) => m.absent_days },
    { id: "hours", header: "Hours Attended", cell: (m) => m.hours_attended },
    { id: "nosignout", header: "No Sign Out", cell: (m) => m.no_sign_out },
  ];

  return (
    <ServerDataTable
      columns={columns}
      rows={list.rows}
      rowKey={(m) => m.kid_id}
      isFetching={list.isFetching}
      isError={list.isError}
      onRetry={list.retry}
      emptyMessage="No attendance in this range."
      exportData={exportData}
      leading={tabs}
      searchValue={list.searchInput}
      onSearchChange={list.setSearchInput}
      searchPlaceholder="Student Name"
      filters={
        <FilterMenu
          values={list.filters}
          defaults={{ start_month: currentMonth(), end_month: currentMonth() }}
          onApply={list.applyFilters}
        >
          {(draft, set) => (
            <>
              <FilterField label="Start Month" htmlFor="monthly-start">
                <Input
                  id="monthly-start"
                  type="month"
                  value={draft.start_month}
                  onChange={(e) =>
                    set("start_month", e.target.value || currentMonth())
                  }
                />
              </FilterField>
              <FilterField label="End Month" htmlFor="monthly-end">
                <Input
                  id="monthly-end"
                  type="month"
                  value={draft.end_month}
                  onChange={(e) =>
                    set("end_month", e.target.value || currentMonth())
                  }
                />
              </FilterField>
            </>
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
  );
}
