"use client";

/**
 * One member of staff's month, read as a month.
 *
 * The same shape the children's calendar has, and deliberately so: the office
 * reads both in the same morning and should not have to learn two screens. What
 * differs is what a square can mean. A child's day is a drop-off and a pick-up;
 * a member of staff signs in and out as often as the day asks for it, so a
 * square counts sessions and opening one lists every arrival and departure it
 * held, in the order they happened.
 */
import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, LogIn, LogOut, Search } from "lucide-react";

import { formatTimeLabel } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

import {
  listStaffDayAction,
  staffDayAction,
  staffMonthAction,
} from "../actions";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** `YYYY-MM-DD` for a date, read in the browser's own calendar terms. */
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

/** Hours and minutes, said the way a timesheet says them. */
function spanLabel(minutes: number): string {
  if (minutes <= 0) return "—";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest}m`;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

export function StaffAttendanceCalendar({ tabs }: { tabs?: ReactNode }) {
  const [search, setSearch] = useState("");
  const [teacherId, setTeacherId] = useState<number | null>(null);
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [openDay, setOpenDay] = useState<string | null>(null);

  const staff = useQuery({
    queryKey: ["attendance", "staff", "roster", search],
    queryFn: () =>
      listStaffDayAction({
        page: 1,
        pageSize: 200,
        search: search.trim() || undefined,
        date: iso(new Date()),
      }),
  });
  const roster = staff.data?.items ?? [];
  /* Nobody picked yet: the first name on the list is the one shown, worked out
     while rendering rather than written back into state. */
  const shownId = teacherId ?? roster[0]?.teacher_id ?? null;

  const from = iso(cursor);
  const to = iso(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0));

  const month = useQuery({
    queryKey: ["attendance", "staff", "month", shownId, from, to],
    queryFn: () => staffMonthAction(shownId as number, from, to),
    enabled: shownId != null,
  });

  const byDay = useMemo(
    () => new Map((month.data ?? []).map((day) => [day.date, day])),
    [month.data],
  );

  const day = useQuery({
    queryKey: ["attendance", "staff", "day", shownId, openDay],
    queryFn: () => staffDayAction(shownId as number, openDay as string),
    enabled: shownId != null && openDay != null,
  });

  const chosen = roster.find((s) => s.teacher_id === shownId) ?? null;
  const monthLabel = cursor.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
  const shift = (by: number) =>
    setCursor((c) => new Date(c.getFullYear(), c.getMonth() + by, 1));

  const worked = byDay.size;
  const checkIns = [...byDay.values()].reduce((n, d) => n + d.sessions, 0);

  /*
   * The days they were not in — counted the way the squares are coloured.
   *
   * A weekend is not a day anybody was absent from, and neither is a day that
   * has not happened yet, so only the weekdays already gone and with nothing on
   * them count. It is the same answer the children's calendar gives, which is
   * the point: the office reads both in the same morning.
   */
  const absent = useMemo(() => {
    const today = iso(new Date());
    return monthGrid(cursor.getFullYear(), cursor.getMonth()).filter((date) => {
      if (!date) return false;
      const key = iso(date);
      if (key > today) return false;
      const weekday = date.getDay();
      if (weekday === 0 || weekday === 6) return false;
      return !byDay.has(key);
    }).length;
  }, [byDay, cursor]);

  return (
    /* The table's own shell, not a Card: the two views sit one tab apart, and
       a different padding and a different radius on the way in made the whole
       page jump. */
    <div className="space-y-5 rounded-card-lg border border-border/70 bg-card p-4 shadow-card sm:p-5">
      {/* The same toolbar shell the tables use, so the three tabs keep their
            size and their place when the view changes under them — they used to
            grow by six points on the way into this one. */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between [&_button]:h-10 [&_input]:h-10">
        <div className="flex flex-1 flex-wrap items-center gap-3">{tabs}</div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        {/* Who — a list rather than a dropdown: the office is usually looking
              for one person and types the first letters of their name. */}
        <div className="space-y-2">
          <div className="relative">
            <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search staff"
              className="pl-9"
            />
          </div>

          <div className="max-h-[420px] overflow-y-auto rounded-control border border-border">
            {staff.isPending ? (
              <div className="space-y-2 p-3">
                <Skeleton className="h-5 w-full" />
                <Skeleton className="h-5 w-2/3" />
              </div>
            ) : roster.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                Nobody by that name.
              </p>
            ) : (
              roster.map((person) => (
                <button
                  key={person.teacher_id}
                  type="button"
                  onClick={() => {
                    setTeacherId(person.teacher_id);
                    setOpenDay(null);
                  }}
                  className={cn(
                    "block w-full px-3 py-2 text-left text-sm hover:bg-muted/50",
                    person.teacher_id === shownId && "bg-muted font-semibold",
                  )}
                >
                  <span className="block truncate">
                    {person.name ?? "Staff"}
                  </span>
                  {person.designation ? (
                    <span className="block truncate text-[12px] text-muted-foreground">
                      {person.designation}
                    </span>
                  ) : null}
                </button>
              ))
            )}
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-base font-bold">
                {chosen?.name ?? "Choose a member of staff"}
              </p>
              <p className="text-[12px] text-muted-foreground">{monthLabel}</p>
            </div>
            <div className="flex items-center gap-2">
              {/* The children's two counts, and the one that belongs to
                    staff alone: a day here can hold several check-ins. */}
              <Badge className="bg-success-soft font-semibold text-success-foreground">
                Present {worked}
              </Badge>
              <Badge className="bg-danger-soft font-semibold text-danger-foreground">
                Absent {absent}
              </Badge>
              <Badge className="bg-warning-soft font-semibold text-warning-foreground">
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

            {monthGrid(cursor.getFullYear(), cursor.getMonth()).map(
              (date, index) => {
                if (!date) return <div key={`blank-${index}`} />;
                const key = iso(date);
                const row = byDay.get(key);
                /* A weekday already gone with nothing on it is a day they
                     were not in; a weekend is simply not a working day. */
                const weekday = date.getDay();
                const wasOut =
                  !row &&
                  weekday !== 0 &&
                  weekday !== 6 &&
                  key <= iso(new Date());

                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setOpenDay(row ? key : null)}
                    disabled={!row}
                    aria-label={`${key}${row ? ` — ${row.sessions} check-in${row.sessions === 1 ? "" : "s"}` : ""}`}
                    className={cn(
                      "flex size-11 flex-col items-center justify-center rounded-full border text-sm font-semibold transition-colors",
                      row &&
                        "border-transparent bg-success-soft text-success-foreground",
                      wasOut &&
                        "border-transparent bg-danger-soft text-danger-foreground",
                      !row &&
                        !wasOut &&
                        "border-dashed border-border text-muted-foreground",
                      openDay === key && "ring-2 ring-ring/60",
                    )}
                  >
                    {date.getDate()}
                    {/* More than once in a day is the thing a staff calendar
                          has to be able to say at a glance. */}
                    {row && row.sessions > 1 ? (
                      <span className="text-[10px] font-bold">
                        ×{row.sessions}
                      </span>
                    ) : null}
                  </button>
                );
              },
            )}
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
                {byDay.get(openDay)
                  ? ` · ${spanLabel(byDay.get(openDay)?.minutes ?? 0)}`
                  : ""}
              </p>

              {day.isPending ? (
                <Skeleton className="mt-2 h-16 w-full" />
              ) : (day.data ?? []).length === 0 ? (
                <p className="mt-1 text-sm text-muted-foreground">
                  Nothing was recorded on this day.
                </p>
              ) : (
                <ol className="mt-2 space-y-2">
                  {(day.data ?? []).map((session, index) => (
                    <li
                      key={session.attendance_id}
                      className="flex flex-wrap items-center gap-3 rounded-control bg-muted/40 px-3 py-2"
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
                        {/* An open session is somebody still in the building,
                              not a missing record. */}
                        {formatTimeLabel(session.outtime) ?? "Still in"}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
