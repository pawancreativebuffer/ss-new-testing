"use client";

/**
 * Staff on one day — one row per person, however many times they signed in.
 *
 * The table it replaces was a list of sessions: somebody who stepped out at
 * lunch appeared twice and the day could not be read off a row. Here the row is
 * the person's day — first arrival, last departure, and how many sessions lie
 * between — and the count is a button, because the sessions themselves are what
 * the office is checking when it disagrees with a timesheet.
 *
 * The same table answers the Absent tab: the same people, the same columns,
 * filtered to the ones who never came.
 */
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { LogIn, LogOut } from "lucide-react";

import type { ExportDataset } from "@/lib/export";
import { formatDate, getInitials } from "@/lib/format";
import { formatTimeLabel } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { schoolToday } from "@/shared/school-day";
import {
  FilterField,
  FilterMenu,
  ServerDataTable,
  usePaginatedList,
  type DataColumn,
} from "@/shared/ui";

import {
  listStaffAbsentAction,
  listStaffDayAction,
  staffDayAction,
} from "../actions";
import type { StaffDayItem } from "../services/staff-attendance.service";

/** In or out, in one word and one colour — the children's register in miniature. */
function StaffPill({
  present,
  stillIn,
  absent,
  scheduled,
}: {
  present: boolean;
  stillIn: boolean;
  /** Not one of their working days — a part-timer's day off. */
  scheduled: boolean;
  /**
   * Missing, as opposed to simply not here yet.
   *
   * Before the day's cutoff nobody is absent: somebody who walks in at nine is
   * arriving, not missing. Saying "Absent" then contradicted the Absent list,
   * which has always waited for the hour.
   */
  absent: boolean;
}) {
  if (!present && !scheduled) {
    return (
      <Badge variant="secondary" className="font-semibold">
        Not scheduled
      </Badge>
    );
  }
  if (!present) {
    return absent ? (
      <Badge className="bg-danger-soft font-semibold text-danger-foreground">
        Absent
      </Badge>
    ) : (
      <Badge variant="secondary" className="font-semibold">
        Not in yet
      </Badge>
    );
  }
  return (
    <Badge
      className={cn(
        "font-semibold",
        stillIn
          ? "bg-warning-soft text-warning-foreground"
          : "bg-success-soft text-success-foreground",
      )}
    >
      {stillIn ? "In now" : "Present"}
    </Badge>
  );
}

