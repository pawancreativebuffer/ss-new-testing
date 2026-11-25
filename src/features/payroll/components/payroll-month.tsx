"use client";

/**
 * One person's payroll, month by month.
 *
 * The same month wherever payroll is read about a single person: the office
 * opens it out of a range's row, and a member of staff's own payroll *is* this.
 * Green where the hours were done, coral where they were not, and the day picked
 * from it reads underneath — the punches it held and what it paid.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, LogIn, LogOut } from "lucide-react";

import { formatCurrency } from "@/lib/format";
import { formatTimeLabel } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";

import { getPayrollDetailAction, listPayrollAction } from "../actions";
import type { PayrollItem } from "../types";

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

export function PayrollMonth({
  /** Left out for somebody reading their own — the server scopes them to it. */
  teacherId,
  timestatus,
  /** Which month to open on, as any day inside it. */
  month,
}: {
  teacherId?: number;
  timestatus: string;
  month?: string;
}) {
  const [cursor, setCursor] = useState(() => {
    const at = month ? new Date(`${month}T00:00:00`) : new Date();
    const safe = Number.isNaN(at.getTime()) ? new Date() : at;
    return new Date(safe.getFullYear(), safe.getMonth(), 1);
  });
  /*
   * Which day is open, forgotten when the question changes.
   *
   * Keyed rather than cleared in an effect: a state that is reset on the way
   * through a render is a render nobody asked for, and React says so.
   */
  const [picked, setPicked] = useState<{ key: string; day: string } | null>(
    null,
  );
  const askedFor = `${teacherId ?? "me"}|${timestatus}`;
  const openDay = picked?.key === askedFor ? picked.day : null;
  const setOpenDay = (day: string | null) =>
    setPicked(day ? { key: askedFor, day } : null);

  const from = iso(new Date(cursor.getFullYear(), cursor.getMonth(), 1));
  const to = iso(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0));

  const days = useQuery({
    queryKey: ["payroll", "month", teacherId ?? "me", from, to, timestatus],
    queryFn: () =>
      listPayrollAction({
        page: 1,
        pageSize: 200,
        from_date: from,
        to_date: to,
        timestatus,
        ...(teacherId ? { teacher_id: teacherId } : {}),
      }),
  });

  const byDay = useMemo(
    () =>
      new Map(
        (days.data?.items ?? []).map((d: PayrollItem) => [d.date_raw, d]),
      ),
    [days.data],
  );

  const openRow = openDay ? byDay.get(openDay) : null;

  const day = useQuery({
    queryKey: ["payroll", "day", openRow?.teacher_id, openDay],
    queryFn: () =>
      getPayrollDetailAction({
        teacher_id: openRow?.teacher_id,
        date: openDay,
      }),
    enabled: openDay != null && openRow != null,
  });

  const worked = [...byDay.values()].filter((d) => d.checkin).length;
  const pay = [...byDay.values()].reduce(
    (sum, d) => sum + d.today_salary + d.overtime_salary,
    0,
  );
  const shift = (by: number) => {
    setOpenDay(null);
    setCursor((c) => new Date(c.getFullYear(), c.getMonth() + by, 1));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-base font-bold">
          {cursor.toLocaleDateString("en-US", {
            month: "long",
            year: "numeric",
          })}
        </p>

        <div className="flex items-center gap-2">
          {/* The phone's two chips, counting the month on screen: the days
              with a check-in, and what that month paid. */}
          <Badge className="bg-success-soft font-semibold text-success-foreground">
            Days {worked}
          </Badge>
          <Badge className="bg-info-soft font-semibold text-info-foreground">
            Pay {formatCurrency(pay)}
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

        {days.isPending
          ? Array.from({ length: 28 }, (_, i) => (
              <Skeleton key={i} className="size-11 rounded-full" />
            ))
          : monthGrid(cursor.getFullYear(), cursor.getMonth()).map(
              (date, index) => {
                if (!date) return <div key={`blank-${index}`} />;
                const key = iso(date);
                const row = byDay.get(key);
                const wasIn = Boolean(row?.checkin);
                /* Green when the hours were done, coral when they fell short —
                   the day says which without being opened. */
                const short = wasIn && row?.timestatus !== "Completed";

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
                        !short &&
                        "border-transparent bg-success-soft text-success-foreground",
                      short &&
                        "border-transparent bg-danger-soft text-danger-foreground",
                      !wasIn &&
                        "border-dashed border-border text-muted-foreground",
                      openDay === key && "ring-2 ring-foreground/60",
                    )}
                  >
                    {date.getDate()}
                  </button>
                );
              },
            )}
      </div>

      {/* The day picked from the month, underneath it. */}
      {openDay && openRow ? (
        <div className="rounded-control border border-border p-3">
          <p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            {new Date(`${openDay}T00:00:00`).toLocaleDateString("en-US", {
              weekday: "long",
              month: "long",
              day: "numeric",
            })}
          </p>

          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <Fact label="Hours" value={openRow.totalhours || "—"} />
            <Fact label="Overtime" value={openRow.overtime || "—"} />
            <Fact
              label="Status"
              value={openRow.timestatus}
              tone={openRow.timestatus === "Completed" ? "success" : "danger"}
            />
            <Fact
              label="Day pay"
              value={formatCurrency(openRow.today_salary)}
            />
            <Fact
              label="Overtime pay"
              value={formatCurrency(openRow.overtime_salary)}
            />
            <Fact
              label="Total pay"
              value={formatCurrency(
                openRow.today_salary + openRow.overtime_salary,
              )}
            />
          </div>

          <p className="mt-4 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            Check-ins
          </p>
          {day.isPending ? (
            <Skeleton className="mt-2 h-12 w-full" />
          ) : (day.data ?? []).length === 0 ? (
            <p className="mt-1 text-sm text-muted-foreground">
              Nothing was recorded on this day.
            </p>
          ) : (
            <ol className="mt-2 space-y-2">
              {(day.data ?? []).map((punch, index) => (
                <li
                  key={punch.id}
                  className="flex flex-wrap items-center gap-4 rounded-control bg-muted/40 px-3 py-2"
                >
                  <span className="text-[11px] font-bold text-muted-foreground">
                    {index + 1}
                  </span>
                  <span className="flex items-center gap-1.5 text-sm font-medium">
                    <LogIn className="size-3.5 text-success-foreground" />
                    {formatTimeLabel(punch.checkin) ?? "—"}
                  </span>
                  <span className="flex items-center gap-1.5 text-sm font-medium">
                    <LogOut className="size-3.5 text-muted-foreground" />
                    {formatTimeLabel(punch.checkout) ?? "—"}
                  </span>
                  <span className="ml-auto text-xs font-semibold text-muted-foreground">
                    {punch.totalhours}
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

function Fact({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "success" | "danger";
}) {
  return (
    <div className="rounded-control bg-muted/40 px-3 py-2">
      <p className="text-[11px] font-semibold text-muted-foreground uppercase">
        {label}
      </p>
      <p
        className={cn(
          "text-sm font-semibold",
          tone === "success" && "text-success-foreground",
          tone === "danger" && "text-destructive",
        )}
      >
        {value}
      </p>
    </div>
  );
}
