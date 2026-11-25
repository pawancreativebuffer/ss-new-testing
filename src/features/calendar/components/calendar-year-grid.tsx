"use client";

/**
 * Visual school-calendar grid — a real-calendar port of the legacy
 * `schoolManagement/calendar/show.blade.php` render: a colour-coded legend on the left
 * (3/12 columns) and a grid of full month calendars (9/12 columns, three per row) for the
 * whole school year.
 *
 * Legacy semantics preserved so events land where the rest of the app expects them:
 *  - Month ordering starts at the first-day-of-school month, wraps the school year, and
 *    labels Jan–(firstMonth-1) with `session start year + 1`.
 *  - Special days are shifted **one month forward** (the legacy `new Date(year, month, day)`
 *    treats the 1-indexed stored month as 0-indexed); a day is coloured by its event type's
 *    legend colour, and `firstDay`/`lastDay` add markers.
 *
 * Presentation is a real month calendar: full Sun–Sat weeks, weekday headers, out-of-month
 * dimming, weekend tint, and today marked with a subtle ring. Event days show the number in
 * a **filled circle matching the legend colour** and reveal the event title(s) on hover.
 */
import { useMemo } from "react";

import type { CalendarLegendEntry } from "@/config/constants";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const WEEKDAYS = [
  { key: "sun", label: "S", weekend: true },
  { key: "mon", label: "M", weekend: false },
  { key: "tue", label: "T", weekend: false },
  { key: "wed", label: "W", weekend: false },
  { key: "thu", label: "T", weekend: false },
  { key: "fri", label: "F", weekend: false },
  { key: "sat", label: "S", weekend: true },
];

