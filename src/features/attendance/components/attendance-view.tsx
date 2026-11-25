"use client";

/**
 * Attendance — Daily (mark) · Absent · Monthly summary. Each view owns its own
 * server-paginated table and its own filters; only the one being looked at
 * fetches anything. The initial tab can be driven by the `?tab=` query param (e.g.
 * the dashboard Present/Absent KPI cards deep-link here).
 *
 * The legacy outer "Students / Teachers" wrapper is removed (bug 57) — only the inner
 * Daily · Absent · Monthly tabs remain, and every role sees all three: the server
 * decides which children are in the answer.
 */
import { useState } from "react";

import { ROLE } from "@/config/constants";
import { cn } from "@/lib/utils";
import { useAuth, useCan } from "@/providers/auth-provider";

import { AbsentAttendanceTable } from "./absent-attendance-table";
import { AttendanceCalendar } from "./attendance-calendar";
import { StudentAttendanceTable } from "./student-attendance-table";

const TABS = ["daily", "absent", "monthly"] as const;
type AttendanceTab = (typeof TABS)[number];

/**
 * Everyone gets all three.
 *
 * A teacher used to be kept off the Daily list, on the legacy reasoning that it
 * was the whole school's day and therefore the office's business. It is not the
 * whole school any more: the server answers a teacher with the children in
 * their own rooms and nobody else's, so the day they are shown is their day —
 * the one they take the register for.
 */
const TEACHER_TABS: readonly AttendanceTab[] = ["daily", "absent", "monthly"];

/** `?tab=` deep-links (incl. legacy names) mapped onto the current tab set. */
function normalizeTab(tab: string | undefined): AttendanceTab | undefined {
  if (tab === "students" || tab === "present") return "daily";
  if (tab === "daily" || tab === "monthly" || tab === "absent") return tab;
  return undefined;
}

export function AttendanceView({ initialTab }: { initialTab?: string }) {
  const { user } = useAuth();
  const isTeacher = user?.role === ROLE.TEACHER;
  /* Marking a child in, out or absent here: the office, or a written role
     with Admin on attendance. Write is a teacher's level, and a teacher takes
     the register on the phone, not on this page. */
  const canMark = useCan("student_attendance", "admin") ?? !isTeacher;
  /* Marking a child absent is a teacher's too, for their own room — Write on
     attendance for a written role. Times stay the office's. */
  const canMarkAbsent = useCan("student_attendance", "write") ?? true;
  const allowed: readonly AttendanceTab[] = isTeacher ? TEACHER_TABS : TABS;

  // Respect `?tab=` only when the role may see it; otherwise fall back to Daily.
  /* Today, for everybody: the register is taken on the day it happens. */
  const fallbackTab: AttendanceTab = "daily";
  const requested = normalizeTab(initialTab);
  const defaultTab: AttendanceTab =
    requested && allowed.includes(requested) ? requested : fallbackTab;

  const can = (tab: AttendanceTab) => allowed.includes(tab);
  const [activeTab, setActiveTab] = useState<AttendanceTab>(defaultTab);

  /*
   * The three views, in the table's own toolbar.
   *
   * They used to sit above the card in a grey pill-holder of their own, so the
   * screen opened with a strip, then a card, then another strip. They are the
   * first thing on the toolbar now — outlined, and the one you are on in the
   * soft amber every selected tab in the product wears.
   */
  const tabs = (
    <div className="flex flex-wrap items-center gap-1.5">
      {(
        [
          ["daily", "Daily"],
          ["absent", "Absent"],
          ["monthly", "Monthly"],
        ] as const
      )
        .filter(([tab]) => can(tab))
        .map(([tab, label]) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            aria-current={activeTab === tab ? "page" : undefined}
            className={cn(
              "rounded-control border px-3.5 py-1.5 text-sm font-semibold transition-colors",
              activeTab === tab
                ? "border-warning-soft bg-warning-soft text-warning-foreground"
                : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
    </div>
  );

  /*
   * The office sees every room, a teacher only their own.
   *
   * Which children are listed is the server's decision either way; this only
   * decides whether a row has to say which room a child is in. For a teacher it
   * would be the same room on every line.
   */
  if (activeTab === "monthly")
    return <AttendanceCalendar tabs={tabs} isOffice={canMark} />;
  if (activeTab === "absent") return <AbsentAttendanceTable tabs={tabs} />;
  return (
    <StudentAttendanceTable
      tabs={tabs}
      isOffice={canMark}
      canMarkAbsent={canMarkAbsent}
    />
  );
}
