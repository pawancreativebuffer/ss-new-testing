import "server-only";

/**
 * School-calendar event reminders (legacy `events:send-reminders` → `SendEventReminders`).
 *
 * Legacy parity & correction: the legacy command read each `calendars.data` and required a
 * top-level `data['date']` — but the live calendar `data` has **no** top-level `date` (it stores
 * `specialDays: { "YYYY-MM-DD": [types] }`), so the legacy reminder silently skipped every row and
 * never fired. We do what it *meant* to: iterate the **active** calendar's special days. Each
 * stored special-day month is 0-indexed (the documented legacy +1-month shift, matching
 * `new Date(y, month, day)` in `calendar-year-grid`), so the real date is `Date.UTC(y, month, day)`.
 *
 * Reminders (America/New_York): a **1-week-ahead** reminder when a special day is exactly 7 days
 * out, and a **same-day** reminder for special days today. Schedule this job daily at ~06:00 ET
 * (the scheduler controls the time; we don't re-check the wall clock). Recipients are roles
 * 5/2/7 (School-Admin / Teacher / Parent), via the shared `notify()` (in-app + FCM).
 */
import { CALENDAR_LEGEND } from "@/config/constants";
import { logger } from "@/lib/logger";
import { db } from "@/server/db";
import { getActiveCalendar } from "@/features/calendar/services/calendar.service";
import { notify } from "@/features/notifications/services/notifications.service";

import type { JobResult } from "./types";

const REMINDER_URL =
  "/route/SchoolCalendar/redirectRoute/SchoolCalenderPreview";
const REMINDER_ROLES = [5, 2, 7];

/** Today's date in America/New_York as a UTC-midnight epoch (ms). */
function etTodayUtcMs(): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = Number(parts.find((p) => p.type === "year")?.value);
  const m = Number(parts.find((p) => p.type === "month")?.value);
  const d = Number(parts.find((p) => p.type === "day")?.value);
  return Date.UTC(y, m - 1, d);
}

/** Real UTC-midnight epoch for a stored special-day key (stored month is 0-indexed → +1 shift). */
function specialDayUtcMs(date: string): number | null {
  const parts = date.split("-");
  const y = Number.parseInt(parts[0] ?? "", 10);
  const m = Number.parseInt(parts[1] ?? "", 10);
  const d = Number.parseInt(parts[2] ?? "", 10);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) {
    return null;
  }
  return Date.UTC(y, m, d); // month used 0-indexed on purpose (legacy shift)
}

export async function runEventsReminders(): Promise<JobResult> {
  const calendar = await getActiveCalendar();
  if (!calendar) {
    return {
      job: "events-reminders",
      processed: 0,
      details: { reason: "no active calendar" },
    };
  }

  const recipients = await db.users.findMany({
    where: { deleted_at: null, role: { in: REMINDER_ROLES } },
    select: { id: true },
  });
  const receiverUserIds = recipients.map((u) => Number(u.id));
  if (receiverUserIds.length === 0) {
    return {
      job: "events-reminders",
      processed: 0,
      details: { reason: "no recipients" },
    };
  }

  // Type → human label (predefined legend + custom event types).
  const labelByType = new Map<string, string>();
  for (const l of CALENDAR_LEGEND) labelByType.set(l.type, l.label);
  const customs = await db.custom_calendar_events.findMany({
    where: { deleted_at: null },
    select: { type: true, label: true },
  });
  for (const c of customs) if (c.type) labelByType.set(c.type, c.label);

  const today = etTodayUtcMs();
  const oneWeek = today + 7 * 24 * 60 * 60 * 1000;

  let sent = 0;
  for (const sd of calendar.special_days) {
    if (!sd.types || sd.types.length === 0) continue;
    const eventMs = specialDayUtcMs(sd.date);
    if (eventMs == null) continue;

    const isWeekAhead = eventMs === oneWeek;
    const isToday = eventMs === today;
    if (!isWeekAhead && !isToday) continue;

    const label = sd.types.map((t) => labelByType.get(t) ?? t).join(", ");
    const title = isToday
      ? "Today's Event Reminder"
      : "Upcoming Event Reminder";
    const body = isToday
      ? `Event '${label}' is happening today!`
      : `Event '${label}' will take place next week.`;

    try {
      await notify({
        receiverUserIds,
        title,
        body,
        data: { url: REMINDER_URL },
      });
      sent += 1;
    } catch (err) {
      logger.error("Event reminder failed", { date: sd.date, err });
    }
  }

  return {
    job: "events-reminders",
    processed: sent,
    details: { recipients: receiverUserIds.length, eventsNotified: sent },
  };
}
