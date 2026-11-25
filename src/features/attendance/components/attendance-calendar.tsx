"use client";

/**
 * One child's month, read as a month.
 *
 * The monthly view used to be the daily list with a longer date range: a row
 * per child carrying counts and a total, which answers "how many" and never
 * "which days". The question actually asked of it is the other one — the day a
 * child was missing, the morning they came late, what the family said when they
 * dropped them off — so the month is drawn as a month: a square per day, green
 * for a day they were here and coral for a day they were not.
 *
 * Picking a day opens it: the times, who handed the child over and who took
 * them home, the signatures, and the answers given that morning.
 */
import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";

import { ATTENDANCE_STATUS } from "@/config/constants";
import { formatTimeLabel } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

import {
  listStudentAttendanceAction,
  studentDayAction,
  studentMonthAction,
} from "../actions";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** `YYYY-MM-DD` for a date, read in the browser's own calendar terms. */
/**
 * A time, read as a clock.
 *
 * A server that still answers with the stamp it stores — "2026-09-08 10:12:23"
 * — is showing the date the reader already chose plus seconds nobody asked
 * for. Whatever arrives, what is shown is the hour and the minute.
 */
function clockOf(value: string | null | undefined): string | null {
  if (!value) return null;
  const stamp = /^\d{4}-\d{2}-\d{2}[ T](\d{2}):(\d{2})/.exec(value);
  if (!stamp) return formatTimeLabel(value);
  const hour = Number(stamp[1]);
  const minute = stamp[2] ?? "00";
  const suffix = hour < 12 ? "AM" : "PM";
  return `${hour % 12 || 12}:${minute} ${suffix}`;
}

function iso(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Every day of the month, with the blanks that line Monday up under "Mon". */
function monthGrid(year: number, month: number): (Date | null)[] {
  const first = new Date(year, month, 1);
  const days = new Date(year, month + 1, 0).getDate();
  // getDay(): 0 = Sunday. The week here starts on Monday, as the school's does.
  const lead = (first.getDay() + 6) % 7;
  return [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: days }, (_, i) => new Date(year, month, i + 1)),
  ];
}

interface DayRow {
  date: string | null;
  status: number | null;
  intime: string | null;
  outtime: string | null;
}

