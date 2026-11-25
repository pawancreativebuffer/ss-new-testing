/**
 * Time-of-day helpers for the legacy `@db.Time` columns (e.g. `shifts.start_time`).
 * Prisma reads a MySQL/MariaDB `TIME` column as a `Date` anchored at 1970-01-01 **UTC**,
 * so parsing/formatting goes through UTC to round-trip without timezone drift.
 *
 * Accepts both the legacy web format `"h:mm A"` (e.g. `"08:00 AM"`, from the flatpickr
 * picker) and 24-hour `"HH:mm"` (from an `<input type="time">`). Pure functions — no React.
 */

import { ATTENDANCE_TIMEZONE } from "@/config/constants";

const TIME_RE = /^\s*(\d{1,2}):(\d{2})\s*([AaPp][Mm])?\s*$/;

/** Parse `"h:mm A"` / `"HH:mm"` → minutes since midnight (0–1439), or `null` if invalid. */
export function parseTimeToMinutes(
  input: string | null | undefined,
): number | null {
  if (!input) return null;
  const m = TIME_RE.exec(input);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const period = m[3]?.toUpperCase();
  if (min > 59) return null;
  if (period) {
    if (h < 1 || h > 12) return null;
    h = period === "AM" ? (h === 12 ? 0 : h) : h === 12 ? 12 : h + 12;
  } else if (h > 23) {
    return null;
  }
  return h * 60 + min;
}

/** `"h:mm A"` / `"HH:mm"` → a `Date` on 1970-01-01 UTC (for a `@db.Time` column), or null. */
/**
 * A time in the one shape `<input type="time">` understands: `HH:MM`, 24-hour.
 *
 * What is on screen and what is stored are written for people — "08:30 AM" —
 * and a time input silently ignores anything else, which is how the payroll
 * edit form ended up asking people to type the time by hand. Whatever the
 * source wrote is read here and handed over in the shape the control takes.
 */
export function toTimeInputValue(input: string | null | undefined): string {
  const minutes = parseTimeToMinutes(input);
  if (minutes === null) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

export function parseTimeOfDay(input: string | null | undefined): Date | null {
  const mins = parseTimeToMinutes(input);
  if (mins === null) return null;
  return new Date(Date.UTC(1970, 0, 1, Math.floor(mins / 60), mins % 60, 0));
}

/** A `@db.Time` `Date` → legacy display `"h:mm A"` (e.g. `"8:00 AM"`), or null. */
export function formatTimeOfDay(date: Date | null | undefined): string | null {
  if (!date) return null;
  const h = date.getUTCHours();
  const min = date.getUTCMinutes();
  const period = h < 12 ? "AM" : "PM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(min).padStart(2, "0")} ${period}`;
}

/**
 * The time on this device right now, as `HH:MM` — what a time input holds.
 *
 * For the forms a teacher fills in as things happen (a note, an incident, a
 * seizure). Read in the browser, never while the page is built on the server:
 * that clock is UTC, and a form seeded there would open on the wrong hour.
 */
export function nowTimeInputValue(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

/** Minutes between two times-of-day, wrapping past midnight (overnight shift). */
export function durationMinutes(startMin: number, endMin: number): number {
  const diff = endMin - startMin;
  return diff > 0 ? diff : diff + 24 * 60;
}

/**
 * Parse a stored `attendances.intime`/`outtime` string. The legacy app writes either a
 * `"YYYY-MM-DD HH:mm:ss"` datetime (web/API) or an ISO timestamp (QR). Returns a `Date`
 * (interpreted in the running locale, matching the legacy "toDateTimeString" behaviour),
 * or null.
 */
export function parseDateTime(value: string | null | undefined): Date | null {
  if (!value) return null;
  const normalized = value.includes("T") ? value : value.replace(" ", "T");
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** A stored datetime string → clock time `"h:mm A"` (legacy display), or null. */
export function formatClock(value: string | null | undefined): string | null {
  const d = parseDateTime(value);
  if (!d) return null;
  const h = d.getHours();
  const min = d.getMinutes();
  const period = h < 12 ? "AM" : "PM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(min).padStart(2, "0")} ${period}`;
}

/**
 * Any stored time of day → `"h:mm A"` (e.g. `"2:05 PM"`), whatever shape it came in.
 *
 * Columns differ: `"HH:mm"`, `"HH:mm:ss"`, `"08:30 AM"`, or a whole
 * `"YYYY-MM-DD HH:mm:ss"` stamp. All of them come out on the 12-hour clock.
 * Anything it cannot read is handed back untouched.
 */
export function formatTimeLabel(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  /* A full timestamp with a zone (the QR scan writes one) is read on the
     school's own clock, not the server's. */
  if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/.test(value.trim())) {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return value;
    return new Intl.DateTimeFormat("en-US", {
      timeZone: ATTENDANCE_TIMEZONE,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(d);
  }
  const clock = value
    .trim()
    .replace(/^\d{4}-\d{2}-\d{2}[ T]/, "")
    .replace(/^(\d{1,2}:\d{2}):\d{2}$/, "$1");
  const mins = parseTimeToMinutes(clock);
  if (mins === null) return value;
  const h = Math.floor(mins / 60);
  const period = h < 12 ? "AM" : "PM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(mins % 60).padStart(2, "0")} ${period}`;
}

/** Whole minutes between two stored datetime strings (out − in), or 0 if unparseable. */
export function minutesBetween(
  inValue: string | null | undefined,
  outValue: string | null | undefined,
): number {
  const a = parseDateTime(inValue);
  const b = parseDateTime(outValue);
  if (!a || !b) return 0;
  return Math.max(0, Math.round((b.getTime() - a.getTime()) / 60000));
}

/** Stored datetime string formatter (`"YYYY-MM-DD HH:mm:ss"`) from a Date — legacy style. */
export function toDateTimeString(date: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ` +
    `${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`
  );
}

/** Minutes → `"{h}h {m}m"` (short) or `"{h} hrs {m} mins"` (long) — legacy hour/minute labels. */
export function formatHm(
  minutes: number,
  variant: "short" | "long" = "short",
): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return variant === "long" ? `${h} hrs ${rem} mins` : `${h}h ${rem}m`;
}
