import "server-only";

/**
 * Sync guardian phone numbers into `users.phone` (legacy `sync:user-phones` → `SyncUserPhones`).
 * Only fills users whose `phone` is currently empty, from two sources (digits only):
 *   1. `kid_second_parents.phone_number` → its `user_id`
 *   2. `kids.guardian_phone_number` → the kid's `parent_id` user
 * Idempotent (skips users that already have a phone). Safe to run on demand or on a schedule.
 */
import { logger } from "@/lib/logger";
import { db } from "@/server/db";

import type { JobResult } from "./types";

const digits = (s: string) => s.replace(/\D/g, "");

async function fillIfEmpty(userId: bigint, phone: string): Promise<boolean> {
  const clean = digits(phone);
  if (!clean) return false;
  const user = await db.users.findFirst({
    where: { id: userId },
    select: { id: true, phone: true },
  });
  if (!user) return false;
  if (user.phone && user.phone.trim() !== "") return false;
  await db.users.update({
    where: { id: userId },
    data: { phone: clean, updated_at: new Date() },
  });
  return true;
}

export async function runSyncPhones(): Promise<JobResult> {
  let fromSecondParents = 0;
  let fromGuardians = 0;

  // 1. Second parents → linked user.
  const secondParents = await db.kid_second_parents.findMany({
    where: { user_id: { not: null }, phone_number: { not: null } },
    select: { user_id: true, phone_number: true },
  });
  for (const sp of secondParents) {
    if (!sp.user_id || !sp.phone_number) continue;
    try {
      if (await fillIfEmpty(sp.user_id, sp.phone_number))
        fromSecondParents += 1;
    } catch (err) {
      logger.error("Phone sync (second parent) failed", err);
    }
  }

  // 2. Kid guardian phone → primary parent user (`kids.parent_id`).
  const kids = await db.kids.findMany({
    where: { parent_id: { not: null }, guardian_phone_number: { not: null } },
    select: { parent_id: true, guardian_phone_number: true },
  });
  for (const kid of kids) {
    if (!kid.parent_id || !kid.guardian_phone_number) continue;
    try {
      if (await fillIfEmpty(kid.parent_id, kid.guardian_phone_number)) {
        fromGuardians += 1;
      }
    } catch (err) {
      logger.error("Phone sync (guardian) failed", err);
    }
  }

  return {
    job: "sync-phones",
    processed: fromSecondParents + fromGuardians,
    details: { fromSecondParents, fromGuardians },
  };
}
