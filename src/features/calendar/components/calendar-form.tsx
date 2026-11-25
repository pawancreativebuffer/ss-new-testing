"use client";

/**
 * A school calendar, written the way the app writes one.
 *
 * Creating asks two things: what the year is called and the day it starts.
 * Editing is the year as a list — what is marked, what it is marked with —
 * because the alternative is hunting through twelve month grids for the day you
 * meant. Everything is a draft until Save, which writes the calendar once.
 *
 * The first day of school cannot be moved once the calendar exists: it decides
 * which twelve months the calendar covers, so moving it would carry every
 * marked day into a different month.
 */
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { ROUTES } from "@/config/routes";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCloseAfterSave } from "@/shared/ui/route-drawer";
import {
  isoToStoredKey,
  storedKeyToIso,
} from "@/features/calendar/lib/stored-date";

import {
  createCalendarAction,
  legendEntriesAction,
  updateCalendarAction,
} from "../actions";
import {
  calendarProblems,
  FIRST_DAY,
  LAST_DAY,
  markOnlyOn,
} from "../lib/calendar-rules";
import type { CalendarDetail } from "../types";
import { LegendMarker } from "./calendar-year-grid";

/** One day of the year, and everything marked on it. */
interface MarkedDay {
  date: string;
  types: string[];
}

