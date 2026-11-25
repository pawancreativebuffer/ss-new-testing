import type { Metadata } from "next";

import { ROLE } from "@/config/constants";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { can } from "@/server/rbac/access";
import { PageHeader } from "@/shared/ui/page-header";
import {
  AttendanceCards,
  MetricCards,
  PendingPanels,
} from "@/features/dashboard";
import { getDashboardData } from "@/features/dashboard/services/dashboard.service";

export const metadata: Metadata = buildMetadata({
  title: "Dashboard",
  path: "/dashboard",
  noIndex: true,
});

/** Time-of-day greeting (server request time). */
function greetingFor(date: Date): string {
  const h = date.getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

/**
 * School portal dashboard (CLAUDE.md §9a + legacy `DashboardController`). Server component:
 * aggregates metrics + widgets from the migrated modules. The counts, today's attendance for
 * students and staff, and the three piles waiting on a decision.
 */
export default async function DashboardPage() {
  const [{ metrics, monthly, staff, approvals, incidents, isTeacher }, user] =
    await Promise.all([getDashboardData(), getCurrentUser()]);

  /* The students' register is Attendance's; a written role without it is not
     shown that card. */
  const showStudents =
    user?.role !== ROLE.CUSTOM ||
    (await can(user, "student_attendance", "read"));
  const firstName = user?.name?.trim().split(/\s+/)[0] ?? "there";
  const greeting = greetingFor(new Date());

  return (
    /*
      The page is as tall as it needs to be, and the shell scrolls it.

      It used to be pinned to the viewport's height with its overflow hidden —
      a dashboard built to fit exactly one screen. With the panels given real
      height the last row simply fell off the bottom edge, unreachable: the
      page could not scroll because it had been told it must not.
    */
    <div className="flex flex-col gap-2.5">
      {/* The same heading every other page carries, greeting you instead of
          naming a list. */}
      <div className="shrink-0">
        <PageHeader
          title={`${greeting}, ${firstName}`}
          description="Here's what's happening across your school today."
        />
      </div>

      {/* The counts, one line across the top. */}
      <div className="shrink-0">
        <MetricCards metrics={metrics} isTeacher={isTeacher} />
      </div>

      {/*
        Today's attendance, students and staff, half the row each — the way the
        phone shows them, straight under the counts, with the month's bars
        behind one arrow below the pair.
      */}
      <div className="shrink-0">
        <AttendanceCards
          present={metrics.presentToday}
          absent={metrics.absentToday}
          monthly={monthly}
          staff={staff}
          showStudents={showStudents}
        />
      </div>

      {/*
        What is waiting, in three blocks.

        The page used to end in four panels of four different kinds — a chart, a
        queue, a list and a calendar — and the queue a school admin actually
        works from was one tab inside one of them. These are the three piles
        that need a decision, each with its count beside its name and the way
        into the full list at its foot.
      */}
      <PendingPanels
        approvals={approvals}
        incidents={incidents}
        pendingNotes={metrics.pendingNotes}
        pendingMedia={metrics.pendingMedia}
        isTeacher={isTeacher}
      />
    </div>
  );
}
