import { NextResponse } from "next/server";

import { env } from "@/config/env";
import { logger } from "@/lib/logger";
import { getStripe } from "@/server/payments/stripe";
import { finalizeFromSession as finalizeCamp } from "@/features/camp";
import { finalizeFromSession as finalizeDonation } from "@/features/donations";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/webhooks/stripe — Stripe event receiver (Phase 10). Verifies the signature against
 * `STRIPE_WEBHOOK_SECRET`, then finalizes paid Checkout Sessions (idempotent with the return
 * page). Reads the **raw** body — required for signature verification. Future commerce flows
 * (camp, tickets, sponsorships) add their own `checkout.session.completed` branches here.
 */
export async function POST(request: Request) {
  const stripe = getStripe();
  const secret = env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !secret) {
    // Payments / webhook not configured — acknowledge so Stripe doesn't retry forever.
    return NextResponse.json({ received: true, configured: false });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "Missing signature." }, { status: 400 });
  }

  const payload = await request.text();
  let event;
  try {
    event = stripe.webhooks.constructEvent(payload, signature, secret);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Invalid signature.";
    logger.error("Stripe webhook signature verification failed", msg);
    return NextResponse.json({ error: msg }, { status: 400 });
  }

  try {
    if (event.type === "checkout.session.completed") {
      const session = event.data.object as {
        id: string;
        metadata?: Record<string, string>;
      };
      // Route to the right finalizer by metadata.kind (donation, camp, …).
      const kind = session.metadata?.kind;
      if (kind === "donation") {
        await finalizeDonation(session.id);
      } else if (kind === "camp") {
        await finalizeCamp(session.id);
      }
    }
  } catch (err) {
    logger.error("Stripe webhook handler error", err);
    // Return 500 so Stripe retries; finalization is idempotent.
    return NextResponse.json({ error: "Handler error." }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}
