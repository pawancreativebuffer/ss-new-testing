"use client";

/**
 * Daily student attendance for a single date — faithful port of the legacy
 * `AttendancesController::index` DataTable (CLAUDE.md §4): Sr No. · Student Name · Date ·
 * In-Time · Drop By Name · In-Time Sign · Out-Time · Pick By Name · Out-Time Sign · Action.
 *
 * Each row lets an admin log a check-in and a check-out independently: when a time is not yet
 * recorded a green check button opens the In-Time / Out-Time dialog (time + drop/pick-by name
 * + signature); once recorded the cell shows the time and the captured signature. The Action
 * column offers Mark Absent (when not yet checked in/out) and Delete (when a record exists).
 * Students already marked absent are excluded here — they live on the Absent tab.
 */
import { useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2 } from "lucide-react";

import { ATTENDANCE_STATUS } from "@/config/constants";
import type { ExportDataset } from "@/lib/export";
import { getInitials } from "@/lib/format";
import { formatTimeLabel } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  exportStudentAttendanceAction,
  listStudentAttendanceAction,
} from "../actions";
import { statusLabel } from "../status";
import type { StudentAttendanceItem } from "../types";
import type { MarkTimeMode } from "./mark-time-dialog";

// Lazy-loaded: the mark dialogs bundle a canvas signature pad and are only needed once a
// user clicks an action, so they ship in their own client chunks.
const MarkTimeDialog = dynamic(() =>
  import("./mark-time-dialog").then((m) => m.MarkTimeDialog),
);
const MarkAbsentDialog = dynamic(() =>
  import("./mark-absent-dialog").then((m) => m.MarkAbsentDialog),
);

type TimeTarget = { student: StudentAttendanceItem; mode: MarkTimeMode };

/**
 * Present or absent, in one word and one colour.
 *
 * The register is opened to answer this, so it is said plainly rather than left
 * to be worked out from whether a time happens to be filled in. A day nobody
 * has written anything about yet — this morning, before the gate opens — says
 * so instead of calling the child absent.
 */
function AttendancePill({
  status,
  present,
  absent,
  scheduled,
}: {
  status: number | null;
  present: boolean;
  /** Marked absent by a member of staff — the server never infers it. */
  absent: boolean;
  /** Due in on this date by the student's weekly days. */
  scheduled: boolean;
}) {
  const isPresent = status === ATTENDANCE_STATUS.PRESENT || present;
  const isAbsent = (status === ATTENDANCE_STATUS.ABSENT && !present) || absent;

  /* A four-day student on their fifth day: not expected, so neither missing
     nor late. */
  if (!isPresent && !isAbsent && !scheduled) {
    return (
      <Badge variant="secondary" className="font-semibold">
        Not scheduled
      </Badge>
    );
  }
  if (!isPresent && !isAbsent) {
    return (
      <Badge variant="secondary" className="font-semibold">
        Not in yet
      </Badge>
    );
  }
  return (
    <Badge
      className={cn(
        "font-semibold",
        isPresent
          ? "bg-success-soft text-success-foreground"
          : "bg-danger-soft text-danger-foreground",
      )}
    >
      {isPresent ? "Present" : "Absent"}
    </Badge>
  );
}

