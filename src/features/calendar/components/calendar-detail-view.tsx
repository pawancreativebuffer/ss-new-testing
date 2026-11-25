"use client";

/**
 * One school year, as the app reads it.
 *
 * The calendar's own facts first — the session, the day it starts, how many
 * days carry something — then the colour key, shut until it is wanted, then
 * the twelve months running forward from the first day of school. It used to
 * open with a gradient panel, a heading repeated at 30px and three month grids
 * squeezed across the width, which in a panel left every month a column of
 * slivers.
 */
import { useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { ChevronDown } from "lucide-react";

import type { CalendarLegendEntry } from "@/config/constants";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { LazyBoundary, SectionSkeleton, StatusBadge } from "@/shared/ui";

import { outsideSchoolYear } from "../lib/calendar-rules";
import { storedKeyToIso } from "../lib/stored-date";
import type { CalendarDetail } from "../types";
import { LegendMarker } from "./calendar-year-grid";

// The year grid renders a full school-year of month calendars (heavy client-only
// layout). Lazy-load it in its own chunk with a skeleton fallback so it never bloats the
// detail page's initial bundle; a LazyBoundary isolates chunk-load failures and offers a retry.
const CalendarYearGrid = dynamic(
  () => import("./calendar-year-grid").then((m) => m.CalendarYearGrid),
  { ssr: false, loading: () => <SectionSkeleton lines={8} /> },
);

/** One fact: the name on the left, the answer on the right. */
function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-t border-border py-3 first:border-t-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-right text-[14px] font-semibold">
        {value || <span className="text-border">—</span>}
      </dd>
    </div>
  );
}

export function CalendarDetailView({
  calendar,
  legend,
}: {
  calendar: CalendarDetail;
  legend: CalendarLegendEntry[];
}) {
  /* Shut by default: the key is looked up now and then, and open it takes the
     first screen before a single month appears. */
  const [showLegend, setShowLegend] = useState(false);

  const specialDays = (calendar.data.specialDays ?? {}) as Record<
    string,
    string[]
  >;
  const eventDayCount = Object.keys(specialDays).length;

  /*
   * Days this grid cannot draw.
   *
   * The year runs twelve months from the month school opens, so a day marked
   * before it — the August before a September start — has no square to sit in
   * and simply does not appear. It is saved; it is invisible, which reads as a
   * calendar that lost an event. The builder refuses to make new ones now;
   * these are the ones already on file, said out loud rather than swallowed.
   */
  const unreachable = outsideSchoolYear(
    Object.entries(specialDays)
      .filter(([, types]) => Array.isArray(types) && types.length > 0)
      .map(([key, types]) => ({
        date: storedKeyToIso(key) ?? key,
        types,
      })),
    calendar.session ?? "",
    calendar.first_day_of_school ?? "",
  );
  const canRenderGrid = Boolean(
    calendar.session && calendar.first_day_of_school,
  );
  const isActive = calendar.status === 1;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone={isActive ? "success" : "neutral"}>
          {isActive ? "Active" : "Inactive"}
        </StatusBadge>
      </div>

      <dl className="rounded-control border border-border px-4">
        <Fact label="Session" value={calendar.session} />
        <Fact
          label="First day of school"
          value={formatDate(calendar.first_day_of_school)}
        />
        <Fact label="Event days" value={String(eventDayCount)} />
      </dl>

      {/* The colour key, as a fold — the same bar the app carries above the
          year. */}
      {legend.length > 0 ? (
        <div className="overflow-hidden rounded-control border border-border">
          <button
            type="button"
            onClick={() => setShowLegend((open) => !open)}
            aria-expanded={showLegend}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
          >
            <span className="text-[12px] font-bold tracking-wide text-muted-foreground uppercase">
              Legend · {legend.length}
            </span>
            <ChevronDown
              className={cn(
                "size-4 shrink-0 text-muted-foreground transition-transform",
                showLegend && "rotate-180",
              )}
            />
          </button>
          {showLegend ? (
            <ul className="space-y-2.5 border-t border-border px-4 py-3">
              {legend.map((entry, i) => (
                <li
                  key={`${entry.type}-${i}`}
                  className="flex items-center gap-3"
                >
                  <LegendMarker entry={entry} />
                  <span className="text-xs">{entry.label}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {unreachable.length > 0 ? (
        <p className="rounded-control border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
          {unreachable.length === 1
            ? `${unreachable[0]} is marked on this calendar but falls outside the school year, so it is not drawn below.`
            : `${unreachable.length} marked days fall outside the school year and are not drawn below: ${unreachable.join(", ")}.`}
        </p>
      ) : null}

      {canRenderGrid ? (
        <LazyBoundary label="calendar grid">
          <CalendarYearGrid
            session={calendar.session ?? ""}
            firstDayOfSchool={calendar.first_day_of_school ?? ""}
            specialDays={specialDays}
            legend={legend}
          />
        </LazyBoundary>
      ) : (
        <p className="py-8 text-center text-sm text-muted-foreground">
          This calendar has no session or first day of school set, so the year
          cannot be drawn.
        </p>
      )}
    </div>
  );
}
