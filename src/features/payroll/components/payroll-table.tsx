"use client";

/**
 * Payroll list — mirrors the legacy `PayrollController::index` DataTable (CLAUDE.md §4, §8):
 * one row per teacher-day with in/out punctuality, regular + overtime hours, and computed
 * regular + overtime pay. School Admins get a teacher filter and per-row delete; teachers see
 * only their own days. A date range + Completed/Not-Completed status filter narrow the list.
 */
import { useState, useTransition } from "react";
import dynamic from "next/dynamic";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { OFFICE_ROLES, type Role } from "@/config/constants";
import type { ExportDataset } from "@/lib/export";
import { formatCurrency } from "@/lib/format";
import { formatTimeLabel } from "@/lib/time";
import { useAuth, useCan } from "@/providers/auth-provider";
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
  deletePayrollDayAction,
  exportPayrollAction,
  getPayrollDetailAction,
  listPayrollAction,
  listTeacherOptionsAction,
} from "../actions";
import type { PayrollDetailRow, PayrollItem } from "../types";
import { PayrollStaffTable } from "./payroll-staff-table";

// Lazy-loaded modals: shipped in their own client chunks, fetched on demand.
const PayrollDetailDialog = dynamic(() =>
  import("./payroll-detail-dialog").then((m) => m.PayrollDetailDialog),
);
const EditPayrollDialog = dynamic(() =>
  import("./edit-payroll-dialog").then((m) => m.EditPayrollDialog),
);
const AddPayrollDialog = dynamic(() =>
  import("./add-payroll-dialog").then((m) => m.AddPayrollDialog),
);

const STATUS_FILTER = [
  { value: "all", label: "All Status" },
  { value: "completed", label: "Completed" },
  { value: "not completed", label: "Not Completed" },
] as const;

type PayrollFilters = {
  teacher_id: string;
  from_date: string;
  to_date: string;
  timestatus: string;
};

/** Quick date-range presets (legacy `.date-shortcut` buttons). */
/*
 * The three ranges payroll is actually read with — the same three, in the same
 * order, as the phone's filter. Anything else is spelled out in the two date
 * boxes beside them.
 */
const DATE_PRESETS = [
  { key: "today", label: "Today" },
  { key: "this_week", label: "This Week" },
  { key: "this_month", label: "This Month" },
] as const;

const pad = (n: number) => String(n).padStart(2, "0");
const fmtDate = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Compute a preset's { from, to } dates — faithful port of the legacy switch (week starts Mon). */
function presetRange(key: string): { from: string; to: string } {
  const today = new Date();
  switch (key) {
    case "today":
      return { from: fmtDate(today), to: fmtDate(today) };
    case "yesterday": {
      const y = new Date(today);
      y.setDate(today.getDate() - 1);
      return { from: fmtDate(y), to: fmtDate(y) };
    }
    case "this_week": {
      const day = today.getDay(); // 0 = Sun
      const diff = today.getDate() - day + (day === 0 ? -6 : 1); // Mon
      const mon = new Date(today);
      mon.setDate(diff);
      const sun = new Date(mon);
      sun.setDate(mon.getDate() + 6);
      return { from: fmtDate(mon), to: fmtDate(sun) };
    }
    case "last_week": {
      const day = today.getDay();
      const diff = today.getDate() - day + (day === 0 ? -6 : 1);
      const thisMon = new Date(today);
      thisMon.setDate(diff);
      const lastMon = new Date(thisMon);
      lastMon.setDate(thisMon.getDate() - 7);
      const lastSun = new Date(lastMon);
      lastSun.setDate(lastMon.getDate() + 6);
      return { from: fmtDate(lastMon), to: fmtDate(lastSun) };
    }
    case "last_month": {
      const flm = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      const llm = new Date(today.getFullYear(), today.getMonth(), 0);
      return { from: fmtDate(flm), to: fmtDate(llm) };
    }
    case "this_month":
    default: {
      const fm = new Date(today.getFullYear(), today.getMonth(), 1);
      const lm = new Date(today.getFullYear(), today.getMonth() + 1, 0);
      return { from: fmtDate(fm), to: fmtDate(lm) };
    }
  }
}

