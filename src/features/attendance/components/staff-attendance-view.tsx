"use client";

/**
 * Staff attendance — Daily · Absent · Monthly, exactly as the children's is.
 *
 * It lives in Staff Management because it is about the people who work here,
 * and it is read the same way the register is: the day first, then who is
 * missing from it, and the month last. The one difference belongs to staff
 * alone — a person may sign in and out as often as the day asks for it, so
 * every view keeps all of a day's sessions rather than the first pair.
 */
import { useState } from "react";

import { cn } from "@/lib/utils";

import { StaffAttendanceCalendar } from "./staff-attendance-calendar";
import { StaffDayTable } from "./staff-day-table";

type StaffTab = "daily" | "absent" | "monthly";

export function StaffAttendanceView({
  /**
   * The view a link asked for.
   *
   * The dashboard counts "Signed in" and "Not in" from this same day, so each
   * of those numbers opens the list it was counted from rather than the day in
   * general.
   */
  initialView,
}: {
  initialView?: string;
} = {}) {
  const [activeTab, setActiveTab] = useState<StaffTab>(
    initialView === "absent" || initialView === "monthly"
      ? initialView
      : "daily",
  );

  const tabs = (
    <div className="flex flex-wrap items-center gap-1.5">
      {(
        [
          ["daily", "Daily"],
          ["absent", "Absent"],
          ["monthly", "Monthly"],
        ] as const
      ).map(([tab, label]) => (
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

  if (activeTab === "monthly") return <StaffAttendanceCalendar tabs={tabs} />;
  return <StaffDayTable tabs={tabs} mode={activeTab} />;
}
