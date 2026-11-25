import "server-only";

import { db } from "@/server/db";
/**
 * Data access for summer-camp registrations (CLAUDE.md §4, Phase 10). A registration is created
 * as `payment_status = "Un-Paid"` with one `camp_registrations_sessions` pivot row per selected
 * session; the Stripe finalize flips it to "Paid". `findByCharge` backs idempotent finalization.
 */
import type { Prisma } from "@/generated/prisma/client";

export async function createRegistration(
  data: Prisma.camp_registrationsUncheckedCreateInput,
) {
  const row = await db.camp_registrations.create({
    data,
    select: { id: true },
  });
  return row.id;
}

export async function addSessions(
  registrationId: bigint,
  sessionIds: number[],
) {
  if (sessionIds.length === 0) return;
  const now = new Date();
  await db.camp_registrations_sessions.createMany({
    data: sessionIds.map((s) => ({
      camp_registrations_id: registrationId,
      sessions: BigInt(s),
      created_at: now,
      updated_at: now,
    })),
  });
}

export function findRegistration(id: bigint) {
  return db.camp_registrations.findFirst({ where: { id, deleted_at: null } });
}

export function findRegistrationByCharge(stripeChargeId: string) {
  return db.camp_registrations.findFirst({
    where: { stripe_charge_id: stripeChargeId, deleted_at: null },
  });
}

export function listSessions(registrationId: bigint) {
  return db.camp_registrations_sessions.findMany({
    where: { camp_registrations_id: registrationId, deleted_at: null },
  });
}

/** Flip a registration to Paid (idempotent — caller checks current status). */
export async function markPaid(
  id: bigint,
  data: { stripe_charge_id: string; amount: number; all_detail: string },
) {
  await db.camp_registrations.update({
    where: { id },
    data: {
      payment_status: "Paid",
      stripe_charge_id: data.stripe_charge_id,
      amount: data.amount,
      all_detail: data.all_detail,
      updated_at: new Date(),
    },
  });
}