export function AttendanceCalendar({
  tabs,
  isOffice = true,
}: {
  tabs?: ReactNode;
  isOffice?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [kidId, setKidId] = useState<number | null>(null);
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [openDay, setOpenDay] = useState<string | null>(null);

  /* The children this person may look at — the office's whole school, or a
     teacher's own rooms; the server decides which, not this. */
  const students = useQuery({
    queryKey: ["attendance", "calendar", "students", search],
    queryFn: () =>
      listStudentAttendanceAction({
        page: 1,
        pageSize: 100,
        search: search.trim() || undefined,
        date: iso(new Date()),
      }),
  });
  const roster = students.data?.items ?? [];
  /* Nobody picked yet: the first child on the list is the one shown, worked out
     while rendering rather than written back into state. */
  const shownKidId = kidId ?? roster[0]?.kid_id ?? null;

  const from = iso(cursor);
  const to = iso(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0));

  const month = useQuery({
    queryKey: ["attendance", "calendar", shownKidId, from, to],
    queryFn: () => studentMonthAction(shownKidId as number, from, to),
    enabled: shownKidId != null,
  });

  /* Two rows for one day is ordinary in this data — one carries the morning,
     the other the afternoon — so a day is what its rows say together. */
  const byDay = useMemo(() => {
    const map = new Map<string, DayRow>();
    for (const row of (month.data ?? []) as DayRow[]) {
      if (!row.date) continue;
      const current = map.get(row.date);
      map.set(row.date, {
        date: row.date,
        status:
          row.status === ATTENDANCE_STATUS.PRESENT
            ? ATTENDANCE_STATUS.PRESENT
            : (current?.status ?? row.status),
        intime: current?.intime ?? row.intime,
        outtime: row.outtime ?? current?.outtime ?? null,
      });
    }
    return map;
  }, [month.data]);

  const day = useQuery({
    queryKey: ["attendance", "calendar", "day", shownKidId, openDay],
    queryFn: () => studentDayAction(shownKidId as number, openDay as string),
    enabled: shownKidId != null && openDay != null,
  });

  const chosen = roster.find((s) => s.kid_id === shownKidId) ?? null;
  const monthLabel = cursor.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
  const shift = (by: number) =>
    setCursor((c) => new Date(c.getFullYear(), c.getMonth() + by, 1));

  const present = [...byDay.values()].filter(
    (d) => d.status === ATTENDANCE_STATUS.PRESENT || d.intime,
  ).length;
  const absent = [...byDay.values()].filter(
    (d) => d.status === ATTENDANCE_STATUS.ABSENT && !d.intime,
  ).length;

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
              for a particular child and types the first letters of their name. */}
        <div className="space-y-2">
          <div className="relative">
            <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search students"
              className="pl-9"
            />
          </div>

          <div className="max-h-[420px] overflow-y-auto rounded-control border border-border">
            {students.isPending ? (
              <div className="space-y-2 p-3">
                <Skeleton className="h-5 w-full" />
                <Skeleton className="h-5 w-2/3" />
              </div>
            ) : roster.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                Nobody by that name.
              </p>
            ) : (
              roster.map((student) => (
                <button
                  key={student.kid_id}
                  type="button"
                  onClick={() => {
                    setKidId(student.kid_id);
                    setOpenDay(null);
                  }}
                  className={cn(
                    "block w-full px-3 py-2 text-left text-sm hover:bg-muted/50",
                    student.kid_id === shownKidId && "bg-muted font-semibold",
                  )}
                >
                  <span className="block truncate">
                    {student.name ?? "Student"}
                  </span>
                  {isOffice && student.room ? (
                    <span className="block truncate text-[12px] text-muted-foreground">
                      {student.room}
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
                {chosen?.name ?? "Choose a student"}
              </p>
              <p className="text-[12px] text-muted-foreground">{monthLabel}</p>
            </div>
            <div className="flex items-center gap-2">
              <Badge className="bg-success-soft font-semibold text-success-foreground">
                Present {present}
              </Badge>
              <Badge className="bg-danger-soft font-semibold text-danger-foreground">
                Absent {absent}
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
                const wasIn =
                  row?.status === ATTENDANCE_STATUS.PRESENT || !!row?.intime;
                const wasOut =
                  !wasIn && row?.status === ATTENDANCE_STATUS.ABSENT;

                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setOpenDay(row ? key : null)}
                    disabled={!row}
                    aria-label={`${key}${wasIn ? " — present" : wasOut ? " — absent" : ""}`}
                    className={cn(
                      "flex size-11 items-center justify-center rounded-full border text-sm font-semibold transition-colors",
                      wasIn &&
                        "border-transparent bg-success-soft text-success-foreground",
                      wasOut &&
                        "border-transparent bg-danger-soft text-danger-foreground",
                      !row &&
                        "border-dashed border-border text-muted-foreground",
                      openDay === key && "ring-2 ring-ring/60",
                    )}
                  >
                    {date.getDate()}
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
              </p>

              {day.isPending ? (
                <Skeleton className="mt-2 h-16 w-full" />
              ) : !day.data ? (
                <p className="mt-1 text-sm text-muted-foreground">
                  Nothing was recorded on this day.
                </p>
              ) : (
                <div className="mt-2 space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Fact
                      label="Dropped off"
                      value={
                        day.data.intime
                          ? `${clockOf(day.data.intime)}${day.data.droped_by_name ? ` · ${day.data.droped_by_name}` : ""}`
                          : "—"
                      }
                    />
                    <Fact
                      label="Picked up"
                      value={
                        day.data.outtime
                          ? `${clockOf(day.data.outtime)}${day.data.picked_by_name ? ` · ${day.data.picked_by_name}` : ""}`
                          : "—"
                      }
                    />
                  </div>

                  {day.data.answers.length > 0 ? (
                    <div>
                      <p className="text-[12px] font-semibold text-muted-foreground uppercase">
                        That morning&apos;s answers
                      </p>
                      <dl className="mt-1 space-y-1">
                        {day.data.answers.map((answer, index) => (
                          <div
                            key={`${answer.question}-${index}`}
                            className="flex items-start justify-between gap-4 border-t border-border py-1.5 first:border-t-0"
                          >
                            <dt className="text-[13px] text-muted-foreground">
                              {answer.question ?? "Question"}
                            </dt>
                            <dd className="text-right text-[13px] font-medium">
                              {answer.answer ?? "—"}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  ) : (
                    <p className="text-[12px] text-muted-foreground">
                      No questions were answered with this drop-off.
                    </p>
                  )}
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-control bg-muted/40 px-3 py-2">
      <p className="text-[11px] font-semibold text-muted-foreground uppercase">
        {label}
      </p>
      <p className="text-sm font-medium">{value}</p>
    </div>
  );
}
