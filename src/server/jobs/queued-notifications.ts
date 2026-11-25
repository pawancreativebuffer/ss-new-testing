import "server-only";

/**
 * Drain the `notification_queue` table (legacy `notifications:send` →
 * `SendQueuedNotifications`). Picks up to 50 `pending` rows, fans each out via the shared
 * `notify()` (in-app row + FCM push, legacy `commonfunctionsendNotification`), and flips the row
 * to `sent` / `failed`. Runs every minute. The queue is fed by the attendance sign-in/out flow.
 */
import { logger } from "@/lib/logger";
import { db } from "@/server/db";
import { notify } from "@/features/notifications/services/notifications.service";

import type { JobResult } from "./types";

const BATCH = 50;

/**
 * One run at a time, school-wide.
 *
 * A row stays `pending` until its push has gone, and a run of fifty rows can
 * take minutes (each push waits up to five seconds on Google). The suggested
 * cadence is every minute, so the next run opened on top of the last one, read
 * the same `pending` rows and told everybody a second time.
 *
 * A named lock rather than a claim column: marking rows `sending` in one UPDATE
 * would work equally well for the overlap, but it needs a new status on the
 * enum *and* a sweep for rows left claimed by a run that died mid-flight —
 * otherwise a crash strands them as permanently un-sendable. MySQL hands a
 * named lock back the moment the connection drops, so a crash leaves the rows
 * exactly as they were, `pending`, and the next run sends them. The same device
 * as `withKidDayLock` in `attendance.repository`, for the same reason: the lock
 * only lives as long as the connection holding it, which with a pool means a
 * transaction.
 *
 * It does not queue. A second run that finds the lock taken has nothing to do
 * that the first is not already doing, so it reports what it skipped and goes.
 */
const JOB_LOCK = "ss_job_queued_notifications";

function parseUserIds(raw: string): number[] {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((v) => Number(v))
      .filter((v) => Number.isFinite(v) && v > 0);
  } catch {
    return [];
  }
}

/** The actual draining, with this run's exclusive claim on the queue already held. */
async function drain(): Promise<JobResult> {
  const rows = await db.notification_queue.findMany({
    where: { status: "pending" },
    orderBy: { id: "asc" },
    take: BATCH,
  });

  let sent = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      const receiverUserIds = parseUserIds(row.admin_users);
      if (receiverUserIds.length > 0) {
        await notify({
          receiverUserIds,
          title: row.title,
          body: row.body,
          studentId: row.student_id == null ? null : Number(row.student_id),
          data: row.url ? { url: row.url } : null,
          senderUserId: Number(row.sender_id),
        });
      }
      await db.notification_queue.update({
        where: { id: row.id },
        data: { status: "sent", updated_at: new Date() },
      });
      sent += 1;
    } catch (err) {
      logger.error("Queued notification failed", { id: Number(row.id), err });
      await db.notification_queue.update({
        where: { id: row.id },
        data: { status: "failed", updated_at: new Date() },
      });
      failed += 1;
    }
  }

  return {
    job: "queued-notifications",
    processed: sent,
    details: { picked: rows.length, sent, failed },
  };
}

export async function runQueuedNotifications(): Promise<JobResult> {
  /*
   * The transaction is here to pin one connection for the length of the run —
   * it is what makes the lock a lock. The draining itself uses the pool as
   * before; it needs the exclusivity, not the transaction.
   */
  return db.$transaction(
    async (tx) => {
      const held = await tx.$queryRaw<
        { ok: number | bigint | null }[]
      >`SELECT GET_LOCK(${JOB_LOCK}, 0) AS ok`;
      if (Number(held[0]?.ok ?? 0) !== 1) {
        logger.warn("Queued notifications already draining — skipping run");
        return {
          job: "queued-notifications",
          processed: 0,
          details: { skipped: "another run holds the queue" },
        };
      }
      try {
        return await drain();
      } finally {
        await tx.$queryRaw`SELECT RELEASE_LOCK(${JOB_LOCK})`;
      }
    },
    /*
     * Long enough for a full batch of fifty at five seconds of push each, and
     * then some. If it is ever exceeded the transaction ends and the lock goes
     * with it; the rows it had not reached are still `pending`.
     */
    { timeout: 10 * 60_000 },
  );
}
