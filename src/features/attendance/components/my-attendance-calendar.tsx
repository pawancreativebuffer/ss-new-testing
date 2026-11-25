"use client";

/**
 * A member of staff's own attendance, read as a month.
 *
 * It was a table of sessions, newest first, which reads as a receipt rather
 * than a record: the question asked of it is "which days was I in?", and a list
 * answers that only by being counted. The phone has shown it as a month for a
 * while; this is the same page, so the two never disagree.
 *
 * A day opens because a day is not one session — staff sign in and out as often
 * as the day asks for it, and only the day itself can show how many times.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, LogIn, LogOut } from "lucide-react";

import { formatTimeLabel } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

import { myStaffDayAction, myStaffMonthAction } from "../actions";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function iso(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Every day of the month, with the blanks that line Monday up under "Mon". */
function monthGrid(year: number, month: number): (Date | null)[] {
  const first = new Date(year, month, 1);
  const days = new Date(year, month + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7;
  return [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: days }, (_, i) => new Date(year, month, i + 1)),
  ];
}

/** Saturday and Sunday are nobody's working day. */
function isWeekend(date: Date): boolean {
  const day = date.getDay();
  return day === 0 || day === 6;
}

export function MyAttendanceCalendar() {
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [openDay, setOpenDay] = useState<string | null>(null);

  const from = iso(new Date(cursor.getFullYear(), cursor.getMonth(), 1));
  const to = iso(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0));

  const month = useQuery({
    queryKey: ["attendance", "my-month", from, to],
    queryFn: () => myStaffMonthAction(from, to),
  });

  const day = useQuery({
    queryKey: ["attendance", "my-day", openDay],
    queryFn: () => myStaffDayAction(openDay as string),
    enabled: openDay != null,
  });

  const byDay = useMemo(
    () => new Map((month.data ?? []).map((d) => [d.date, d])),
    [month.data],
  );

  const grid = monthGrid(cursor.getFullYear(), cursor.getMonth());
  const today = iso(new Date());

  const present = byDay.size;
  const checkIns = [...byDay.values()].reduce((n, d) => n + d.sessions, 0);
  /* A working day already gone with nothing on it. Weekends are not working
     days, and a day that has not happened cannot be missed. */
  const absent = grid.filter((date) => {
    if (!date) return false;
    const key = iso(date);
    return key <= today && !isWeekend(date) && !byDay.has(key);
  }).length;

  const shift = (by: number) => {
    setOpenDay(null);
    setCursor((c) => new Date(c.getFullYear(), c.getMonth() + by, 1));
  };

  return (
    <div className="space-y-5 rounded-card-lg border border-border/70 bg-card p-4 shadow-card sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-base font-bold">
            {cursor.toLocaleDateString("en-US", {
              month: "long",
              year: "numeric",
            })}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge className="bg-success-soft font-semibold text-success-foreground">
            Present {present}
          </Badge>
          <Badge className="bg-danger-soft font-semibold text-danger-foreground">
            Absent {absent}
          </Badge>
          <Badge className="bg-info-soft font-semibold text-info-foreground">
            Check-ins {checkIns}
          </Badge>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => shift(-1)}
              aria-label="Previous month"
              className="rounded-control border border-border p-1.5 text-muted-foreground hover:bg-muted"
            >
              <ChevronLeft className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => shift(1)}
              aria-label="Next month"
              className="rounded-control border border-border p-1.5 text-muted-foreground hover:bg-muted"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-7 justify-items-center gap-1.5">
        {WEEKDAYS.map((name) => (
          <div
            key={name}
            className="w-11 pb-1 text-center text-[11px] font-semibold text-muted-foreground"
          >
            {name}
          </div>
        ))}

        {month.isPending
          ? Array.from({ length: 28 }, (_, i) => (
              <Skeleton key={i} className="size-11 rounded-full" />
            ))
          : grid.map((date, index) => {
              if (!date) return <div key={`blank-${index}`} />;
              const key = iso(date);
              const row = byDay.get(key);
              const wasIn = Boolean(row);
              const wasOut = !wasIn && !isWeekend(date) && key <= today;

              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setOpenDay(wasIn ? key : null)}
                  disabled={!wasIn}
                  aria-label={`${key}${wasIn ? " — worked" : ""}`}
                  className={cn(
                    "flex size-11 items-center justify-center rounded-full border text-sm font-semibold transition-colors",
                    wasIn &&
                      "border-transparent bg-success-soft text-success-foreground",
                    wasOut &&
                      "border-transparent bg-danger-soft text-danger-foreground",
                    !wasIn &&
                      !wasOut &&
                      "border-dashed border-border text-muted-foreground",
                    openDay === key && "ring-2 ring-foreground/60",
                  )}
                >
                  {date.getDate()}
                </button>
              );
            })}
      </div>

      {/* The day itself, under the month it was picked from. */}
      {openDay ? (
        <div className="rounded-control border border-border p-3">
          <p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            {new Date(`${openDay}T00:00:00`).toLocaleDateString("en-US", {
              weekday: "long",
              month: "long",
              day: "numeric",
            })}
          </p>

          {day.isPending ? (
            <Skeleton className="mt-2 h-12 w-full" />
          ) : (day.data ?? []).length === 0 ? (
            <p className="mt-1 text-sm text-muted-foreground">
              Nothing was recorded on this day.
            </p>
          ) : (
            <ol className="mt-2 space-y-2">
              {(day.data ?? []).map((session, index) => (
                <li
                  key={session.attendance_id}
                  className="flex flex-wrap items-center gap-4 rounded-control bg-muted/40 px-3 py-2"
                >
                  <span className="text-[11px] font-bold text-muted-foreground">
                    {index + 1}
                  </span>
                  <span className="flex items-center gap-1.5 text-sm font-medium">
                    <LogIn className="size-3.5 text-success-foreground" />
                    {formatTimeLabel(session.intime) ?? "—"}
                  </span>
                  <span className="ml-auto flex items-center gap-1.5 text-sm font-medium">
                    <LogOut className="size-3.5 text-muted-foreground" />
                    {/* An open session is somebody still in the building. */}
                    {formatTimeLabel(session.outtime) ?? "Still in"}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      ) : null}
    </div>
  );
}
