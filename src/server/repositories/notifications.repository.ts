import "server-only";

import { db } from "@/server/db";
/**
 * Data access for the in-app notification center — the `notifications` table addressed to a
 * `receiver_user_id` (CLAUDE.md §6). Rows are written by the various features' notification
 * paths (Phase 9 wires live FCM on top). Soft-deleted.
 */
import type { Prisma } from "@/generated/prisma/client";

import {
  resolveOrderBy,
  skipTake,
  type PageParams,
  type SortParams,
} from "./_shared";

export async function listForReceiver(
  receiverId: number,
  page: PageParams,
  sort?: SortParams,
) {
  const where: Prisma.notificationsWhereInput = {
    receiver_user_id: receiverId,
    deleted_at: null,
  };
  const orderBy = resolveOrderBy<Prisma.notificationsOrderByWithRelationInput>(
    sort,
    {
      notification: (dir) => ({ title: dir }),
      status: (dir) => ({ seen_status: dir }),
      created: (dir) => ({ created_at: dir }),
    },
    { id: "desc" },
  );
  const [rows, total] = await Promise.all([
    db.notifications.findMany({
      where,
      orderBy,
      ...skipTake(page),
    }),
    db.notifications.count({ where }),
  ]);
  return { rows, total };
}

export function unseenCount(receiverId: number) {
  return db.notifications.count({
    where: { receiver_user_id: receiverId, seen_status: 0, deleted_at: null },
  });
}

export function markSeen(id: number, receiverId: number) {
  return db.notifications.updateMany({
    where: { id: BigInt(id), receiver_user_id: receiverId },
    data: { seen_status: 1, updated_at: new Date() },
  });
}

export function markAllSeen(receiverId: number) {
  return db.notifications.updateMany({
    where: { receiver_user_id: receiverId, seen_status: 0, deleted_at: null },
    data: { seen_status: 1, updated_at: new Date() },
  });
}

/** Write an in-app notification row (the DB side of a future FCM send). */
export async function createNotification(
  data: Prisma.notificationsUncheckedCreateInput,
) {
  const row = await db.notifications.create({ data, select: { id: true } });
  return Number(row.id);
}

/**
 * The marker that tells one reminder from every other notification.
 *
 * It travels inside the row's `data` JSON, which is the only field these rows
 * have to spare — there is no column for a kind. Matched as a substring, so the
 * exact shape `JSON.stringify` produces is what is searched for.
 */
/**
 * Whether this person has already been told about this one thing.
 *
 * For events that can happen again without anything new having happened. A
 * heart can be pressed, taken back and pressed again, and each press used to
 * be a fresh "liked your post" on the poster's phone; the like row itself is
 * deleted and rewritten, so it keeps no memory of having been there. The
 * notification does, so the notification is what is asked. `key` is written
 * into the row's `data` as `"dedupe":"<key>"` by whoever sends it.
 *
 * A row the person has cleared away counts as not told — they asked for it to
 * be gone, and the next real event may say so again.
 */
export async function alreadyNotified(
  receiverId: number,
  key: string,
): Promise<boolean> {
  const row = await db.notifications.findFirst({
    where: {
      receiver_user_id: receiverId,
      deleted_at: null,
      data: { contains: `"dedupe":"${key}"` },
    },
    select: { id: true },
  });
  return row != null;
}

/**
 * The newest notification id this person has — where "new since" is measured
 * from when a page first opens.
 */
export async function latestIdForReceiver(receiverId: number): Promise<number> {
  const row = await db.notifications.findFirst({
    where: { receiver_user_id: receiverId, deleted_at: null },
    orderBy: { id: "desc" },
    select: { id: true },
  });
  return row ? Number(row.id) : 0;
}

/** Unread notifications that arrived after `afterId`, newest first. */
export function unseenAfter(receiverId: number, afterId: number, take: number) {
  return db.notifications.findMany({
    where: {
      receiver_user_id: receiverId,
      deleted_at: null,
      seen_status: 0,
      id: { gt: BigInt(afterId) },
    },
    orderBy: { id: "desc" },
    take,
  });
}

/** Marks the unread message rows for one chat as seen — the chat was read. */
export async function markChatNotificationsSeen(
  receiverId: number,
  docId: string,
): Promise<number> {
  if (!docId) return 0;
  const { count } = await db.notifications.updateMany({
    where: {
      receiver_user_id: receiverId,
      seen_status: 0,
      deleted_at: null,
      data: { contains: `"chat":${JSON.stringify(docId)}` },
    },
    data: { seen_status: 1, updated_at: new Date() },
  });
  return count;
}

export const PENDING_MESSAGES_KIND = "pending-messages";

/**
 * Clears the standing "you have N pending messages" rows for these people.
 *
 * This reminder is a statement of how things are right now, not a record of
 * something that happened — and the number in it goes stale the moment anybody
 * reads a message. Left alone, every run would add another: a week behind would
 * mean fourteen rows in the list, each claiming a different count, and a red dot
 * that stays lit long after the messages have been read. So the last one is let
 * go of before the next is written, and each person carries one at a time.
 *
 * Only the unread ones. A reminder somebody has already opened is a thing they
 * did, and the list is allowed to remember it.
 */
export async function supersedePendingReminders(
  receiverIds: number[],
): Promise<number> {
  const ids = [...new Set(receiverIds.filter((id) => id > 0))];
  if (ids.length === 0) return 0;

  const { count } = await db.notifications.updateMany({
    where: {
      receiver_user_id: { in: ids },
      seen_status: 0,
      deleted_at: null,
      data: { contains: `"kind":"${PENDING_MESSAGES_KIND}"` },
    },
    data: { deleted_at: new Date() },
  });
  return count;
}
