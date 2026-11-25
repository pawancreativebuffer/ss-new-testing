import "server-only";

import { db } from "@/server/db";
/**
 * Data access for `donations` (CLAUDE.md §6, Phase 10). Website donations carry `type = 1`;
 * each row records the Stripe charge that funded it. `findByCharge` backs idempotent
 * finalization (the webhook and the return page both finalize the same Checkout Session).
 */
import type { Prisma } from "@/generated/prisma/client";

import {
  resolveOrderBy,
  skipTake,
  type PageParams,
  type SortParams,
} from "./_shared";

export function findDonation(id: number) {
  return db.donations.findFirst({ where: { id, deleted_at: null } });
}

/**
 * Website-donations list (legacy `FundraisingController@getWebsiteDonation`): `type = 1`,
 * newest first, searchable by dedicatee name / email.
 */
export async function listWebsiteDonations(
  search: string | undefined,
  page: PageParams,
  sort?: SortParams,
) {
  const where: Prisma.donationsWhereInput = {
    deleted_at: null,
    type: 1,
    ...(search
      ? {
          OR: [
            { dedicatees_name: { contains: search } },
            { dedicatees_email: { contains: search } },
            { recipient_email: { contains: search } },
          ],
        }
      : {}),
  };
  const orderBy = resolveOrderBy<Prisma.donationsOrderByWithRelationInput>(
    sort,
    {
      email: (dir) => ({ dedicatees_email: dir }),
      amount: (dir) => ({ amount: dir }),
      recipient_email: (dir) => ({ recipient_email: dir }),
      donate_type: (dir) => ({ donate_type: dir }),
      created_at: (dir) => ({ created_at: dir }),
    },
    { id: "desc" },
  );
  const [rows, total] = await Promise.all([
    db.donations.findMany({
      where,
      orderBy,
      ...skipTake(page),
    }),
    db.donations.count({ where }),
  ]);
  return { rows, total };
}

/** Sum of all website donations (the "Total Donations" card). */
export async function sumWebsiteDonations() {
  const res = await db.donations.aggregate({
    where: { deleted_at: null, type: 1 },
    _sum: { amount: true },
  });
  return res._sum.amount ?? 0;
}

/** Look up a donation by its Stripe charge id (idempotency guard). */
export function findDonationByCharge(stripeChargeId: string) {
  return db.donations.findFirst({
    where: { stripe_charge_id: stripeChargeId, deleted_at: null },
  });
}

export async function createDonation(
  data: Prisma.donationsUncheckedCreateInput,
) {
  const row = await db.donations.create({ data, select: { id: true } });
  return row.id;
}
