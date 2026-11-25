import "server-only";

/**
 * Shared Stripe client (CLAUDE.md §8/§13, Phase 10). The legacy app charged cards two ways:
 * a Square hosted payment-link with a **hardcoded bearer token** (`website\CartController`),
 * and a deprecated synchronous `Stripe\Charge::create` (`Api\DonationController`). We unify on
 * **Stripe Checkout Sessions** (hosted, PCI-offloaded) — the modern analog of the legacy
 * "redirect to a hosted payment page" UX — and drop the committed Square token entirely.
 *
 * The client is **env-gated**: with no `STRIPE_SECRET_KEY` set, `getStripe()` returns `null`
 * and callers fail soft ("payments unavailable"), exactly like the email/FCM integrations.
 */
import Stripe from "stripe";

import { env } from "@/config/env";

let cached: Stripe | null = null;

/** The configured Stripe client, or `null` when `STRIPE_SECRET_KEY` is unset. */
export function getStripe(): Stripe | null {
  if (!env.STRIPE_SECRET_KEY) return null;
  if (!cached) {
    // No explicit `apiVersion` — pin to the version bundled with the SDK (account default),
    // avoiding a literal-string mismatch with the installed `stripe` types.
    cached = new Stripe(env.STRIPE_SECRET_KEY);
  }
  return cached;
}

/** Whether card payments are configured (used to gate checkout UI / actions). */
export function isStripeConfigured(): boolean {
  return !!env.STRIPE_SECRET_KEY;
}