interface CalendarYearGridProps {
  /** Session range, e.g. "2026-2027". */
  session: string;
  /** First day of school, e.g. "2026-05-14". */
  firstDayOfSchool: string;
  /** Stored special days: ISO date → event type keys. */
  specialDays: Record<string, string[]>;
  legend: CalendarLegendEntry[];
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function isoOf(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Pick a readable (#111 / #fff) text colour for a solid background hex. */
function readableText(hex: string): string {
  const m = hex.replace("#", "");
  if (m.length !== 6) return "#ffffff";
  const r = Number.parseInt(m.slice(0, 2), 16);
  const g = Number.parseInt(m.slice(2, 4), 16);
  const b = Number.parseInt(m.slice(4, 6), 16);
  if (![r, g, b].every(Number.isFinite)) return "#ffffff";
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? "#111111" : "#ffffff";
}

/** A day's events computed from the special-days map. */
interface DayEvent {
  /** Colours from non-shape event types (fills the day circle). */
  colors: string[];
  /** Every event label on this day (shown in the hover tooltip). */
  labels: string[];
  hasFirstDay: boolean;
  hasLastDay: boolean;
}

export function CalendarYearGrid({
  session,
  firstDayOfSchool,
  specialDays,
  legend,
}: CalendarYearGridProps) {
  const todayIso = isoOf(new Date());

  const startYear = useMemo(() => {
    const y = Number.parseInt(session.split("-")[0] ?? "", 10);
    return Number.isFinite(y) ? y : new Date().getFullYear();
  }, [session]);

  // The first-day-of-school month (1-indexed) drives the year-long ordering.
  const firstMonth = useMemo(() => {
    const m = Number.parseInt(firstDayOfSchool.split("-")[1] ?? "", 10);
    return m >= 1 && m <= 12 ? m : 1;
  }, [firstDayOfSchool]);

  // Legend colour + label by event type.
  const metaByType = useMemo(() => {
    const map = new Map<string, { color: string; label: string }>();
    for (const l of legend) map.set(l.type, { color: l.color, label: l.label });
    return map;
  }, [legend]);

  // Build the per-ISO event map, applying the legacy +1-month shift.
  const eventsByIso = useMemo(() => {
    const map = new Map<string, DayEvent>();
    for (const [date, types] of Object.entries(specialDays ?? {})) {
      if (!Array.isArray(types) || types.length === 0) continue;
      const parts = date.split("-").map((p) => Number.parseInt(p, 10));
      if (parts.length !== 3 || !parts.every(Number.isFinite)) continue;
      const [y, m, d] = parts as [number, number, number];
      // Legacy: new Date(year, <1-indexed month>, day) → shifts one month forward.
      const shifted = new Date(y, m, d);
      const iso = isoOf(shifted);
      const entry: DayEvent = map.get(iso) ?? {
        colors: [],
        labels: [],
        hasFirstDay: false,
        hasLastDay: false,
      };
      for (const t of types) {
        const meta = metaByType.get(t);
        if (t === "firstDay") {
          entry.hasFirstDay = true;
          entry.labels.push(meta?.label ?? "First Day of School");
        } else if (t === "lastDay") {
          entry.hasLastDay = true;
          entry.labels.push(meta?.label ?? "Last Day of School");
        } else if (meta) {
          entry.labels.push(meta.label);
          if (
            meta.color !== "transparent" &&
            !entry.colors.includes(meta.color)
          )
            entry.colors.push(meta.color);
        }
      }
      map.set(iso, entry);
    }
    return map;
  }, [specialDays, metaByType]);

  // School-year month ordering: firstMonth..12, then 1..(firstMonth-1).
  const months = useMemo(() => {
    const ordered: { month: number; year: number }[] = [];
    for (let m = firstMonth; m <= 12; m++)
      ordered.push({ month: m, year: startYear });
    for (let m = 1; m < firstMonth; m++)
      ordered.push({ month: m, year: startYear + 1 });
    return ordered;
  }, [firstMonth, startYear]);

  return (
    <TooltipProvider delay={100}>
      {/* One month to a row, as the app reads it. This lives in a panel as
          often as on a page, and three months across 450px turned every grid
          into a column of slivers. */}
      <div className="space-y-3">
        {months.map(({ month, year }) => (
          <MonthCalendar
            key={`${year}-${month}`}
            month={month}
            year={year}
            eventsByIso={eventsByIso}
            todayIso={todayIso}
          />
        ))}
      </div>
    </TooltipProvider>
  );
}

export function LegendMarker({ entry }: { entry: CalendarLegendEntry }) {
  if (entry.shape === "circle") {
    return (
      <span className="size-5 shrink-0 rounded-full border-2 border-foreground/70" />
    );
  }
  if (entry.shape === "triangle") {
    return (
      <span
        className="size-5 shrink-0"
        style={{
          background: "currentColor",
          clipPath: "polygon(0 100%, 100% 100%, 100% 0)",
          color: "var(--color-foreground)",
        }}
      />
    );
  }
  return (
    <span
      className="size-5 shrink-0 rounded-full"
      style={{ backgroundColor: entry.color }}
    />
  );
}

function MonthCalendar({
  month,
  year,
  eventsByIso,
  todayIso,
}: {
  month: number;
  year: number;
  eventsByIso: Map<string, DayEvent>;
  todayIso: string;
}) {
  // Fixed 6-week grid starting on the Sunday of the week containing the 1st (full weeks).
  const weeks = useMemo(() => {
    const first = new Date(year, month - 1, 1);
    const offset = first.getDay(); // 0=Sun..6=Sat
    const start = new Date(year, month - 1, 1 - offset);
    const rows: Date[][] = [];
    const cursor = new Date(start);
    for (let w = 0; w < 6; w++) {
      const row: Date[] = [];
      for (let dow = 0; dow < 7; dow++) {
        row.push(new Date(cursor));
        cursor.setDate(cursor.getDate() + 1);
      }
      rows.push(row);
    }
    return rows;
  }, [month, year]);

  return (
    <div className="flex flex-col overflow-hidden rounded-control border border-border bg-card">
      <div className="px-3.5 pt-3 pb-1.5 text-sm font-bold">
        {MONTH_NAMES[month - 1]} {year}
      </div>
      <div className="grid grid-cols-7">
        {WEEKDAYS.map((w) => (
          <div
            key={w.key}
            className={`py-1 text-center text-[12px] font-bold ${
              w.weekend ? "text-muted-foreground" : "text-muted-foreground"
            }`}
          >
            {w.label}
          </div>
        ))}
      </div>
      <div className="grid flex-1 grid-cols-7">
        {weeks.flat().map((d, i) => {
          const inMonth = d.getMonth() === month - 1;
          const iso = isoOf(d);
          return (
            <DayCell
              key={`${iso}-${i}`}
              day={d.getDate()}
              inMonth={inMonth}
              weekend={d.getDay() === 0 || d.getDay() === 6}
              isToday={inMonth && iso === todayIso}
              event={inMonth ? eventsByIso.get(iso) : undefined}
            />
          );
        })}
      </div>
    </div>
  );
}

function DayCell({
  day,
  inMonth,
  weekend,
  isToday,
  event,
}: {
  day: number;
  inMonth: boolean;
  weekend: boolean;
  isToday: boolean;
  event?: DayEvent;
}) {
  const colors = event?.colors ?? [];
  const hasFill = colors.length > 0;

  // Filled circle background: solid for one colour, diagonal split for two (legacy design).
  let background: string | undefined;
  let textColor: string | undefined;
  const [first, second] = colors;
  if (first && !second) {
    background = first;
    textColor = readableText(first);
  } else if (first && second) {
    background = `linear-gradient(135deg, ${first} 50%, ${second} 50%)`;
    textColor = readableText(first);
  }

  const numberClasses = [
    "relative flex size-7 items-center justify-center rounded-full text-xs transition",
    hasFill ? "font-semibold shadow-sm" : "",
    !hasFill && event?.hasFirstDay ? "border-2 border-foreground/70" : "",
    !hasFill && !event?.hasFirstDay && inMonth
      ? "font-medium text-foreground"
      : "",
    !inMonth ? "text-muted-foreground" : "",
    isToday ? "ring-2 ring-primary/70" : "",
    event ? "cursor-default hover:scale-110" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const number = (
    <span className={numberClasses} style={{ background, color: textColor }}>
      {event?.hasLastDay ? (
        <span
          className="absolute -top-0.5 -right-0.5 size-2"
          style={{
            background: "var(--color-foreground)",
            opacity: 0.8,
            clipPath: "polygon(0 0, 100% 0, 100% 100%)",
          }}
        />
      ) : null}
      <span className="relative">{day}</span>
    </span>
  );

  return (
    <div
      className={`relative flex h-10 items-center justify-center ${
        weekend && inMonth ? "bg-muted/20" : ""
      }`}
    >
      {event && event.labels.length > 0 ? (
        <Tooltip>
          <TooltipTrigger render={number} />
          <TooltipContent>{event.labels.join(", ")}</TooltipContent>
        </Tooltip>
      ) : (
        number
      )}
    </div>
  );
}
