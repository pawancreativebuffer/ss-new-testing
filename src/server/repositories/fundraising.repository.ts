import "server-only";

import { db } from "@/server/db";
/**
 * Data access for the Fundraising portal — Events + their sold totals + the "sponsored by"
 * image gallery (legacy `schoolManagement\{EventController,FundraisingController}`,
 * CLAUDE.md §4, Phase 10).
 *
 * `events` soft-delete via `deleted_at` (no `deleted_by` column). `events.status`: 1 = live,
 * 0 = past. Sold totals are summed off `fundraising_order_items` / `fundraising_orders` /
 * `donations`, exactly as the legacy `FundraisingController@index` did.
 */
import type { Prisma } from "@/generated/prisma/client";

import {
  resolveOrderBy,
  skipTake,
  type PageParams,
  type SortParams,
} from "./_shared";

/* --------------------------------- events -------------------------------- */

/** List events by `status` (1 = live, 0 = past), newest first, name search. */
export async function listEvents(
  status: number,
  search: string | undefined,
  page: PageParams,
  sort?: SortParams,
) {
  const where: Prisma.eventsWhereInput = {
    deleted_at: null,
    status,
    ...(search ? { name: { contains: search } } : {}),
  };
  const orderBy = resolveOrderBy<Prisma.eventsOrderByWithRelationInput>(
    sort,
    {
      name: (dir) => ({ name: dir }),
      date: (dir) => ({ date: dir }),
    },
    { id: "desc" },
  );
  const [rows, total] = await Promise.all([
    db.events.findMany({ where, orderBy, ...skipTake(page) }),
    db.events.count({ where }),
  ]);
  return { rows, total };
}

export function findEventBySlug(slug: string) {
  return db.events.findFirst({ where: { slug, deleted_at: null } });
}

export function findEventById(id: number) {
  return db.events.findFirst({ where: { id, deleted_at: null } });
}

export async function createEvent(data: Prisma.eventsUncheckedCreateInput) {
  const row = await db.events.create({ data, select: { id: true } });
  return Number(row.id);
}

export function updateEvent(
  id: number,
  data: Prisma.eventsUncheckedUpdateInput,
) {
  return db.events.update({ where: { id }, data });
}

export function setEventStatus(id: number, status: number) {
  return db.events.update({ where: { id }, data: { status } });
}

/* --------------------------- sponsored-by images ------------------------- */

export function listSponsoredImages(eventId: number) {
  return db.sponsored_by_event_images.findMany({
    where: { event_id: eventId, deleted_at: null },
    orderBy: { id: "asc" },
  });
}

export async function createSponsoredImage(eventId: number, imageName: string) {
  const row = await db.sponsored_by_event_images.create({
    data: { event_id: eventId, image_name: imageName },
    select: { id: true },
  });
  return Number(row.id);
}

export function deleteSponsoredImage(id: number) {
  return db.sponsored_by_event_images.update({
    where: { id },
    data: { deleted_at: new Date() },
  });
}

/* ----------------------------- event totals ------------------------------ */

/** Sum `quantity` of order items for an event, by `order_type` (+ optional `sold_as`). */
async function sumOrderItemQuantity(
  eventId: number,
  orderType: string,
  soldAs?: string,
) {
  const res = await db.fundraising_order_items.aggregate({
    where: {
      event_id: eventId,
      order_type: orderType,
      ...(soldAs ? { sold_as: soldAs } : {}),
      deleted_at: null,
    },
    _sum: { quantity: true },
  });
  return res._sum.quantity ?? 0;
}

/** Achieved-vs-goal totals shown on the event detail (legacy `FundraisingController@index`). */
export async function eventTotals(eventId: number) {
  const [sponsorships, tickets, orderAmount, donationsAgg] = await Promise.all([
    sumOrderItemQuantity(eventId, "Sponsorship"),
    sumOrderItemQuantity(eventId, "Tickets", "Tickets"),
    db.fundraising_orders.aggregate({
      where: { event_id: eventId, deleted_at: null },
      _sum: { totalAmount: true },
    }),
    db.donations.aggregate({
      where: { event_id: eventId, type: 0, deleted_at: null },
      _sum: { amount: true },
    }),
  ]);
  const totalOrderAmount = orderAmount._sum.totalAmount ?? 0;
  const totalDonations = donationsAgg._sum.amount ?? 0;
  return {
    totalSponsorships: sponsorships,
    totalTickets: tickets,
    totalOrderAmount,
    totalDonations,
    totalAchieved: totalOrderAmount + totalDonations,
  };
}
