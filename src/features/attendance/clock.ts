import { ATTENDANCE_TIMEZONE } from "@/config/constants";

/**
 * The school's clock — the only one attendance is written on.
 *
 * Not the server's, and never the phone's. A parent may be in another country
 * and the server on another continent again; a day at this school begins and
 * ends where the school is.
 *
 * It lives here because it was in two places and only one of them used it. The
 * children's drop-offs were written on the school's clock while a teacher's own
 * check-in was written on whatever clock the machine happened to keep — the
 * same morning filed under two different dates, and payroll reads the date.
 *
 * `Intl` rather than a date library: it gives the right answer for a timezone
 * and adds nothing to install.
 */
export interface AttendanceNow {
  /** `YYYY-MM-DD`, which is the format the date column takes. */
  date: string;
  /** `YYYY-MM-DD HH:mm:ss`, which is the format the time columns take. */
  dateTime: string;
  /** Hour of the day, 0-23 — for the rules that turn on an hour. */
  hour: number;
  /** Minute past the hour, 0-59. */
  minute: number;
}

export function nowInAttendanceTz(at: Date = new Date()): AttendanceNow {
  // `en-CA` gives YYYY-MM-DD, which matches the DB's date format directly.
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: ATTENDANCE_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: ATTENDANCE_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(at);
  const [hour, minute] = time.split(":").map(Number);
  return {
    date,
    dateTime: `${date} ${time}`,
    hour: hour ?? 0,
    minute: minute ?? 0,
  };
}
