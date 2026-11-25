import "server-only";

/**
 * Background-job registry (Phase 11). Maps a job slug to its runner; the `/api/cron/[job]`
 * endpoint dispatches by slug. Each runner replaces a legacy Laravel console command
 * (`app/Console/Commands/*`) that ran under the scheduler. The socket server calls these on the
 * schedules below (`socket-server/scheduler.ts`) — keep the two lists in step:
 *   - queued-notifications  → every minute   (legacy `notifications:send`)
 *   - medications           → every minute   (legacy `send_medication_notification:cron`, ET)
 *   - events-reminders      → daily 06:00 ET  (legacy `events:send-reminders`)
 *   - shift-overdue         → daily 08:00     (legacy `shift:check-overdue`)
 *   - shift-upcoming        → daily 08:00     (legacy `shift:upcoming-shift-reminder`)
 *   - sync-phones           → daily / on demand (legacy `sync:user-phones`)
 *   - message-reminders     → every 5 minutes  (texts about an unread thread; new)
 *   - pending-messages      → every 10 minutes (an hour after an unread message, then once more; new)
 *   - goal-reminders        → daily 15:30 ET   (teachers, about children with no goal data today; new)
 *
 * Deferred: the one-time data utilities (`mail:send-login-update`, `phones:update-to-digits`).
 */
import { runEventsReminders } from "./events-reminders";
import { runGoalReminders } from "./goal-reminders";
import { runMedications } from "./medications";
import { runMessageReminders } from "./message-reminders";
import { runPendingMessages } from "./pending-messages";
import { runQueuedNotifications } from "./queued-notifications";
import { runShiftOverdue } from "./shift-overdue";
import { runShiftUpcoming } from "./shift-upcoming";
import { runSyncPhones } from "./sync-phones";
import type { JobResult } from "./types";

export const JOBS: Record<string, () => Promise<JobResult>> = {
  "queued-notifications": runQueuedNotifications,
  medications: runMedications,
  "events-reminders": runEventsReminders,
  "shift-overdue": runShiftOverdue,
  "shift-upcoming": runShiftUpcoming,
  "sync-phones": runSyncPhones,
  "message-reminders": runMessageReminders,
  "pending-messages": runPendingMessages,
  "goal-reminders": () => runGoalReminders(),
};

export type JobName = keyof typeof JOBS;
export type { JobResult } from "./types";