export function CalendarForm({
  mode,
  initial = null,
}: {
  mode: "create" | "edit";
  initial?: CalendarDetail | null;
}) {
  const router = useRouter();
  const closeAfterSave = useCloseAfterSave();
  const queryClient = useQueryClient();
  const [isPending, start] = useTransition();
  const isEdit = mode === "edit";

  const [title, setTitle] = useState(initial?.title ?? "");
  const [firstDay, setFirstDay] = useState(initial?.first_day_of_school ?? "");
  /*
   * Read in the calendar's own dialect, held here as real dates.
   *
   * Marked days are stored with a zero-indexed month — see `stored-date` — and
   * this form was the one place that did not know it. It listed a day in May
   * under April, and wrote a day picked in September as October, which on the
   * grid is exactly what "it did not save" looks like.
   */
  const [days, setDays] = useState<MarkedDay[]>(
    (initial?.special_days ?? [])
      .map((d) => ({
        date: storedKeyToIso(d.date) ?? d.date,
        types: [...d.types],
      }))
      .sort((a, b) => a.date.localeCompare(b.date)),
  );
  /** The day whose markings are open — the picked date, or one from the list. */
  const [openDate, setOpenDate] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  /* The fixed markers and the school's own, exactly as the calendar draws
     them — a day can be marked with anything the key shows. */
  const { data: legend = [] } = useQuery({
    queryKey: ["calendar", "legend", "entries"],
    queryFn: () => legendEntriesAction(),
  });

  const labelFor = (type: string) =>
    legend.find((l) => l.type === type)?.label ?? type;

  const sorted = useMemo(
    () => [...days].sort((a, b) => a.date.localeCompare(b.date)),
    [days],
  );

  /** A day carries several markings at once, so this is never a single choice. */
  const toggle = (date: string, type: string) =>
    setDays((current) => {
      const existing = current.find((d) => d.date === date);
      const already = existing?.types.includes(type) ?? false;

      /*
       * The first and last day of school move; they do not accumulate.
       *
       * A year has one of each, and they are ticked off the same legend as
       * every other kind of day — so nothing stopped four days being marked as
       * the first day of school, and the grid then drew a ring around all four.
       * Choosing one somewhere is choosing it *instead*.
       */
      if (!already && (type === FIRST_DAY || type === LAST_DAY)) {
        return markOnlyOn(current, date, type);
      }

      if (!existing) return [...current, { date, types: [type] }];
      const types = already
        ? existing.types.filter((t) => t !== type)
        : [...existing.types, type];
      /* A day with nothing left on it is not a marked day. */
      return types.length === 0
        ? current.filter((d) => d.date !== date)
        : current.map((d) => (d.date === date ? { ...d, types } : d));
    });

  /*
   * What this calendar cannot say, checked as it is built.
   *
   * Said here rather than only on save: a day marked outside the school year is
   * saved perfectly well and then never drawn, so the moment to mention it is
   * while the person is still looking at the day they picked.
   */
  const problems = useMemo(
    () => calendarProblems(sorted, initial?.session ?? "", firstDay),
    [sorted, initial?.session, firstDay],
  );

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError("Title is required.");
      return;
    }
    if (!isEdit && !firstDay) {
      setError("The first day of school is required.");
      return;
    }
    if (problems.length > 0) {
      setError(problems[0] ?? null);
      return;
    }
    setError(null);

    const payload = {
      ...(isEdit ? { id: initial?.id } : {}),
      title,
      // Session isn't shown on this screen — preserve the stored value.
      session: initial?.session ?? null,
      first_day_of_school: firstDay || null,
      /* Written back the way the rest of the system reads them. */
      special_days: sorted
        .filter((d) => d.types.length > 0)
        .map((d) => ({
          date: isoToStoredKey(d.date) ?? d.date,
          types: d.types,
        })),
    };
    start(async () => {
      const res = isEdit
        ? await updateCalendarAction(payload)
        : await createCalendarAction(payload);
      if (res.ok) {
        toast.success(isEdit ? "Calendar updated." : "Calendar created.");
        /* Fire and forget: awaiting every query in the cache holds the
           panel open until the slowest of them answers. */
        void queryClient.invalidateQueries();
        closeAfterSave(ROUTES.schoolAdmin.calendar);
      } else {
        setError(res.error);
        toast.error(res.error);
      }
    });
  };

  /** What can be marked on a day, as a list of checkboxes. */
  const types = (date: string, selected: string[]) => (
    <ul className="space-y-2 border-t border-border bg-muted/40 px-3 py-3">
      {legend.map((entry, i) => {
        const on = selected.includes(entry.type);
        return (
          <li key={`${entry.type}-${i}`}>
            <button
              type="button"
              onClick={() => toggle(date, entry.type)}
              aria-pressed={on}
              className={cn(
                "flex w-full items-center gap-3 rounded-control px-3.5 py-2.5 text-left transition-colors",
                on ? "bg-danger-soft" : "bg-card hover:bg-muted",
              )}
            >
              {/* The same shape the key and the grid use for this marking. */}
              <LegendMarker entry={entry} />
              <span className="flex-1 text-[14px] font-bold">
                {entry.label}
              </span>
              {on ? <Check className="size-4 text-danger-foreground" /> : null}
            </button>
          </li>
        );
      })}
    </ul>
  );

  const pending =
    openDate && !days.some((d) => d.date === openDate) ? openDate : null;

  return (
    <form
      onSubmit={submit}
      /* Nothing in the form is squeezed; the panel scrolls. */
      className="flex flex-1 flex-col gap-5 [&>*]:shrink-0"
    >
      <div className="space-y-1.5">
        <Label htmlFor="cal-title">
          Title <span className="text-destructive">*</span>
        </Label>
        <Input
          id="cal-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="2026–2027 school year"
        />
      </div>

      {isEdit ? (
        <p className="text-xs leading-5 text-muted-foreground">
          School year begins{" "}
          {initial?.first_day_of_school
            ? formatDate(initial.first_day_of_school)
            : "—"}
          . That date sets the twelve months this calendar covers and cannot be
          moved.
        </p>
      ) : (
        <div className="space-y-1.5">
          <Label htmlFor="cal-firstday">
            First day of school <span className="text-destructive">*</span>
          </Label>
          <Input
            id="cal-firstday"
            type="date"
            value={firstDay}
            onChange={(e) => setFirstDay(e.target.value)}
          />
        </div>
      )}

      {isEdit ? (
        <>
          <div className="space-y-1.5">
            <Label htmlFor="cal-eventdate">Add a date</Label>
            <Input
              id="cal-eventdate"
              type="date"
              value=""
              onChange={(e) => {
                if (e.target.value) setOpenDate(e.target.value);
              }}
            />
          </div>

          <section className="space-y-2">
            <p className="text-[12px] font-bold tracking-wide text-muted-foreground uppercase">
              Marked days · {sorted.length}
            </p>

            {/*
              The date just picked, at the top.

              It carries nothing yet — it joins the list proper once something
              is marked on it — and it is the one thing being worked on. Sorted
              in by date it landed wherever its month fell, which on a calendar
              holding a year was usually below the fold: a date was picked and
              nothing appeared to happen.
            */}
            {pending ? (
              <div className="overflow-hidden rounded-control border border-border">
                <div className="px-3.5 py-3">
                  <span className="block text-[14px] font-bold">
                    {formatDate(pending)}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Choose what happens on this day
                  </span>
                </div>
                {types(pending, [])}
              </div>
            ) : null}

            {sorted.length === 0 && !pending ? (
              <p className="text-xs text-muted-foreground">
                Nothing is marked on this calendar yet.
              </p>
            ) : null}

            {sorted.map((day) => {
              const isOpen = openDate === day.date;
              return (
                <div
                  key={day.date}
                  className="overflow-hidden rounded-control border border-border"
                >
                  <div className="flex items-center gap-2 px-3.5 py-3">
                    <button
                      type="button"
                      onClick={() => setOpenDate(isOpen ? null : day.date)}
                      aria-expanded={isOpen}
                      className="min-w-0 flex-1 text-left"
                    >
                      <span className="block text-[14px] font-bold">
                        {formatDate(day.date)}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                        {day.types.map(labelFor).join(", ")}
                      </span>
                    </button>
                    <ChevronDown
                      className={cn(
                        "size-4 shrink-0 text-muted-foreground transition-transform",
                        isOpen && "rotate-180",
                      )}
                    />
                    <Button
                      type="button"
                      variant="soft-danger"
                      size="icon"
                      className="size-8 shrink-0 rounded-chip"
                      title="Clear this day"
                      aria-label={`Clear ${formatDate(day.date)}`}
                      onClick={() => {
                        setDays((c) => c.filter((d) => d.date !== day.date));
                        if (isOpen) setOpenDate(null);
                      }}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                  {isOpen ? types(day.date, day.types) : null}
                </div>
              );
            })}
          </section>
        </>
      ) : null}

      {/*
        Said while the day is still on screen, not held back until Save.
        A day marked outside the school year saves without complaint and is
        then never drawn, so the only moment it can be explained is this one.
      */}
      {problems.length > 0 ? (
        <ul className="space-y-1 rounded-control border border-destructive/40 bg-destructive/5 px-3 py-2">
          {problems.map((problem) => (
            <li key={problem} className="text-xs text-destructive">
              {problem}
            </li>
          ))}
        </ul>
      ) : null}

      {error && !problems.includes(error) ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : null}

      {/* At the bottom of the panel while the form is short; once it is long
          enough to scroll they travel with it. */}
      <div className="mt-auto flex items-center justify-end gap-2 border-t border-border pt-4">
        <Button
          type="button"
          variant="outline"
          onClick={() => router.back()}
          disabled={isPending}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={isPending}>
          {isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
          {isEdit ? "Save calendar" : "Create calendar"}
        </Button>
      </div>
    </form>
  );
}
