import "server-only";

/**
 * Website donations (CLAUDE.md §4/§8, Phase 10) — the first real **Stripe** consumer.
 *
 * Legacy parity & corrections:
 * - The legacy live web path posted to a **Square** hosted link with a hardcoded bearer token
 *   and recorded the donation *before* payment, with no webhook (`website\CartController`). We
 *   use **Stripe Checkout Sessions** instead and record the `donations` row **only after**
 *   payment succeeds. Finalization is idempotent (keyed on the Stripe charge id) and runs from
 *   both the webhook and the return page, so it works even before a webhook is configured.
 * - Website donations carry `type = 1`, `payment_type = "One Time"`, `transection_from = "Form"`.
 * - On completion we email the dedicatee (legacy `App\Mail\MakeDonation`).
 */
import type Stripe from "stripe";

import { env } from "@/config/env";
import { formatCurrency } from "@/lib/format";
import { logger } from "@/lib/logger";
import { iso } from "@/lib/serialize";
import { sendMail } from "@/server/email";
import { donationThankYouEmail } from "@/server/email/templates";
import { getStripe } from "@/server/payments/stripe";
import * as repo from "@/server/repositories/donations.repository";

import type { DonationInput } from "../schemas";
import type { DonationView } from "../types";

type StartResult = { ok: true; url: string } | { ok: false; error: string };

function toView(
  r: NonNullable<Awaited<ReturnType<typeof repo.findDonation>>>,
): DonationView {
  return {
    id: r.id,
    amount: r.amount ?? 0,
    donate_type: r.donate_type,
    dedicatees_name: r.dedicatees_name,
    donation_status: r.donation_status,
    receipt_url: r.receipt_url,
    created_at: iso(r.created_at),
  };
}

/**
 * Create a Stripe Checkout Session for a donation and return its hosted URL. All donation
 * details ride along as session/payment-intent metadata so finalization can rebuild the row.
 */
export async function startDonation(
  input: DonationInput,
  userId: number | null,
): Promise<StartResult> {
  const stripe = getStripe();
  if (!stripe) {
    return {
      ok: false,
      error: "Donations are temporarily unavailable. Please try again later.",
    };
  }

  const amountCents = Math.round(input.amount * 100);
  const appUrl = env.NEXT_PUBLIC_APP_URL;
  const metadata: Record<string, string> = {
    kind: "donation",
    amount: String(input.amount),
    // Sensible semantics (the legacy mapping was self-contradictory): anonymous → "Private".
    donation_status: input.anonymous ? "Private" : "Public",
    donate_type: input.donate_type ?? "",
    dedicatees_name: input.dedicatees_name ?? "",
    dedicatees_email: input.dedicatees_email ?? "",
    recipient_email: input.recipient_email ?? "",
    user_id: userId == null ? "" : String(userId),
  };

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    submit_type: "donate",
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: amountCents,
          product_data: { name: "Donation to Super School" },
        },
      },
    ],
    metadata,
    payment_intent_data: { metadata },
    success_url: `${appUrl}/thank-you/donation?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${appUrl}/donate?canceled=1`,
  });

  if (!session.url) {
    return { ok: false, error: "Could not start checkout. Please try again." };
  }
  return { ok: true, url: session.url };
}

/**
 * Idempotently record a paid Checkout Session as a donation. Returns the donation view, or
 * `null` if the session isn't paid / Stripe isn't configured. Safe to call multiple times
 * (webhook + return page) — keyed on the Stripe charge id.
 */
export async function finalizeFromSession(
  sessionId: string,
): Promise<DonationView | null> {
  const stripe = getStripe();
  if (!stripe) return null;

  const session = await stripe.checkout.sessions.retrieve(sessionId, {
    expand: ["payment_intent.latest_charge"],
  });
  if (session.payment_status !== "paid") return null;

  const pi =
    session.payment_intent && typeof session.payment_intent !== "string"
      ? (session.payment_intent as Stripe.PaymentIntent)
      : null;
  const charge =
    pi && pi.latest_charge && typeof pi.latest_charge !== "string"
      ? (pi.latest_charge as Stripe.Charge)
      : null;

  const chargeId = charge?.id ?? pi?.id ?? session.id;

  const existing = await repo.findDonationByCharge(chargeId);
  if (existing) return toView(existing);

  const m = session.metadata ?? {};
  const amount = m.amount
    ? Number(m.amount)
    : (session.amount_total ?? 0) / 100;
  const now = new Date();

  const id = await repo.createDonation({
    user_id: m.user_id ? BigInt(m.user_id) : null,
    event_id: null,
    amount,
    donate_type: m.donate_type || null,
    dedicatees_name: m.dedicatees_name || null,
    dedicatees_email: m.dedicatees_email || null,
    recipient_email: m.recipient_email || null,
    donation_status: m.donation_status || null,
    payment_type: "One Time",
    status: 1,
    type: 1,
    all_detail: JSON.stringify({
      session_id: session.id,
      payment_intent: pi?.id ?? null,
      amount_total: session.amount_total,
      currency: session.currency,
      receipt_url: charge?.receipt_url ?? null,
    }),
    transection_from: "Form",
    stripe_charge_id: chargeId,
    transection_id: pi?.id ?? null,
    receipt_url: charge?.receipt_url ?? null,
    gross_amount: amount,
    created_at: now,
    updated_at: now,
  });

  // Thank-you email to the dedicatee (legacy `MakeDonation`) — best effort.
  if (m.dedicatees_email) {
    try {
      const mail = donationThankYouEmail({
        name: m.dedicatees_name || "Friend",
        amount: formatCurrency(amount),
      });
      await sendMail({ to: m.dedicatees_email, ...mail });
    } catch (err) {
      logger.error("Donation thank-you email failed", err);
    }
  }

  const created = await repo.findDonation(Number(id));
  return created ? toView(created) : null;
}

export async function getDonation(id: number): Promise<DonationView | null> {
  const r = await repo.findDonation(id);
  return r ? toView(r) : null;
}
