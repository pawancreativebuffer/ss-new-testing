/**
 * Today, on the school's clock.
 *
 * Attendance is written in the school's own timezone — `nowInAttendanceTz`,
 * America/New_York — while every screen that opens on "today" asked the browser
 * for a UTC date. From 8 pm Eastern those two disagree: the register opened on
 * tomorrow, and the whole day's attendance looked as though it had never been
 * taken.
 *
 * The school's timezone is written here rather than read from the environment.
 * `ATTENDANCE_TIMEZONE` reads `process.env.ATTENDANCE_TIMEZONE`, which a client
 * bundle never sees — in the browser it is undefined and the fallback stands.
 * A public copy of the variable would make it settable, but then a deploy that
 * set only the server's half would leave the browser a timezone behind and
 * bring this bug straight back, silently. One school, one clock, spelled out:
 * if the school ever moves, this line and `ATTENDANCE_TIMEZONE` move together.
 *
 * Why not render the day on the server and pass it down: these are client
 * tables that hold the date in their own filter state and change it as the user
 * picks another one. A date fixed at render would go stale on a page left open
 * overnight, and every table would have to thread it through its props.
 */
/** The school's clock, the same default `ATTENDANCE_TIMEZONE` falls back to. */
const TIMEZONE = "America/New_York";

/** `YYYY-MM-DD` — what the date column, the filters and `<input type="date">` take. */
export function schoolToday(at: Date = new Date()): string {
  // `en-CA` gives YYYY-MM-DD, the same format the stored date carries.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

/** The first of the month that is current at the school. */
export function schoolMonthStart(at: Date = new Date()): string {
  return `${schoolToday(at).slice(0, 7)}-01`;
}
