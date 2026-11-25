"use client";

/**
 * A warning when the school year is not set up for today.
 *
 * Every quarter figure, the overview and the quarter lock are read through the
 * years written under Goal Setup. A September with no year written down does
 * not fail loudly — the numbers just fall into "All" — so it is said out loud
 * here, and early: a month before the last quarter ends.
 */
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";

import { ROUTES } from "@/config/routes";

import { goalOptionsAction } from "../actions";

const WARN_DAYS_AHEAD = 30;

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${`${now.getMonth() + 1}`.padStart(2, "0")}-${`${now.getDate()}`.padStart(2, "0")}`;
}

function addDaysIso(iso: string, days: number): string {
  const at = new Date(`${iso}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

/** `YYYY-MM-DD` → `Jun 12, 2027`. */
function longDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function YearSetupNotice() {
  const { data } = useQuery({
    queryKey: ["goal-options"],
    queryFn: goalOptionsAction,
  });
  if (!data || "error" in data) return null;

  const today = todayIso();
  const quarters = data.years.flatMap((year) =>
    year.quarters.map((quarter) => ({ ...quarter, year })),
  );
  const current = quarters.find(
    (q) => q.start_date <= today && q.end_date >= today,
  );
  const lastEnd = quarters.reduce<string | null>(
    (last, q) => (last === null || q.end_date > last ? q.end_date : last),
    null,
  );
  const defaultYear = data.years.find((year) => year.is_default);

  let message: string | null = null;
  if (data.years.length === 0) {
    message =
      "No school year is set up yet, so goals cannot be read by quarter.";
  } else if (!current && (lastEnd === null || lastEnd < today)) {
    message = `Today is after the last quarter on file${lastEnd ? ` (it ended ${longDate(lastEnd)})` : ""}. Add the new school year so this year's work is read in its own quarters.`;
  } else if (current && defaultYear && current.year.id !== defaultYear.id) {
    message = `Today is in ${current.year.name}, but ${defaultYear.name} is still the default year. Make ${current.year.name} the default.`;
  } else if (
    lastEnd &&
    lastEnd >= today &&
    lastEnd <= addDaysIso(today, WARN_DAYS_AHEAD)
  ) {
    message = `The last quarter on file ends ${longDate(lastEnd)}. Set up next school year before then.`;
  }
  if (!message) return null;

  return (
    <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      {message}{" "}
      <Link
        href={ROUTES.schoolAdmin.goalSetup}
        className="font-medium underline underline-offset-2"
      >
        Goal Setup → School years
      </Link>
    </p>
  );
}
