"use server";

/**
 * Server actions for the Notifications feature (web UI). Authenticates via the session cookie
 * and enforces the school-portal roles, then delegates to the notifications service.
 */
import { revalidatePath } from "next/cache";

import { ROUTES } from "@/config/routes";
import { staffUser } from "@/server/rbac/guards";
import type { PageResult } from "@/server/repositories/_shared";
import type { AuthUser } from "@/types";

import { notificationListQuerySchema } from "./schemas";
import {
  listNotifications,
  markAllSeen,
  markSeen,
  recentNotifications,
  unseenCount,
} from "./services/notifications.service";
import type { NotificationItem } from "./types";

async function requireSchoolUser(): Promise<AuthUser | null> {
  /*
   * No session is not an empty school.
   *
   * The session lasts 540 minutes, so it runs out in the middle of an ordinary
   * afternoon — and every read in this file used to answer the expired one with
   * a tidy nothing: an empty page, an empty list, a count of zero. The roster
   * emptied with the user's own name still in the header, and the office read
   * it as the data being gone. A redirect on the page would not have caught
   * this, because the action runs whether or not a cookie came with it; so the
   * action says where to go. A role that simply has no business here still
   * answers as it did — that is a refusal, not a lost session.
   *
   * These are a person's own, so staff under a written role read theirs
   * whatever the role reaches.
   */
  return staffUser(null);
}

export async function listNotificationsAction(
  input: unknown,
): Promise<PageResult<NotificationItem>> {
  const user = await requireSchoolUser();
  if (!user)
    return { items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 };
  const query = notificationListQuerySchema.parse(input ?? {});
  return listNotifications(query, user.id);
}

/** New notifications since `afterId` — see `recentNotifications`. */
export async function recentNotificationsAction(
  afterId: number | null,
): Promise<{ latestId: number; items: NotificationItem[] }> {
  const user = await requireSchoolUser();
  if (!user) return { latestId: 0, items: [] };
  const after =
    typeof afterId === "number" && Number.isInteger(afterId) && afterId >= 0
      ? afterId
      : null;
  return recentNotifications(user.id, after);
}

export async function unseenCountAction(): Promise<number> {
  const user = await requireSchoolUser();
  if (!user) return 0;
  return unseenCount(user.id);
}

export async function markSeenAction(id: number): Promise<{ ok: boolean }> {
  const user = await requireSchoolUser();
  if (!user) return { ok: false };
  await markSeen(id, user.id);
  revalidatePath(ROUTES.schoolAdmin.notifications);
  return { ok: true };
}

export async function markAllSeenAction(): Promise<{ ok: boolean }> {
  const user = await requireSchoolUser();
  if (!user) return { ok: false };
  await markAllSeen(user.id);
  revalidatePath(ROUTES.schoolAdmin.notifications);
  return { ok: true };
}
