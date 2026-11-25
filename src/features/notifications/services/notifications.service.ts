import "server-only";

/**
 * Notifications business logic — the in-app notification center (list, unseen count, mark seen,
 * mark all seen). Reproduces the legacy `FirebaseNotificationController` read/seen endpoints
 * (CLAUDE.md §6, §8). Live FCM push delivery is a Phase 9 integration; this serves the in-app
 * rows. A `notify` helper writes an in-app row for other features to reuse.
 */
import { formatDateTime } from "@/lib/format";
import { sendPushToUsers } from "@/server/firebase/fcm";
import { pageResult, type PageResult } from "@/server/repositories/_shared";
import * as repo from "@/server/repositories/notifications.repository";

import type { NotificationListQuery } from "../schemas";
import type { NotificationItem } from "../types";

/**
 * How long a save is willing to wait for the push to leave.
 *
 * The device push is a call to Google's servers, and it sits between the user
 * pressing Save and the app hearing back. When it is slow the whole request is
 * slow: reporting an incident used to run past the app's upload timeout, which
 * told the teacher the upload had failed for a report that was already filed —
 * and a second press filed it twice.
 *
 * The push is not abandoned when this passes; it simply stops being something
 * the answer waits for. Nothing depends on its result — the failure path is a
 * log line either way.
 */
const PUSH_WAIT_MS = 5000;

/** Waits for `work`, but never longer than `ms`. */
function atMost<T>(work: Promise<T>, ms: number, what: string): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      console.warn(`[notify] ${what} still going after ${ms}ms — not waiting`);
      resolve();
    }, ms);
    work
      .catch((err) => console.error(`[notify] ${what} failed`, err))
      .finally(() => {
        clearTimeout(timer);
        resolve();
      });
  });
}

function parseData(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export async function listNotifications(
  query: NotificationListQuery,
  receiverId: number,
): Promise<PageResult<NotificationItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const { rows, total } = await repo.listForReceiver(receiverId, page, {
    sortBy: query.sortBy,
    sortDir: query.sortDir,
  });
  const items: NotificationItem[] = rows.map((n) => ({
    id: Number(n.id),
    title: n.title,
    body: n.body,
    data: parseData(n.data),
    seen: n.seen_status === 1,
    created_at: n.created_at ? formatDateTime(n.created_at) : null,
  }));
  return pageResult(items, total, page);
}

/**
 * What arrived since the page last looked — the popups in the portal.
 *
 * Asked with no id, it only says where things stand, so a page that has just
 * opened does not pop up everything already in the list. After that it hands
 * back what is new and unread, and the id to ask from next time.
 */
export async function recentNotifications(
  receiverId: number,
  afterId: number | null,
): Promise<{ latestId: number; items: NotificationItem[] }> {
  if (afterId == null) {
    return { latestId: await repo.latestIdForReceiver(receiverId), items: [] };
  }
  const rows = await repo.unseenAfter(receiverId, afterId, 5);
  const latestId = rows.reduce(
    (max, n) => Math.max(max, Number(n.id)),
    afterId,
  );
  return {
    latestId,
    items: rows.map((n) => ({
      id: Number(n.id),
      title: n.title,
      body: n.body,
      data: parseData(n.data),
      seen: false,
      created_at: n.created_at ? formatDateTime(n.created_at) : null,
    })),
  };
}

export function unseenCount(receiverId: number): Promise<number> {
  return repo.unseenCount(receiverId);
}

export async function markSeen(id: number, receiverId: number): Promise<void> {
  await repo.markSeen(id, receiverId);
}

export async function markAllSeen(receiverId: number): Promise<void> {
  await repo.markAllSeen(receiverId);
}

/**
 * Write an in-app notification to one or more recipients. Shared by other features (Notes,
 * Media, Incidents, …) so the in-app center is populated even before Phase 9 wires live FCM.
 */
export async function notify(params: {
  receiverUserIds: number[];
  title: string;
  body?: string | null;
  studentId?: number | null;
  data?: Record<string, unknown> | null;
  senderUserId?: number | null;
}): Promise<void> {
  const now = new Date();
  const receiverIds = [...new Set(params.receiverUserIds)];
  // One row each, written together rather than one after another: a school
  // with a dozen admins was a dozen round trips before the caller got its
  // answer.
  //
  // Settled, not all-or-nothing. `Promise.all` rejects on the first bad row and
  // threw before the push was ever reached, so one unwritable bell row — a
  // receiver id that no longer exists, a title past the column width — cost
  // every recipient the push as well, including the ones whose row was written.
  // Every caller swallows a `notify()` failure into a log line, so that was a
  // silent total loss. A row that cannot be written is now its own small
  // failure: it is logged, and nothing else is held up by it.
  const written = await Promise.allSettled(
    receiverIds.map((receiverId) =>
      repo.createNotification({
        user_id: params.senderUserId ? BigInt(params.senderUserId) : null,
        receiver_user_id: receiverId,
        student_id: params.studentId ? BigInt(params.studentId) : null,
        title: params.title,
        body: params.body ?? null,
        data: params.data ? JSON.stringify(params.data) : null,
        seen_status: 0,
        created_at: now,
        updated_at: now,
      }),
    ),
  );
  written.forEach((row, i) => {
    if (row.status === "rejected") {
      console.error(
        `[notify] in-app row not written for receiver ${receiverIds[i]}`,
        row.reason,
      );
    }
  });

  // Fan out the device push (Phase 9). Never let a Firebase error break the in-app write.
  const url = typeof params.data?.url === "string" ? params.data.url : null;
  const route =
    typeof params.data?.route === "string" ? params.data.route : null;
  const screenParams =
    params.data?.params && typeof params.data.params === "object"
      ? (params.data.params as Record<string, string | number>)
      : null;
  await atMost(
    sendPushToUsers({
      userIds: receiverIds,
      title: params.title,
      body: params.body ?? null,
      studentId: params.studentId ?? null,
      url,
      route,
      params: screenParams,
    }),
    PUSH_WAIT_MS,
    "FCM push",
  );
}