export function StaffDayTable({
  tabs,
  /** The day's whole register, or only the people missing from it. */
  mode = "daily",
}: {
  tabs?: ReactNode;
  mode?: "daily" | "absent";
}) {
  const [openFor, setOpenFor] = useState<StaffDayItem | null>(null);

  const list = usePaginatedList<StaffDayItem, { date: string }>({
    queryKey: ["attendance", "staff", mode],
    pageSize: 20,
    initialFilters: { date: schoolToday() },
    fetcher: ({ page, pageSize, search, date }) =>
      (mode === "absent" ? listStaffAbsentAction : listStaffDayAction)({
        page,
        pageSize,
        search,
        date,
      }),
  });

  /* Only asked for once a day is opened — the sessions of one person on one
     day, which is the one thing a row cannot show. */
  const sessions = useQuery({
    queryKey: [
      "attendance",
      "staff",
      "day",
      openFor?.teacher_id,
      openFor?.date,
    ],
    queryFn: () =>
      staffDayAction(openFor?.teacher_id as number, openFor?.date as string),
    enabled: openFor != null,
  });

  const exportData = async (): Promise<ExportDataset> => {
    const all = await (
      mode === "absent" ? listStaffAbsentAction : listStaffDayAction
    )({
      page: 1,
      pageSize: 500,
      search: list.searchInput || undefined,
      date: list.filters.date,
    });
    return {
      filename: `staff-attendance-${list.filters.date}`,
      title: `Staff Attendance — ${list.filters.date}`,
      headers: [
        "Sr No.",
        "Staff",
        "Date",
        "First In",
        "Last Out",
        "Check-ins",
        "Status",
      ],
      rows: all.items.map((s, i) => [
        i + 1,
        s.name ?? "",
        s.date,
        s.first_in ?? "",
        s.last_out ?? "",
        s.sessions,
        s.present
          ? s.still_in
            ? "In now"
            : "Present"
          : !s.scheduled
            ? "Not scheduled"
            : s.absent
              ? "Absent"
              : "Not in yet",
      ]),
    };
  };

  const columns: DataColumn<StaffDayItem>[] = [
    {
      id: "name",
      header: "Staff",
      cell: (s) => (
        <div className="flex items-center gap-2">
          <Avatar className="size-8">
            <AvatarFallback>{getInitials(s.name)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="truncate font-medium">{s.name ?? "N/A"}</p>
            {s.designation ? (
              <p className="truncate text-[12px] text-muted-foreground">
                {s.designation}
              </p>
            ) : null}
          </div>
        </div>
      ),
    },
    { id: "date", header: "Date", cell: (s) => formatDate(s.date) },
    { id: "in", header: "First in", cell: (s) => s.first_in ?? "—" },
    {
      id: "out",
      header: "Last out",
      /* No check-out on the last session means they have not left yet. */
      cell: (s) => (s.still_in ? "Still in" : (s.last_out ?? "—")),
    },
    {
      id: "sessions",
      header: "Check-ins",
      cell: (s) =>
        s.sessions === 0 ? (
          "—"
        ) : (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 font-semibold"
            onClick={() => setOpenFor(s)}
          >
            {s.sessions}
          </Button>
        ),
    },
    {
      id: "status",
      header: "Status",
      headerClassName: "text-right w-32",
      cellClassName: "text-right",
      cell: (s) => (
        <StaffPill
          present={s.present}
          stillIn={s.still_in}
          absent={s.absent}
          scheduled={s.scheduled}
        />
      ),
    },
  ];

  return (
    <>
      <ServerDataTable
        columns={columns}
        rows={list.rows}
        rowKey={(s) => s.teacher_id}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        emptyMessage={
          mode === "absent"
            ? "Everybody signed in on this day."
            : "No staff found."
        }
        leading={tabs}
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
        exportData={exportData}
        filters={
          <FilterMenu
            values={list.filters}
            defaults={{ date: schoolToday() }}
            onApply={list.applyFilters}
          >
            {(draft, set) => (
              <FilterField label="Date" htmlFor="staff-att-date">
                <Input
                  id="staff-att-date"
                  type="date"
                  value={draft.date}
                  onChange={(e) => set("date", e.target.value || schoolToday())}
                />
              </FilterField>
            )}
          </FilterMenu>
        }
      />

      {/* Every session of that person's day, in the order they happened. */}
      <Dialog
        open={openFor !== null}
        onOpenChange={(open) => !open && setOpenFor(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {openFor?.name ?? "Staff"} · {formatDate(openFor?.date ?? "")}
            </DialogTitle>
          </DialogHeader>

          {sessions.isPending ? (
            <Skeleton className="h-20 w-full" />
          ) : (sessions.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nothing was recorded on this day.
            </p>
          ) : (
            <ol className="space-y-2">
              {(sessions.data ?? []).map((session, index) => (
                <li
                  key={session.attendance_id}
                  className="flex items-center gap-3 rounded-control bg-muted/40 px-3 py-2"
                >
                  <span className="text-[11px] font-bold text-muted-foreground">
                    {index + 1}
                  </span>
                  <span className="flex items-center gap-1.5 text-sm font-medium">
                    <LogIn className="size-3.5 text-success-foreground" />
                    {formatTimeLabel(session.intime) ?? "—"}
                  </span>
                  <span className="flex items-center gap-1.5 text-sm font-medium">
                    <LogOut className="size-3.5 text-muted-foreground" />
                    {formatTimeLabel(session.outtime) ?? "Still in"}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
