"use client";

/**
 * A range of payroll, one row per member of staff.
 *
 * A week listed day by day puts the same name on the screen five times and
 * leaves the reader to add it up. Over a range each person is a single row —
 * how many days they worked, what those hours came to — and the days behind it
 * open as a month, which is the shape the phone reads it in.
 */
import { useState } from "react";
import { ChevronRight } from "lucide-react";

import type { ExportDataset } from "@/lib/export";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ServerDataTable,
  usePaginatedList,
  type DataColumn,
} from "@/shared/ui";

import { listPayrollByStaffAction } from "../actions";
import type { PayrollStaffSummary } from "../types";
import { PayrollMonth } from "./payroll-month";

/** Hours and minutes, said the way the phone's card says them. */
function spanLabel(minutes: number): string {
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function PayrollStaffTable({
  from,
  to,
  timestatus,
  teacherId,
  toolbar,
  headerActions,
}: {
  from: string;
  to: string;
  timestatus: string;
  teacherId?: string;
  /** The view's own tabs and filters, drawn in the table's toolbar. */
  toolbar?: React.ReactNode;
  /** Buttons at the right of the toolbar — the admin's Add Payroll. */
  headerActions?: React.ReactNode;
}) {
  const [openStaff, setOpenStaff] = useState<PayrollStaffSummary | null>(null);

  const list = usePaginatedList<PayrollStaffSummary, { range: string }>({
    queryKey: ["payroll", "by-staff", from, to, timestatus, teacherId ?? ""],
    pageSize: 20,
    /* The range is the view's, not the table's — it is in the key above, and
       this only tells the hook what "unfiltered" means. */
    initialFilters: { range: "" },
    fetcher: ({ page, pageSize, search }) =>
      listPayrollByStaffAction({
        page,
        pageSize,
        search,
        from_date: from,
        to_date: to,
        timestatus,
        ...(teacherId ? { teacher_id: Number(teacherId) } : {}),
      }),
  });

  const exportData = async (): Promise<ExportDataset> => {
    const all = await listPayrollByStaffAction({
      page: 1,
      pageSize: 500,
      from_date: from,
      to_date: to,
      timestatus,
      ...(teacherId ? { teacher_id: Number(teacherId) } : {}),
    });
    return {
      filename: `payroll-${from}-to-${to}`,
      title: `Payroll — ${from} to ${to}`,
      headers: ["Sr No.", "Staff", "Days", "Hours", "Pay"],
      rows: all.items.map((s, i) => [
        i + 1,
        s.teacher_name ?? "",
        s.days_worked,
        spanLabel(s.total_minutes),
        s.total_pay,
      ]),
    };
  };

  const columns: DataColumn<PayrollStaffSummary>[] = [
    {
      id: "name",
      header: "Staff",
      cell: (s) => s.teacher_name ?? "N/A",
    },
    {
      /*
       * "5 days · 38h 20m" — the card's second line, exactly.
       *
       * One line rather than two columns, and the hours are dropped entirely
       * when there are none, so a person who did not work reads "0 days" and
       * not "0 days · 0h 0m". Pay is not here at all: it is read about a person
       * on their days, not scanned down a column.
       */
      id: "worked",
      header: "Worked",
      cell: (s) =>
        [
          s.days_worked === 1 ? "1 day" : `${s.days_worked} days`,
          s.total_minutes > 0
            ? `${Math.floor(s.total_minutes / 60)}h ${s.total_minutes % 60}m`
            : null,
        ]
          .filter(Boolean)
          .join(" · "),
    },
    {
      id: "action",
      header: "",
      headerClassName: "text-right w-12",
      cellClassName: "text-right",
      cell: () => (
        <ChevronRight className="ml-auto size-4 text-muted-foreground" />
      ),
    },
  ];

  return (
    <>
      <ServerDataTable
        columns={columns}
        rows={list.rows}
        rowKey={(s) => s.teacher_id}
        onRowClick={(s) => setOpenStaff(s)}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        emptyMessage="No payroll records found."
        leading={toolbar}
        headerActions={headerActions}
        searchValue={list.searchInput}
        onSearchChange={list.setSearchInput}
        searchPlaceholder="Staff name"
        page={list.page}
        totalPages={list.totalPages}
        total={list.total}
        indexOffset={(list.page - 1) * list.pageSize}
        onPageChange={list.goToPage}
        pageSize={list.pageSize}
        onPageSizeChange={list.setPageSize}
        exportData={exportData}
      />

      {/* That person's days, as a month — the same calendar they read of their
          own payroll. */}
      <Dialog
        open={openStaff !== null}
        onOpenChange={(open) => !open && setOpenStaff(null)}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{openStaff?.teacher_name ?? "Staff"}</DialogTitle>
          </DialogHeader>
          {openStaff ? (
            <PayrollMonth
              teacherId={openStaff.teacher_id}
              timestatus={timestatus}
              month={from}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
