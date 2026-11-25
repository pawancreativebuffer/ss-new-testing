import "server-only";

/**
 * Gift Cards storefront business logic (legacy `HomeController` gift-card flow, CLAUDE.md §4,
 * Phase 10). Public listing by variety, single-card detail, and the **pledge** checkout — which
 * records an `orders` row (`pledge_type "Not Paid"`, `card_status "Received"`), NOT a payment.
 * The price is re-derived server-side (`taxPrice` of the card's current price) so the client
 * can't tamper with it.
 */
import { uploadUrl } from "@/lib/format";
import { money, taxPrice } from "@/lib/pricing";
import { iso } from "@/lib/serialize";
import * as repo from "@/server/repositories/giftcards.repository";

import type { GiftCardListQuery, PledgeInput } from "../schemas";
import type { GiftCardItem, PledgeOrder } from "../types";

function toItem(
  r: NonNullable<Awaited<ReturnType<typeof repo.findGiftCard>>>,
): GiftCardItem {
  return {
    id: r.id,
    name: r.name,
    type: r.type,
    variety: r.variety,
    price: r.price ?? 0,
    discount: r.discount ?? 0,
    image: r.image,
    image_url: uploadUrl(r.image),
    description: r.description,
  };
}

export async function listGiftCards(
  query: GiftCardListQuery,
): Promise<GiftCardItem[]> {
  const rows = await repo.listGiftCards({
    variety: query.variety,
    search: query.search,
    maxDiscount: query.maxDiscount,
  });
  return rows.map(toItem);
}

export async function getGiftCard(id: number): Promise<GiftCardItem | null> {
  const r = await repo.findGiftCard(id);
  return r ? toItem(r) : null;
}

/**
 * Record a gift-card pledge (legacy `pledgeCard`). Creates an `orders` row with a `#GMSPJ`
 * pledge id; price = `taxPrice(card.price)`; the stored discount is the card's discount unless
 * the donor chose to donate the full price (`accept_discount === 1`).
 */
export async function createPledge(
  input: PledgeInput,
  userId: number | null,
): Promise<{ ok: boolean; id?: number; error?: string }> {
  const card = await repo.findGiftCard(input.gift_card_id);
  if (!card)
    return {
      ok: false,
      error: "We could not find that gift card. It may have been removed.",
    };

  const pledgeId = `#GMSPJ${Math.floor(100000 + Math.random() * 900000)}`;
  const price = money(taxPrice(card.price ?? 0));
  const discount = input.accept_discount === 0 ? (card.discount ?? 0) : 0;
  const now = new Date();

  const id = await repo.createOrder({
    gift_card_id: String(card.id),
    pledge_id: pledgeId,
    user_id: userId === null ? null : BigInt(userId),
    price,
    quantity: input.quantity,
    card_name: card.name,
    discount,
    name: input.name,
    phone_number: digitsToBigInt(input.phone),
    child_name: input.child_name,
    email: input.email,
    card_status: "Received",
    pledge_type: "Not Paid",
    variety: card.variety,
    delivery_option: input.delivery_option,
    delivery_mode: input.delivery_mode,
    created_at: now,
    updated_at: now,
  });

  return { ok: true, id: Number(id) };
}

export async function getOrder(id: number): Promise<PledgeOrder | null> {
  const r = await repo.findOrder(id);
  if (!r) return null;
  return {
    id: r.id,
    pledge_id: r.pledge_id,
    card_name: r.card_name,
    price: r.price ?? 0,
    quantity: r.quantity ?? 0,
    name: r.name,
    email: r.email,
    child_name: r.child_name,
    card_status: r.card_status,
    pledge_type: r.pledge_type,
    variety: r.variety,
    created_at: iso(r.created_at),
  };
}

/** `orders.phone_number` is a BigInt column; keep digits only (legacy stored ints). */
function digitsToBigInt(phone: string): bigint | null {
  const digits = phone.replace(/\D/g, "");
  return digits ? BigInt(digits) : null;
}
