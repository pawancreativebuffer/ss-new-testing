"use server";

/**
 * Server actions for the Gift Cards storefront. All public (no auth) — the storefront is the
 * public website tier. `listGiftCardsAction` powers the variety tabs / load-more;
 * `createPledgeAction` records the pledge order.
 */
import { getCurrentUser } from "@/server/auth/session";

import { giftCardListQuerySchema, pledgeSchema } from "./schemas";
import { createPledge, listGiftCards } from "./services/giftcards.service";
import type { GiftCardItem } from "./types";

export async function listGiftCardsAction(
  input: unknown,
): Promise<GiftCardItem[]> {
  const query = giftCardListQuerySchema.parse(input ?? {});
  return listGiftCards(query);
}

type PledgeResult =
  | { ok: true; id: number }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

export async function createPledgeAction(
  input: unknown,
): Promise<PledgeResult> {
  const parsed = pledgeSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const i of parsed.error.issues) {
      const key = i.path.map(String).join(".");
      if (key && !fieldErrors[key]) fieldErrors[key] = i.message;
    }
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors,
    };
  }
  // Optional: associate the pledge with the logged-in user if there is a session.
  const user = await getCurrentUser();
  const result = await createPledge(parsed.data, user?.id ?? null);
  if (!result.ok) return { ok: false, error: result.error ?? "Pledge failed." };
  return { ok: true, id: result.id! };
}
