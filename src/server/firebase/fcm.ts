import "server-only";

/**
 * FCM push delivery (Phase 9) — port of the legacy
 * `FirebaseNotificationController::commonfunctionsendNotification`: resolve a user's device
 * tokens from `user_fcm_tokens`, send a multicast push (Android `super_school` channel + APNS +
 * WebPush), and prune tokens the platform reports as invalid. No-op (logged) when Firebase is not
 * configured. The in-app `notifications` row is written separately by `notify()`; this is the
 * device-push half. (The legacy `firebase_notifications*` audit tables are absent from the live
 * DB, so failures are logged rather than persisted.)
 */
import { getMessaging } from "firebase-admin/messaging";

import { logger } from "@/lib/logger";
import { db } from "@/server/db";

import { getFirebaseApp } from "./admin";
import {
  chunk,
  isDeadTokenCode,
  isPayloadErrorCode,
  MULTICAST_LIMIT,
  webpushLink,
} from "./push-targets";

export interface PushParams {
  userIds: number[];
  title: string;
  body?: string | null;
  url?: string | null;
  studentId?: number | null;
  /** Where it opens in the new app — see `notification-screens`. */
  route?: string | null;
  /** The screen's own values (`kid_id`, `post_id`…), sent as JSON. */
  params?: Record<string, string | number> | null;
}

export interface PushResult {
  configured: boolean;
  sent: number;
  failed: number;
}

/**
 * How long a device may go unseen before it stops being written to.
 *
 * See the note where the tokens are read.
 */
const STALE_TOKEN_DAYS = 60;

export async function sendPushToUsers(params: PushParams): Promise<PushResult> {
  const app = getFirebaseApp();
  if (!app) return { configured: false, sent: 0, failed: 0 };

  const userIds = [...new Set(params.userIds)].filter((n) => n > 0);
  if (userIds.length === 0) return { configured: true, sent: 0, failed: 0 };

  /*
   * Only devices that have been seen lately.
   *
   * A phone registers its token on every launch while somebody is signed in,
   * so a device in use keeps its row fresh. A row nobody has touched for
   * months belongs to an install that is gone — an app reinstalled, a new
   * build from TestFlight, a token Firebase rotated — and nothing ever removed
   * it, because FCM only reports a token dead long after it stops being used.
   * Meanwhile it still delivers, so one person collected four tokens and one
   * notification arrived four times.
   *
   * Sixty days, because that is how long a signed-in session lasts at the
   * outside (`REMEMBER_ME_MAX_AGE_SECONDS`): a device that has not opened the
   * app inside its own session's lifetime is not a device waiting for news.
   */
  const stale = new Date(Date.now() - STALE_TOKEN_DAYS * 24 * 60 * 60_000);
  const rows = await db.user_fcm_tokens.findMany({
    where: {
      user_id: { in: userIds },
      fcm_token: { not: null },
      OR: [{ updated_at: { gte: stale } }, { updated_at: null }],
    },
    select: { fcm_token: true },
  });
  const tokens = [
    ...new Set(
      rows.map((r) => r.fcm_token).filter((t): t is string => Boolean(t)),
    ),
  ];
  if (tokens.length === 0) return { configured: true, sent: 0, failed: 0 };

  const url = params.url ?? "";
  /*
   * Both forms of "where this opens" travel together: `url` for the app already
   * in the stores, `route`/`params` for the new one. FCM data is strings only,
   * so the params are JSON.
   */
  const data: Record<string, string> = {
    student_id: params.studentId != null ? String(params.studentId) : "",
    title: params.title,
    body: params.body ?? "",
    url,
    ...(params.route ? { route: params.route } : {}),
    ...(params.params ? { params: JSON.stringify(params.params) } : {}),
  };
  /* The in-app path stays in `data` above; only a real URL may be the link. */
  const link = webpushLink(url);

  const message = {
    notification: { title: params.title, body: params.body ?? "" },
    data,
    android: {
      priority: "high" as const,
      notification: { sound: "default", channelId: "super_school" },
    },
    apns: {
      headers: { "apns-priority": "10" },
      payload: { aps: { sound: "default" } },
    },
    webpush: {
      fcmOptions: link ? { link } : undefined,
      notification: { icon: "/assets/imgs/logo.png" },
    },
  };

  let sent = 0;
  let failed = 0;
  const dead: string[] = [];
  /* Message-level rejections: one line at the end rather than one per device. */
  const payloadErrors: string[] = [];

  /*
   * In batches, because FCM takes 500 devices at a time and the SDK throws on
   * the 501st before sending any of them — so a school big enough to need the
   * push was the one school that never got it. A batch that fails on its own
   * does not take the rest with it.
   */
  for (const batch of chunk(tokens, MULTICAST_LIMIT)) {
    try {
      const res = await getMessaging(app).sendEachForMulticast({
        tokens: batch,
        ...message,
      });
      sent += res.successCount;
      failed += res.failureCount;

      res.responses.forEach((r, i) => {
        const token = batch[i];
        if (r.success || !r.error) return;
        /*
         * Only a token the platform says is unregistered is removed. Anything
         * else — above all a rejection of the message itself — is logged and
         * left alone: it arrives against every token at once, and deleting on
         * it would wipe the school's devices over one bad notification.
         */
        if (token && isDeadTokenCode(r.error.code)) {
          dead.push(token);
        } else if (isPayloadErrorCode(r.error.code)) {
          payloadErrors.push(`${r.error.code}: ${r.error.message}`);
        }
      });
    } catch (err) {
      failed += batch.length;
      logger.error("[fcm] batch rejected before sending", {
        title: params.title,
        devices: batch.length,
        err,
      });
    }
  }

  if (payloadErrors.length > 0) {
    logger.error(
      "[fcm] push refused for the message, not the devices — nothing pruned",
      {
        title: params.title,
        route: params.route ?? null,
        url,
        bodyLength: (params.body ?? "").length,
        devices: payloadErrors.length,
        first: payloadErrors[0],
      },
    );
  }

  /*
   * Hard delete: `user_fcm_tokens` has no `deleted_at`, and a row here is a
   * device's address rather than a record of anything — once the platform says
   * it is unregistered there is nothing left to keep.
   */
  if (dead.length > 0) {
    await db.user_fcm_tokens.deleteMany({ where: { fcm_token: { in: dead } } });
  }

  return { configured: true, sent, failed };
}
