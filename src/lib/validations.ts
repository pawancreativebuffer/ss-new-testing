/**
 * Shared/reusable Zod schemas and primitives used across feature validation schemas.
 * Feature-specific schemas live in `features/<name>/schemas.ts` and compose these.
 */
import { z } from "zod";

import { schoolToday } from "@/shared/school-day";

/**
 * US phone normalized to 10 digits (mirrors the legacy phone mutator).
 * Strips all non-digits and a leading `1` country code, then validates against the
 * NANP format: 10 digits where the area code and exchange each start with 2–9.
 */
export const phoneSchema = z
  .string()
  .transform((v) => {
    const digits = v.replace(/\D/g, "");
    return digits.length === 11 && digits.startsWith("1")
      ? digits.slice(1)
      : digits;
  })
  .pipe(
    z
      .string()
      .regex(
        /^[2-9]\d{2}[2-9]\d{6}$/,
        "Enter a valid 10-digit US phone number",
      ),
  );

/**
 * A US postal code: five digits, or the nine of a ZIP+4.
 *
 * Written either way — `33301`, `33301-1234` or `333011234` — so the dash is
 * ignored and the digits are counted. Blank stays allowed; a school records an
 * address it has, not one it has to invent.
 */
export const ZIP_MESSAGE = "Enter a 5 to 9 digit zip code";

export function isZip(value: string | null | undefined): boolean {
  if (!value || !value.trim()) return true;
  const digits = value.replace(/\D/g, "");
  /* Nothing but digits and dashes: letters mean this is not a zip at all. */
  if (!/^[\d-]+$/.test(value.trim())) return false;
  return digits.length >= 5 && digits.length <= 9;
}

/** An optional zip code on a form. */
export const zipSchema = z
  .string()
  .trim()
  .optional()
  .nullable()
  .refine(isZip, ZIP_MESSAGE);

/** Today as `YYYY-MM-DD` — what a date input wants for its `max`. */
export function todayISO(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  /* Local parts, not `toISOString()`: that shifts to UTC and can hand back
     tomorrow's date to anyone east of Greenwich. */
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * A day that exists on a calendar, written `YYYY-MM-DD`.
 *
 * The shape was checked with a regex alone, which `2026-13-45` and `2026-02-30`
 * both satisfy. Those went on to the database as dates — `new Date` quietly
 * rolls the 30th of February into the 1st of March, and `2026-13-45` is not a
 * date at all, so Prisma threw and the caller got a 500 instead of being told
 * which field was wrong. Every attendance read *and write* took a date this
 * way.
 *
 * Checked in UTC on purpose: the question is whether the day exists, not what
 * it is here — building it locally would let a timezone decide the answer.
 */
export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  const at = new Date(Date.UTC(year, month - 1, day));
  return (
    at.getUTCFullYear() === year &&
    at.getUTCMonth() === month - 1 &&
    at.getUTCDate() === day
  );
}

/** That day, as a field. */
export const calendarDateSchema = z
  .string()
  .trim()
  .refine(isCalendarDate, "Use a date like 2026-06-30.");

/**
 * An optional birth date, which cannot be in the future.
 *
 * Nobody is born tomorrow, so the field is capped at today in the picker and
 * the same rule is repeated here for anything typed straight into the box or
 * posted to the API. Blank stays allowed — the date is not always known.
 */
export const birthDateSchema = z
  .string()
  .trim()
  .optional()
  .nullable()
  .refine((v) => {
    if (!v) return true;
    const date = new Date(`${v}T00:00:00`);
    if (Number.isNaN(date.getTime())) return false;
    if (date.getFullYear() < 1900) return false;
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    return date.getTime() <= endOfToday.getTime();
  }, "Date of birth cannot be in the future");

/**
 * Whether a date is not after today at the school — for things that have
 * already happened, an incident or a seizure. Nothing stopped a log dated
 * New Year's Eve two months ahead. Only a value that starts with a calendar
 * date is judged; anything else is left to the field's own rule.
 */
export function isNotAfterSchoolToday(
  value: string | null | undefined,
): boolean {
  const day = value?.trim().slice(0, 10) ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return true;
  return day <= schoolToday();
}

export const NOT_IN_FUTURE = "The date cannot be in the future";

export const emailSchema = z.string().email("Enter a valid email address");

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters");

/** 6-digit OTP code (Twilio Verify — CLAUDE.md §5). */
export const otpSchema = z
  .string()
  .length(6, "Enter the 6-digit code")
  .regex(/^\d+$/, "Code must be numeric");

/**
 * A yes/no that survives a form.
 *
 * `z.coerce.boolean()` is `Boolean(value)`, and every non-empty string is true —
 * so a multipart field carrying "0" or "false" arrives as **true**. That is how
 * every incident reported from the phone came in marked "staff only": the app
 * sends `staff_only=0`, and the schema read it as yes.
 *
 * Real booleans pass through; the strings a form actually sends are read the
 * way a person means them.
 */
export const flagSchema = z.union([
  z.boolean(),
  z
    .string()
    .trim()
    .transform((value) => {
      const word = value.toLowerCase();
      return !(
        word === "" ||
        word === "0" ||
        word === "false" ||
        word === "no" ||
        word === "off" ||
        word === "null" ||
        word === "undefined"
      );
    }),
  z.number().transform((value) => value !== 0),
]);

/** Standard pagination query params for list endpoints. */
export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(20),
  /* Bounded: nothing useful is searched for in more than this, and an
     unbounded one is a query the database has to read in full. */
  search: z.string().max(200).optional(),
  sortBy: z.string().optional(),
  sortDir: z.enum(["asc", "desc"]).default("asc"),
});

export type PaginationParams = z.infer<typeof paginationSchema>;
