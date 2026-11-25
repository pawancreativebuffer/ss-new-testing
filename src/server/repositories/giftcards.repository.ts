import "server-only";

import { db } from "@/server/db";
/**
 * Data access for Gift Cards (`gift_cards`) + the pledge `orders` they create — legacy
 * `admin\GiftCardcontroller` + `HomeController` gift-card flow (CLAUDE.md §4, Phase 10).
 * `variety` is either "Pledge Gift Cards" or "Donate Shoe". Soft-deleted.
 */
import type { Prisma } from "@/generated/prisma/client";

export interface GiftCardFilters {
  variety?: string;
  search?: string;
  /** Max discount filter (legacy load-more discount range). */
  maxDiscount?: number;
}

function where(filters: GiftCardFilters): Prisma.gift_cardsWhereInput {
  return {
    deleted_at: null,
    status: 1,
    ...(filters.variety ? { variety: filters.variety } : {}),
    ...(filters.maxDiscount !== undefined
      ? { discount: { lte: filters.maxDiscount } }
      : {}),
    ...(filters.search ? { name: { contains: filters.search } } : {}),
  };
}

export function listGiftCards(filters: GiftCardFilters) {
  return db.gift_cards.findMany({
    where: where(filters),
    orderBy: { id: "desc" },
  });
}

export function findGiftCard(id: number) {
  return db.gift_cards.findFirst({ where: { id, deleted_at: null } });
}

/* --------------------------------- orders -------------------------------- */

export async function createOrder(data: Prisma.ordersUncheckedCreateInput) {
  const row = await db.orders.create({ data, select: { id: true } });
  return row.id;
}

export function findOrder(id: number) {
  return db.orders.findFirst({ where: { id, deleted_at: null } });
}
