/**
 * Framework-agnostic formatting helpers (dates, currency, phone, names).
 * Pure functions only — no React, no side effects.
 */
import { format, formatDistanceToNow, isValid, parseISO } from "date-fns";

import { ATTENDANCE_TIMEZONE as SCHOOL_TIMEZONE } from "@/config/constants";

/**
 * Format a date (Date | ISO string) with a date-fns pattern. The app-wide default is
 * **MM-DD-YYYY** so every screen (forms, tables, detail views) shows dates consistently.
 */
/** "2026-09-09" — a day, with no moment in it. */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export function formatDate(
  date: Date | string | null | undefined,
  pattern = "MM-dd-yyyy",
): string {
  if (!date) return "—";
  const d = typeof date === "string" ? parseISO(date) : date;
  return isValid(d) ? format(d, pattern) : "—";
}

/**
 * A stored moment, read on the school's clock.
 *
 * Times are kept in UTC and were rendered in whatever timezone the machine
 * doing the rendering happened to keep — the server's, which on AWS is UTC. So
 * a photograph posted at ten past six in the evening was shown as 12:38 PM to
 * everybody, including the school itself. A school reads its own clock, the
 * same one attendance is written on, wherever the reader or the server is
 * standing.
 *
 * A date with no time in it is left alone: turning "2026-09-09" into a moment
 * and moving it four hours west lands it on the day before.
 */
export function formatDateTime(date: Date | string | null | undefined): string {
  if (!date) return "—";
  if (typeof date === "string" && DATE_ONLY.test(date.trim())) {
    return formatDate(date, "MM-dd-yyyy");
  }
  const d = typeof date === "string" ? parseISO(date) : date;
  if (!isValid(d)) return "—";

  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: SCHOOL_TIMEZONE,
    month: "2-digit",
    day: "2-digit",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(d);
  const at = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${at("month")}-${at("day")}-${at("year")} · ${at("hour")}:${at("minute")} ${at("dayPeriod")}`;
}

export function formatRelative(date: Date | string | null | undefined): string {
  if (!date) return "—";
  const d = typeof date === "string" ? parseISO(date) : date;
  return isValid(d) ? formatDistanceToNow(d, { addSuffix: true }) : "—";
}

/** USD currency (the legacy app charges in USD — CLAUDE.md §8). */
export function formatCurrency(amount: number, currency = "USD"): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(
    amount,
  );
}

/** Format a 10-digit US phone as (XXX) XXX-XXXX (mirrors the legacy User accessor). */
export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return "—";
  let digits = phone.replace(/\D/g, "");
  /* A number stored with its country code is the same number — the app drops
     the leading 1 rather than showing eleven digits where every other row
     shows ten. */
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  if (digits.length === 10) {
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  /* Not a US number: shown exactly as it was stored rather than mangled into
     the shape of one. */
  return phone;
}

/** The length of a fully formatted number: `(999) 999-9999`. */
export const PHONE_MAX_LENGTH = 14;

/** The placeholder every phone field shows. */
export const PHONE_PLACEHOLDER = "(999) 999-9999";

/**
 * Format partial US phone input as the user types → `(XXX) XXX-XXXX`.
 * Drops a leading `1` country code and never emits more than 10 significant digits.
 */
export function formatUsPhoneInput(value: string): string {
  let digits = value.replace(/\D/g, "");
  if (digits.length > 10 && digits.startsWith("1")) digits = digits.slice(1);
  digits = digits.slice(0, 10);
  const len = digits.length;
  if (len === 0) return "";
  if (len < 4) return `(${digits}`;
  if (len < 7) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}

/** Strip a phone number to digits only (mirrors the legacy `setPhoneAttribute` mutator). */
export function normalizePhone(phone: string | null | undefined): string {
  return (phone ?? "").replace(/\D/g, "");
}

/** Public URL for a stored upload path (served statically from `public/uploads`). */
export function uploadUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (path.startsWith("http") || path.startsWith("/")) return path;
  return `/uploads/${path}`;
}

/** The handful of entities the legacy editor actually wrote. */
const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  ndash: "–",
  mdash: "—",
  hellip: "…",
};

/** `&amp;`, `&#39;`, `&#x27;` → the character they stand for. */
function decodeEntities(value: string): string {
  return value.replace(
    /&(#\d+|#x[0-9a-f]+|[a-z]+);/gi,
    (match, token: string) => {
      if (token.startsWith("#")) {
        const code =
          token.startsWith("#x") || token.startsWith("#X")
            ? Number.parseInt(token.slice(2), 16)
            : Number.parseInt(token.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      }
      return NAMED_ENTITIES[token.toLowerCase()] ?? match;
    },
  );
}

/**
 * Stored rich text, as text a person can read.
 *
 * Free-text that the legacy portal collected through its WYSIWYG — a job
 * description, an event's donation copy — is on file as HTML. Nothing in this
 * portal renders stored markup, so a `<p>` reached the screen as four
 * characters of tag: the public job board, the record view and the edit box all
 * showed the angle brackets. The structure becomes line breaks (which a
 * `whitespace-pre-wrap` block and a textarea can both show) and the tags go.
 *
 * Text with no markup in it is handed back untouched, so anything typed in this
 * portal passes straight through.
 */
export function htmlToPlainText(value: string | null | undefined): string {
  if (!value) return "";
  if (!/[<&]/.test(value)) return value;
  const broken = value
    .replace(/<\s*br\s*\/?\s*>/gi, "\n")
    .replace(/<\s*\/\s*(?:p|div|li|h[1-6]|tr|blockquote|section)\s*>/gi, "\n\n")
    .replace(/<[^>]*>/g, "");
  return (
    decodeEntities(broken)
      .split("\n")
      /* A non-breaking space is still a space once the markup is gone. */
      .map((line) => line.replace(/[^\S\n]+/g, " ").trim())
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

/** Two-letter initials for avatars. */
export function getInitials(name: string | null | undefined): string {
  if (!name) return "?";
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}