export function PayrollTable() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  /* Everybody's pay: the office, or Read on Payroll. Changing a punch: the
     office, or Write on Payroll. */
  const seesEveryone =
    useCan("payroll", "read") ?? OFFICE_ROLES.includes(user?.role as Role);
  const canEdit =
    useCan("payroll", "write") ?? OFFICE_ROLES.includes(user?.role as Role);
  /* Deleting a day or a punch is Admin on Payroll for a written role. */
  const canDelete =
    useCan("payroll", "admin") ?? OFFICE_ROLES.includes(user?.role as Role);

  const [detail, setDetail] = useState<PayrollItem | null>(null);
  const [editingPunch, setEditingPunch] = useState<PayrollDetailRow | null>(
    null,
  );
  const [loadingEditKey, setLoadingEditKey] = useState<string | null>(null);
  const [viewingRemarks, setViewingRemarks] = useState<{
    open: boolean;
    text: string;
  }>({
    open: false,
    text: "",
  });
  const [addOpen, setAddOpen] = useState(false);
  const [toDelete, setToDelete] = useState<PayrollItem | null>(null);
  const [isDeleting, startDelete] = useTransition();

  const showRemarks = (remarks: string) => {
    setViewingRemarks({ open: true, text: remarks });
  };

  const handleEditRow = async (p: PayrollItem) => {
    setLoadingEditKey(p.key);
    try {
      const punches = await getPayrollDetailAction({
        teacher_id: p.teacher_id,
        date: p.date_raw,
      });
      if (punches[0]) {
        setEditingPunch(punches[0]);
      } else {
        toast.error("There are no punches on this date to edit.");
      }
    } catch {
      toast.error("We could not load that punch. Please try again.");
    } finally {
      setLoadingEditKey(null);
    }
  };

  const { data: teacherOptions = [] } = useQuery({
    queryKey: ["payroll", "teacher-options"],
    queryFn: () => listTeacherOptionsAction(),
    enabled: seesEveryone,
  });

  const list = usePaginatedList<PayrollItem, PayrollFilters>({
    queryKey: ["payroll"],
    urlKey: "payroll",
    pageSize: 20,
    /* The month so far, as the app opens it — the server's own default is
       today for an admin, which showed the web a single day where the phone
       showed the month. */
    /* Today, as the phone opens it: payroll is read about the day in hand, and
       a month-wide list buries today's few rows under two hundred. */
    initialFilters: {
      teacher_id: "",
      from_date: presetRange("today").from,
      to_date: fmtDate(new Date()),
      timestatus: "all",
    },
    fetcher: ({
      page,
      pageSize,
      sortBy,
      sortDir,
      teacher_id,
      from_date,
      to_date,
      timestatus,
    }) =>
      listPayrollAction({
        page,
        pageSize,
        sortBy,
        sortDir,
        teacher_id: teacher_id ? Number(teacher_id) : undefined,
        from_date: from_date || undefined,
        to_date: to_date || undefined,
        timestatus,
      }),
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["payroll"] });

  const onConfirmDelete = () => {
    if (!toDelete) return;
    startDelete(async () => {
      const res = await deletePayrollDayAction({
        teacher_id: toDelete.teacher_id,
        date: toDelete.date_raw,
      });
      if (!res.ok) {
        /* The day is still on the sheet, so the question still stands. */
        toast.error(res.error);
        return;
      }
      toast.success("Payroll entry deleted.");
      setToDelete(null);
      await invalidate();
    });
  };

  const [confirmDelete] = useOnce(onConfirmDelete);

  const exportData = async (): Promise<ExportDataset> => {
    const items = await exportPayrollAction({
      teacher_id: list.filters.teacher_id
        ? Number(list.filters.teacher_id)
        : undefined,
      from_date: list.filters.from_date || undefined,
      to_date: list.filters.to_date || undefined,
      timestatus: list.filters.timestatus,
    });
    return {
      filename: "payroll",
      title: "Payroll",
      headers: [
        "Staff",
        "Date",
        "Shift",
        "Check In",
        "Check Out",
        "Total Hours",
        "Overtime",
        "Time Status",
        "Today Salary",
        "Overtime Salary",
      ],
      rows: items.map((p) => [
        p.teacher_name ?? "",
        p.date ?? "",
        p.shift ?? "",
        formatTimeLabel(p.checkin) ?? "",
        formatTimeLabel(p.checkout) ?? "",
        p.totalhours,
        p.overtime,
        p.timestatus,
        p.today_salary.toFixed(2),
        p.overtime_salary.toFixed(2),
      ]),
    };
  };

  // Columns follow the legacy order; "Name" and the salary columns show for School Admins only
  // (teacher "My Attendance" hides them, per legacy `visible`). No "Sr No." column.
  const columns: DataColumn<PayrollItem>[] = [
    ...(seesEveryone
      ? [
          {
            id: "teacher",
            header: "Name",
            cell: (p: PayrollItem) => p.teacher_name ?? "N/A",
          } satisfies DataColumn<PayrollItem>,
        ]
      : []),
    {
      /* The day and the shift on one line, as the card has them. */
      id: "date",
      header: "Date",
      cell: (p) => [p.date, p.shift].filter(Boolean).join(" · ") || "N/A",
    },
    {
      /*
       * What the day came to, and nothing it was made of.
       *
       * The punches, the two punctuality statuses, the hours and the two pay
       * figures each had a column — thirteen columns about one person's day,
       * and "Check In" was only ever the first of several anyway. The phone
       * shows who, which day, and how it ended; what it was made of is in the
       * day itself, which the row opens.
       */
      id: "timestatus",
      header: "Status",
      cell: (p) =>
        !p.checkin ? (
          <span className="text-muted-foreground">No record</span>
        ) : p.timestatus === "Completed" ? (
          <span className="text-chart-2">Completed</span>
        ) : (
          <span className="text-destructive">Not Completed</span>
        ),
    },
    {
      /*
       * What the day paid, and nothing when it paid nothing.
       *
       * The card carries this under a rule and leaves it out entirely on a day
       * worth nothing; a column of "$0.00" says the same thing forty times.
       */
      id: "pay",
      header: "Pay",
      cell: (p) => {
        const total = p.today_salary + p.overtime_salary;
        if (total <= 0) return <span className="text-muted-foreground">—</span>;
        return (
          <div>
            <p className="font-semibold text-success-foreground">
              {formatCurrency(p.today_salary)}
            </p>
            {p.overtime_salary > 0 ? (
              <p className="text-xs text-muted-foreground">
                Overtime {formatCurrency(p.overtime_salary)} · {p.overtime}
              </p>
            ) : null}
          </div>
        );
      },
    },
    {
      id: "action",
      header: "Action",
      headerClassName: "text-right",
      cellClassName: "text-right",
      cell: (p) => (
        <div className="flex items-center justify-end gap-1.5">
          <Button
            variant="soft-info"
            size="icon"
            className="size-8 rounded-chip"
            title="View Details"
            onClick={() => setDetail(p)}
          >
            <Eye className="size-4" />
          </Button>
          {/* A day with no record has nothing to edit or delete; it is added
              from "Add Payroll". */}
          {canEdit && p.checkin ? (
            <>
              <Button
                variant="soft-success"
                size="icon"
                className="size-8 rounded-chip"
                title="Edit Attendance Punch"
                onClick={() => handleEditRow(p)}
                disabled={loadingEditKey === p.key}
              >
                <Pencil className="size-4" />
              </Button>
              {canDelete ? (
                <Button
                  variant="soft-danger"
                  size="icon"
                  className="size-8 rounded-chip"
                  title="Delete Day"
                  onClick={() => setToDelete(p)}
                >
                  <Trash2 className="size-4" />
                </Button>
              ) : null}
            </>
          ) : null}
          {/*
            Offered only when there is one to read.
            The button used to sit on every row, in red, and answer "Data not
            available!" — which reads as something having gone wrong, on a day
            where nobody simply wrote a note. A day without a remark says so
            quietly instead.
          */}
          {p.remarks?.trim() ? (
            <Button
              variant="soft-info"
              size="sm"
              className="h-8 px-2.5 text-xs font-semibold"
              onClick={() => showRemarks(p.remarks as string)}
            >
              Show Remark
            </Button>
          ) : (
            <span className="px-2.5 text-xs text-muted-foreground">
              No remark
            </span>
          )}
        </div>
      ),
    },
  ];

  // Regular-hours total for the currently shown rows (legacy "Total = X hrs Y mins" footer).
  const totalMinutes = list.rows.reduce((s, r) => s + r.regular_minutes, 0);
  const totalSummary = (
    <span>
      Total = {Math.floor(totalMinutes / 60)} hrs {totalMinutes % 60} mins
    </span>
  );

  const filterControls = (
    <FilterMenu
      values={list.filters}
      /* Reset goes back to today, which is where the list starts. */
      defaults={{
        teacher_id: "",
        from_date: presetRange("today").from,
        to_date: fmtDate(new Date()),
        timestatus: "all",
      }}
      onApply={list.applyFilters}
    >
      {(draft, set) => (
        <>
          {seesEveryone ? (
            <FilterField label="Staff">
              <FormSelect
                value={draft.teacher_id}
                onChange={(v) => set("teacher_id", v)}
                options={[
                  { value: "", label: "All staff" },
                  ...teacherOptions.map((t) => ({
                    value: String(t.id),
                    label: t.name ?? `#${t.id}`,
                  })),
                ]}
                placeholder="Select Staff"
                className="w-full"
              />
            </FilterField>
          ) : null}

          <FilterField label="Status">
            <FormSelect
              value={draft.timestatus}
              onChange={(v) => set("timestatus", v)}
              options={STATUS_FILTER}
              className="w-full"
            />
          </FilterField>

          <div className="grid grid-cols-2 gap-2">
            <FilterField label="From" htmlFor="payroll-from">
              <Input
                id="payroll-from"
                type="date"
                value={draft.from_date}
                onChange={(e) => set("from_date", e.target.value)}
              />
            </FilterField>
            <FilterField label="To" htmlFor="payroll-to">
              <Input
                id="payroll-to"
                type="date"
                value={draft.to_date}
                onChange={(e) => set("to_date", e.target.value)}
              />
            </FilterField>
          </div>

          {/* The stretches people actually ask for, in one tap. */}
          <div className="flex flex-wrap gap-2 pt-1">
            {DATE_PRESETS.map((preset) => (
              <Button
                key={preset.key}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const { from, to } = presetRange(preset.key);
                  set("from_date", from);
                  set("to_date", to);
                }}
              >
                {preset.label}
              </Button>
            ))}
          </div>
        </>
      )}
    </FilterMenu>
  );

  /*
   * A day entered by hand — a punch the gate never saw, with its signature.
   * The school admin's alone, as on the old portal; the server refuses anyone
   * else.
   */
  /* Adding is Admin on Payroll for a written role; Write only edits. */
  const addButton = canDelete ? (
    <Button onClick={() => setAddOpen(true)}>
      <Plus className="size-4" /> Add Payroll
    </Button>
  ) : null;
  const addDialog = canDelete ? (
    <AddPayrollDialog
      open={addOpen}
      onOpenChange={setAddOpen}
      teachers={teacherOptions}
      onDone={invalidate}
    />
  ) : null;

  /*
   * One day is a register; a range is a summary.
   *
   * Listing a week day by day puts the same name on the screen five times and
   * leaves the adding up to the reader — the phone stopped doing that, and this
   * follows it: over a range each person is one row whose month opens behind it.
   */
  if (list.filters.from_date !== list.filters.to_date) {
    return (
      <>
        <PayrollStaffTable
          from={list.filters.from_date}
          to={list.filters.to_date}
          timestatus={list.filters.timestatus}
          teacherId={list.filters.teacher_id || undefined}
          toolbar={filterControls}
          headerActions={addButton}
        />
        {addDialog}
      </>
    );
  }

  return (
    <>
      <ServerDataTable
        columns={columns}
        rows={list.rows}
        rowKey={(p) => p.key}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        emptyMessage="No payroll records found."
        summary={totalSummary}
        filters={filterControls}
        searchValue={list.searchInput}
        onSearchChange={list.setSearchInput}
        searchPlaceholder="Search…"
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
        headerActions={addButton}
      />

      {addDialog}

      <PayrollDetailDialog
        row={detail}
        isSchoolAdmin={canEdit}
        canDelete={canDelete}
        open={detail !== null}
        onOpenChange={(open) => !open && setDetail(null)}
      />

      <EditPayrollDialog
        punch={editingPunch}
        open={editingPunch !== null}
        onOpenChange={(open) => !open && setEditingPunch(null)}
        onDone={() => {
          invalidate();
        }}
      />

      {/* Show Remarks Dialog */}
      <Dialog
        open={viewingRemarks.open}
        onOpenChange={(open) => {
          if (!open) setViewingRemarks({ open: false, text: "" });
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Remark</DialogTitle>
          </DialogHeader>
          <div className="rounded-lg border bg-muted/30 p-4 text-sm font-medium whitespace-pre-wrap">
            {viewingRemarks.text}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete payroll entry?</DialogTitle>
            <DialogDescription>
              That day&apos;s punches and pay for{" "}
              <strong>{toDelete?.teacher_name ?? "this staff member"}</strong>{" "}
              come off the sheet — {toDelete?.date ?? "this day"}. The school
              keeps a record of it.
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
              {isDeleting ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