export function StudentAttendanceTable({
  tabs,
  /** The office sees every room, so a row has to say which one. */
  isOffice = true,
  /** Whether "Mark Absent" is offered — the office's, and a teacher's for
      their own room. */
  canMarkAbsent = isOffice,
}: {
  tabs?: ReactNode;
  isOffice?: boolean;
  canMarkAbsent?: boolean;
}) {
  const queryClient = useQueryClient();
  const [timeTarget, setTimeTarget] = useState<TimeTarget | null>(null);
  const [absentTarget, setAbsentTarget] =
    useState<StudentAttendanceItem | null>(null);

  const list = usePaginatedList<StudentAttendanceItem, { date: string }>({
    // No `urlKey` → list state kept in memory only (not mirrored to the URL).
    queryKey: ["attendance", "students"],
    pageSize: 20,
    initialFilters: { date: schoolToday() },
    fetcher: ({ page, pageSize, search, sortBy, sortDir, date }) =>
      listStudentAttendanceAction({
        page,
        pageSize,
        search,
        sortBy,
        sortDir,
        date,
      }),
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["attendance", "students"] });

  const exportData = async (): Promise<ExportDataset> => {
    const items = await exportStudentAttendanceAction({
      search: list.searchInput || undefined,
      date: list.filters.date,
    });
    return {
      filename: `student-attendance-${list.filters.date}`,
      title: `Student Attendance — ${list.filters.date}`,
      headers: [
        "Sr No.",
        "Student Name",
        "Date",
        "In-Time",
        "Drop By Name",
        "Out-Time",
        "Pick By Name",
        "Status",
      ],
      rows: items.map((s, i) => [
        i + 1,
        s.name ?? "",
        s.date ?? "",
        formatTimeLabel(s.intime) ?? "",
        s.droped_by_name ?? "",
        formatTimeLabel(s.outtime) ?? "",
        s.picked_by_name ?? "",
        statusLabel(s.status),
      ]),
    };
  };

  const columns: DataColumn<StudentAttendanceItem>[] = [
    {
      id: "name",
      header: "Student",
      sortable: true,
      cell: (s) => (
        <div className="flex items-center gap-2">
          <Avatar className="size-8">
            {s.image_url ? (
              <AvatarImage src={s.image_url} alt={s.name ?? ""} />
            ) : null}
            <AvatarFallback>{getInitials(s.name)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="truncate font-medium">{s.name ?? "N/A"}</p>
            {/*
              The room, for whoever has more than one.
              A teacher is only shown their own rooms' children, so naming the
              room on every row tells them what they already know and takes the
              space from the name.
            */}
            {isOffice && s.room ? (
              <p className="truncate text-[12px] text-muted-foreground">
                {s.room}
              </p>
            ) : null}
          </div>
        </div>
      ),
    },
    {
      id: "intime",
      header: "In",
      cell: (s) =>
        formatTimeLabel(s.intime) ?? (
          <MarkButton
            show={isOffice}
            title="Add In-Time"
            onClick={() => setTimeTarget({ student: s, mode: "in" })}
          />
        ),
    },
    {
      id: "droped",
      header: "Dropped by",
      cell: (s) => s.droped_by_name ?? "—",
    },
    {
      id: "outtime",
      header: "Out",
      cell: (s) =>
        formatTimeLabel(s.outtime) ?? (
          <MarkButton
            show={isOffice}
            title="Add Out-Time"
            onClick={() => setTimeTarget({ student: s, mode: "out" })}
          />
        ),
    },
    {
      id: "picked",
      header: "Picked by",
      cell: (s) => s.picked_by_name ?? "—",
    },
    {
      id: "signs",
      header: "Signatures",
      cell: (s) => (
        <div className="flex items-center gap-1.5">
          <SignThumb url={s.in_sign_url} alt="In-time signature" />
          <SignThumb url={s.out_sign_url} alt="Out-time signature" />
        </div>
      ),
    },
    {
      /*
       * The day's answer, in one word.
       *
       * This is the question the register is opened for, so it is the last
       * thing on the row and the only thing with colour on it.
       */
      id: "status",
      header: "Status",
      headerClassName: "text-right w-56",
      cellClassName: "text-right",
      cell: (s) => (
        <div className="flex items-center justify-end gap-2">
          {/*
            The office writing an absence down with its reason, as the old
            portal's list let it — only while the day holds nothing for this
            child. Once there is a drop-off or an absence already, a second
            record would contradict the first, and the server refuses one.
          */}
          {canMarkAbsent &&
          s.scheduled &&
          s.attendance_id == null &&
          !s.intime &&
          !s.outtime ? (
            <Button
              variant="soft-danger"
              size="sm"
              className="rounded-chip"
              onClick={() => setAbsentTarget(s)}
            >
              Mark Absent
            </Button>
          ) : null}
          <AttendancePill
            status={s.status}
            present={Boolean(s.intime)}
            absent={s.absent}
            scheduled={s.scheduled}
          />
        </div>
      ),
    },
  ];

  return (
    <>
      <ServerDataTable
        columns={columns}
        rows={list.rows}
        rowKey={(s) => s.kid_id}
        isFetching={list.isFetching}
        isError={list.isError}
        onRetry={list.retry}
        emptyMessage="No students found."
        leading={tabs}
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
              <FilterField label="Date" htmlFor="att-date">
                <Input
                  id="att-date"
                  type="date"
                  value={draft.date}
                  onChange={(e) => set("date", e.target.value || schoolToday())}
                />
              </FilterField>
            )}
          </FilterMenu>
        }
      />

      <MarkTimeDialog
        mode={timeTarget?.mode ?? "in"}
        student={timeTarget?.student ?? null}
        date={list.filters.date}
        open={timeTarget !== null}
        onOpenChange={(open) => !open && setTimeTarget(null)}
        onDone={invalidate}
      />

      <MarkAbsentDialog
        student={absentTarget}
        date={list.filters.date}
        open={absentTarget !== null}
        onOpenChange={(open) => !open && setAbsentTarget(null)}
        onDone={invalidate}
      />
    </>
  );
}

/**
 * The tick in an empty In or Out cell — the office signing a child in or out by
 * hand, as the old portal's daily list offered. Only the office: a teacher sees
 * the dash, as they did there.
 */
function MarkButton({
  show,
  title,
  onClick,
}: {
  show: boolean;
  title: string;
  onClick: () => void;
}) {
  if (!show) return <>—</>;
  return (
    <Button
      variant="soft-success"
      size="icon"
      className="size-8 rounded-chip"
      title={title}
      aria-label={title}
      onClick={onClick}
    >
      <CheckCircle2 className="size-4" />
    </Button>
  );
}

function SignThumb({ url, alt }: { url: string | null; alt: string }) {
  if (!url) return <span className="text-muted-foreground">-</span>;
  return (
    <span className="inline-flex items-center rounded border bg-muted/40 p-0.5">
      <Image
        src={url}
        alt={alt}
        width={64}
        height={32}
        className="h-8 w-16 object-contain"
        unoptimized
      />
    </span>
  );
}
