/**
 * Today's attendance, students and staff, side by side.
 *
 * One card each, the shape the phone shows: the two counts on the right of the
 * title, and this month's bars under them.
 */
import Link from "next/link";

import { ROUTES } from "@/config/routes";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardTitle } from "@/components/ui/card";

import type { AttendancePoint, StaffAttendanceSummary } from "../types";
import { ChartLegend, StackedBarChart } from "./stacked-bar-chart";

/**
 * One count: the figure, and what it counts under it.
 *
 * The colour used to run the width of the card as a tinted band, which gave a
 * number that is at most two digits the emphasis of a headline. Both counts sit
 * together on the right of the card now, each figure over its own word, so the
 * card reads as a title and the two numbers it is about.
 */
function Stat({
  label,
  value,
  href,
  tone,
}: {
  label: string;
  value: number;
  href: string;
  tone: "success" | "danger" | "neutral";
}) {
  const chip =
    tone === "success"
      ? "border-success/50 bg-success-soft/40 text-success-foreground"
      : tone === "danger"
        ? "border-danger/50 bg-danger-soft/40 text-danger-foreground"
        : "border-border bg-muted/50 text-muted-foreground";
  return (
    <Link
      href={href}
      className="group/stat flex flex-col items-center gap-1 rounded-card-sm px-1 py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span
        className={cn(
          "flex min-w-14 items-center justify-center rounded-full border px-3 py-1 text-[15px] font-bold tabular-nums transition-transform duration-200 group-hover/stat:scale-105",
          chip,
        )}
      >
        {value}
      </span>
      <span className="text-[12px] font-medium text-muted-foreground">
        {label}
      </span>
    </Link>
  );
}

/**
 * The month's bars, under the counts they belong to.
 *
 * They were folded behind an arrow at first — the phone does that, where a
 * chart costs a screenful of scrolling. On the web the card has the room, so
 * the month is simply there: the chart is what the card is read for, and a
 * click to reach it was a click for nothing.
 */
function MonthChart({
  points,
  presentLabel,
  absentLabel,
  emptyHint,
}: {
  points: AttendancePoint[];
  presentLabel: string;
  absentLabel: string;
  /** The line the chart shows when the month has nothing in it. */
  emptyHint: string;
}) {
  /*
   * A month with no sign-ins is a sentence, not a chart.
   *
   * The days of the month are always there, so counting them said "there is
   * data" for a month where nobody was marked in; the chart then drew its own
   * empty notice inside a box held open to a chart's height, and the card ended
   * in blank space.
   */
  const hasActivity = points.some((point) => point.present > 0);

  return (
    <div
      className={cn(
        "mt-2 flex flex-col gap-2 border-t border-border pt-3",
        hasActivity && "h-56",
      )}
    >
      <ChartLegend presentLabel={presentLabel} absentLabel={absentLabel} />
      <div className={cn(hasActivity && "min-h-0 flex-1")}>
        <StackedBarChart data={points} emptyHint={emptyHint} />
      </div>
    </div>
  );
}

/** Shared card chrome, so the two halves read as one pair. */
function AttendanceCard({
  title,
  children,
  chart,
}: {
  title: string;
  children: React.ReactNode;
  chart: React.ReactNode;
}) {
  return (
    <Card size="sm" className="flex flex-col border-primary/20">
      <CardContent className="flex flex-col">
        {/* The title holds the left of the card on its own, so it is centred
            against the two figures rather than sitting above them. */}
        <div className="flex items-center justify-between gap-4">
          <CardTitle className="text-base! font-bold">{title}</CardTitle>
          <div className="flex items-center gap-5">{children}</div>
        </div>
        {chart}
      </CardContent>
    </Card>
  );
}

export function AttendanceCards({
  present,
  absent,
  monthly,
  staff,
  showStudents = true,
}: {
  present: number;
  absent: number;
  monthly: AttendancePoint[];
  staff: StaffAttendanceSummary;
  /** A written role without student attendance is not shown that card. */
  showStudents?: boolean;
}) {
  const staffNotIn = Math.max(staff.total - staff.presentToday, 0);

  return (
    /* Each card keeps its own height — opening one must not stretch the other
       into a card with a blank half. */
    <div className="grid gap-2.5 lg:grid-cols-2 lg:items-start">
      {showStudents ? (
        <AttendanceCard
          title="Student Today Attendance"
          chart={
            <MonthChart
              points={monthly}
              presentLabel="Present"
              absentLabel="Absent"
              emptyHint="Present vs absent will chart here once sign-ins are recorded this month."
            />
          }
        >
          <Stat
            label="Present"
            value={present}
            tone="success"
            href={`${ROUTES.schoolAdmin.students}?attendance_status=present`}
          />
          <Stat
            label="Absent"
            value={absent}
            tone="danger"
            href={`${ROUTES.schoolAdmin.students}?attendance_status=absent`}
          />
        </AttendanceCard>
      ) : null}

      {staff.mine ? (
        /* A teacher's own month, as the phone shows it — not the staff room's
           day, which is the office's business. */
        <AttendanceCard
          title="My Attendance"
          chart={
            <MonthChart
              points={staff.monthly}
              presentLabel="Signed in"
              absentLabel="Missed"
              emptyHint="Your days will chart here once you start checking in this month."
            />
          }
        >
          <Stat
            label="Signed in"
            value={staff.mine.present}
            tone="success"
            href={ROUTES.schoolAdmin.myAttendance}
          />
          <Stat
            label="Missed"
            value={staff.mine.missed}
            tone="danger"
            href={ROUTES.schoolAdmin.myAttendance}
          />
        </AttendanceCard>
      ) : (
        <AttendanceCard
          title="Staff Today Attendance"
          chart={
            <MonthChart
              points={staff.monthly}
              presentLabel="Signed in"
              absentLabel="Not in"
              emptyHint="Who signed in will chart here once staff start checking in this month."
            />
          }
        >
          {/* Both counts open the register they were counted from — the staff
            day under Staff Management, and the people missing from it. */}
          <Stat
            label="Signed in"
            value={staff.presentToday}
            tone="success"
            href={ROUTES.schoolAdmin.staffAttendance}
          />
          <Stat
            label="Not in"
            value={staffNotIn}
            tone="danger"
            href={`${ROUTES.schoolAdmin.staffAttendance}?view=absent`}
          />
          {/* Rostered but not due today, so the three add up to the staff. */}
          <Stat
            label="Off today"
            value={staff.offToday ?? 0}
            tone="neutral"
            href={ROUTES.schoolAdmin.staffAttendance}
          />
        </AttendanceCard>
      )}
    </div>
  );
}
