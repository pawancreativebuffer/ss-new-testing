"use client";

/**
 * Daily Activity dashboard (legacy `dailyActivity/index.blade.php`). A shared "Filter by" row
 * (Search Student · Daily/Weekly · date) drives all three tabs — Activity Summary, Pending Media
 * (N), Pending Notes (N) — each a per-student table. Changing a filter remounts the tables
 * (via `key`) so they re-fetch for the new window; the pending counts refresh the tab labels.
 */
import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";

import { ROUTES } from "@/config/routes";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { schoolToday } from "@/shared/school-day";
import { FilterField, FilterMenu, FormSelect } from "@/shared/ui";
import { PageHeader } from "@/shared/ui/page-header";

import {
  approvedMediaCountAction,
  approvedNotesCountAction,
  dailyActivityStudentOptionsAction,
  listApprovedMediaStudentsAction,
  listApprovedNotesStudentsAction,
  listPendingMediaStudentsAction,
  listPendingNotesStudentsAction,
  pendingMediaCountAction,
  pendingNotesCountAction,
} from "../actions";
import type { ActivitySession } from "../types";
import { DailyActivityTable } from "./daily-activity-table";

const ALL = "all";
const SESSION_OPTIONS = [
  { value: "Daily", label: "Daily" },
  { value: "Weekly", label: "Weekly" },
];

export type DailyActivityTab =
  | "approved-media"
  | "approved-notes"
  | "media"
  | "notes";

/** Where each view lives — the sidebar's menu points at the same four. */
const TAB_HREFS: Record<DailyActivityTab, string> = {
  "approved-media": ROUTES.schoolAdmin.dailyActivity,
  "approved-notes": ROUTES.schoolAdmin.dailyActivityApprovedNotes,
  media: ROUTES.schoolAdmin.dailyActivityMedia,
  notes: ROUTES.schoolAdmin.dailyActivityNotes,
};

export function DailyActivityView({
  tab = "approved-media",
}: {
  /** Which view this route is. */
  tab?: DailyActivityTab;
}) {
  const [student, setStudent] = useState<string>(ALL);
  const [session, setSession] = useState<ActivitySession>("Weekly");
  const [date, setDate] = useState<string>(schoolToday());

  const studentOptionsQuery = useQuery({
    queryKey: ["daily-activity", "student-options"],
    queryFn: () => dailyActivityStudentOptionsAction(),
  });

  const studentOptions = useMemo(
    () => [
      { value: ALL, label: "Search Student" },
      ...(studentOptionsQuery.data ?? []),
    ],
    [studentOptionsQuery.data],
  );

  const studentId = student === ALL ? "" : student;
  const filters = { studentId, session, date };
  const filterKey = `${student}|${session}|${date}`;

  const countInput = {
    page: 1,
    pageSize: 1,
    student_id: student === ALL ? undefined : Number(student),
    session,
    date,
  };

  const mediaCountQuery = useQuery({
    queryKey: ["daily-activity", "count", "media", filterKey],
    queryFn: () => pendingMediaCountAction(countInput),
  });
  const notesCountQuery = useQuery({
    queryKey: ["daily-activity", "count", "notes", filterKey],
    queryFn: () => pendingNotesCountAction(countInput),
  });

  const approvedMediaQuery = useQuery({
    queryKey: ["daily-activity", "count", "approved-media", filterKey],
    queryFn: () => approvedMediaCountAction(countInput),
  });
  const approvedNotesQuery = useQuery({
    queryKey: ["daily-activity", "count", "approved-notes", filterKey],
    queryFn: () => approvedNotesCountAction(countInput),
  });

  const mediaCount = mediaCountQuery.data ?? 0;
  const notesCount = notesCountQuery.data ?? 0;
  const approvedMedia = approvedMediaQuery.data ?? 0;
  const approvedNotes = approvedNotesQuery.data ?? 0;

  /* The filters the four views share, handed to the table's own toolbar. */
  const filterMenu = (
    <FilterMenu
      values={{ student, session, date }}
      defaults={{
        student: ALL,
        session: "Weekly" as ActivitySession,
        date: schoolToday(),
      }}
      onApply={(next) => {
        setStudent(next.student);
        setSession(next.session);
        setDate(next.date);
      }}
    >
      {(draft, set) => (
        <>
          <FilterField label="Student">
            <FormSelect
              value={draft.student}
              onChange={(v) => set("student", v)}
              options={studentOptions}
              placeholder="Search Student"
              className="w-full"
            />
          </FilterField>
          <FilterField label="Session">
            <FormSelect
              value={draft.session}
              onChange={(v) => set("session", v as ActivitySession)}
              options={SESSION_OPTIONS}
              className="w-full"
            />
          </FilterField>
          <FilterField label="Date" htmlFor="activity-date">
            <Input
              id="activity-date"
              type="date"
              value={draft.date}
              onChange={(e) => set("date", e.target.value || schoolToday())}
            />
          </FilterField>
        </>
      )}
    </FilterMenu>
  );

  const tabs = (
    <nav className="flex flex-wrap items-center gap-1.5">
      {(
        [
          ["approved-media", `Approved Media (${approvedMedia})`],
          ["approved-notes", `Approved Notes (${approvedNotes})`],
          ["media", `Pending Media (${mediaCount})`],
          ["notes", `Pending Notes (${notesCount})`],
        ] as const
      ).map(([key, label]) => (
        /* Links rather than buttons, so the address says which view is open
           and the sidebar's menu stays lit under it. The row is unchanged
           otherwise — same place, same look. */
        <Link
          key={key}
          href={TAB_HREFS[key]}
          prefetch={false}
          aria-current={tab === key ? "page" : undefined}
          className={cn(
            "rounded-control border px-3.5 py-1.5 text-sm font-semibold transition-colors",
            tab === key
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );

  return (
    <div className="space-y-4">
      {/* The views sit beside the page's title, the way every other section's
          tabs do; the toolbar under them keeps the search and the filters. */}
      <PageHeader
        title="Daily Activity"
        description="Review and approve student media and notes."
        actions={tabs}
      />

      {tab === "media" ? (
        <DailyActivityTable
          key={`media-${filterKey}`}
          mode="media"
          queryKey="pending-media"
          filters={filters}
          fetchList={listPendingMediaStudentsAction}
          emptyMessage="No media awaiting approval."
          filterMenu={filterMenu}
        />
      ) : null}

      {tab === "notes" ? (
        <DailyActivityTable
          key={`notes-${filterKey}`}
          mode="notes"
          queryKey="pending-notes"
          filters={filters}
          fetchList={listPendingNotesStudentsAction}
          emptyMessage="No notes awaiting approval."
          filterMenu={filterMenu}
        />
      ) : null}

      {tab === "approved-media" ? (
        <DailyActivityTable
          key={`approved-media-${filterKey}`}
          mode="approved-media"
          queryKey="approved-media"
          filters={filters}
          fetchList={listApprovedMediaStudentsAction}
          emptyMessage="No approved media for this period."
          filterMenu={filterMenu}
        />
      ) : null}

      {tab === "approved-notes" ? (
        <DailyActivityTable
          key={`approved-notes-${filterKey}`}
          mode="approved-notes"
          queryKey="approved-notes"
          filters={filters}
          fetchList={listApprovedNotesStudentsAction}
          emptyMessage="No approved notes for this period."
          filterMenu={filterMenu}
        />
      ) : null}
    </div>
  );
}
