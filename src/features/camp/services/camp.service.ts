import "server-only";

/**
 * Summer-camp registration + payment (CLAUDE.md §4/§8, Phase 10). A **Stripe** consumer.
 *
 * Legacy parity & corrections (legacy `Api\CampController`):
 * - The legacy flow created the `camp_registrations` row (`payment_status "Un-Paid"`) + one
 *   `camp_registrations_sessions` row per selected session, then sent the registrant to a
 *   **Square** hosted payment-link (hardcoded bearer token + location id) and marked the row
 *   "Paid" on the Square `payment.updated` webhook. We keep the persist-first shape but use
 *   **Stripe Checkout**, dropping the committed Square token (§13).
 * - The fee is a flat `CAMP_FEE` ($97.85 = legacy `95 + 2.85`), independent of session count.
 * - Finalization is idempotent (skips if already Paid) and runs from both the return page and
 *   the webhook; on first completion it emails the parent (PDF invoice) + the admin inbox.
 */
import type Stripe from "stripe";

import { CAMP_FEE, CAMP_SESSIONS, CAMP_TYPE_SUMMER } from "@/config/constants";
import { env } from "@/config/env";
import { formatCurrency, normalizePhone } from "@/lib/format";
import { logger } from "@/lib/logger";
import { iso } from "@/lib/serialize";
import { sendMail } from "@/server/email";
import {
  campAdminEmail,
  campRegistrationEmail,
} from "@/server/email/templates";
import { getStripe, isStripeConfigured } from "@/server/payments/stripe";
import { renderCampInvoicePdf } from "@/server/pdf/camp-invoice";
import * as repo from "@/server/repositories/camp.repository";

import type { CampRegistrationInput } from "../schemas";
import type { CampRegistrationView } from "../types";

const DEFAULT_ADMIN_RECIPIENTS = [
  "teena@superschool.org",
  "caitlyn@superschool.org",
];

type StartResult =
  | { ok: true; url: string; registrationId: number }
  | { ok: false; error: string };

function sessionLabel(id: number): string {
  return CAMP_SESSIONS.find((s) => s.id === id)?.label ?? `Session ${id}`;
}

async function toView(
  r: NonNullable<Awaited<ReturnType<typeof repo.findRegistration>>>,
): Promise<CampRegistrationView> {
  const sessionRows = await repo.listSessions(r.id);
  return {
    id: Number(r.id),
    student_name: r.student_name,
    parent_name: r.parent_name,
    email: r.email,
    amount: r.amount,
    payment_status: r.payment_status,
    sessions: sessionRows
      .map((s) => (s.sessions == null ? null : Number(s.sessions)))
      .filter((s): s is number => s != null)
      .map((id) => ({ id, label: sessionLabel(id) })),
    created_at: iso(r.created_at),
  };
}

/**
 * Persist a registration (Un-Paid) + its sessions and return a Stripe Checkout URL. Stripe must
 * be configured — we check first so we don't strand an Un-Paid row when payments are disabled.
 */
export async function registerAndStartCheckout(
  input: CampRegistrationInput,
  userId: number | null,
): Promise<StartResult> {
  const stripe = getStripe();
  if (!stripe || !isStripeConfigured()) {
    return {
      ok: false,
      error:
        "Camp registration is temporarily unavailable. Please try again later.",
    };
  }

  const now = new Date();
  const { sessions, ...fields } = input;
  const registrationId = await repo.createRegistration({
    kid_id: userId == null ? null : BigInt(userId),
    student_name: fields.student_name,
    student_dob: new Date(fields.student_dob),
    school_name: fields.school_name ?? null,
    tshirt: fields.tshirt,
    address: fields.address ?? null,
    parent_name: fields.parent_name,
    phone: normalizePhone(fields.phone),
    email: fields.email,
    best_way_to_contact: fields.best_way_to_contact ?? null,
    emergency_contact_name1: fields.emergency_contact_name1 ?? null,
    emergency_relationship1: fields.emergency_relationship1 ?? null,
    emergency_phone1: fields.emergency_phone1 ?? null,
    emergency_contact_name2: fields.emergency_contact_name2 ?? null,
    emergency_relationship2: fields.emergency_relationship2 ?? null,
    emergency_phone2: fields.emergency_phone2 ?? null,
    safety_info: fields.safety_info ?? null,
    medical_conditions: fields.medical_conditions ?? null,
    regular_medications: fields.regular_medications ?? null,
    behavioral_or_emotional: fields.behavioral_or_emotional ?? null,
    sensory_aversions: fields.sensory_aversions ?? null,
    child_reinforcers: fields.child_reinforcers ?? null,
    special_diet: fields.special_diet ?? null,
    goals_description: fields.goals_description ?? null,
    about_super_student: fields.about_super_student ?? null,
    sunscreen: fields.sunscreen ?? null,
    photograph_release: fields.photograph_release,
    important_name: fields.important_name ?? null,
    important_date: fields.important_date
      ? new Date(fields.important_date)
      : null,
    goal_1: fields.goal_1 ?? null,
    goal_2: fields.goal_2 ?? null,
    goal_3: fields.goal_3 ?? null,
    goal_4: fields.goal_4 ?? null,
    type: CAMP_TYPE_SUMMER,
    status: 1,
    payment_status: "Un-Paid",
    created_at: now,
    updated_at: now,
  });
  await repo.addSessions(registrationId, sessions);

  const appUrl = env.NEXT_PUBLIC_APP_URL;
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer_email: fields.email,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: Math.round(CAMP_FEE * 100),
          product_data: { name: "Super School Summer Camp Registration" },
        },
      },
    ],
    metadata: { kind: "camp", registration_id: String(registrationId) },
    payment_intent_data: {
      metadata: { kind: "camp", registration_id: String(registrationId) },
    },
    success_url: `${appUrl}/thank-you/camp?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${appUrl}/summer-camp?canceled=1`,
  });

  if (!session.url) {
    return { ok: false, error: "Could not start checkout. Please try again." };
  }
  return { ok: true, url: session.url, registrationId: Number(registrationId) };
}

/**
 * Idempotently mark a registration Paid from a completed Checkout Session, emailing the parent
 * (with the invoice PDF) and the admin inbox on first completion.
 */
export async function finalizeFromSession(
  sessionId: string,
): Promise<CampRegistrationView | null> {
  const stripe = getStripe();
  if (!stripe) return null;

  const session = await stripe.checkout.sessions.retrieve(sessionId, {
    expand: ["payment_intent.latest_charge"],
  });
  if (session.payment_status !== "paid") return null;

  const regId = session.metadata?.registration_id;
  if (!regId) return null;
  const registration = await repo.findRegistration(BigInt(regId));
  if (!registration) return null;

  // Already finalized — return the view without re-emailing.
  if (registration.payment_status === "Paid") return toView(registration);

  const pi =
    session.payment_intent && typeof session.payment_intent !== "string"
      ? (session.payment_intent as Stripe.PaymentIntent)
      : null;
  const charge =
    pi && pi.latest_charge && typeof pi.latest_charge !== "string"
      ? (pi.latest_charge as Stripe.Charge)
      : null;
  const chargeId = charge?.id ?? pi?.id ?? session.id;
  const amount = (session.amount_total ?? Math.round(CAMP_FEE * 100)) / 100;

  await repo.markPaid(registration.id, {
    stripe_charge_id: chargeId,
    amount,
    all_detail: JSON.stringify({
      session_id: session.id,
      payment_intent: pi?.id ?? null,
      amount_total: session.amount_total,
      currency: session.currency,
      receipt_url: charge?.receipt_url ?? null,
    }),
  });

  await sendCampEmails(registration, amount, chargeId);

  const updated = await repo.findRegistration(registration.id);
  return updated ? toView(updated) : null;
}

async function sendCampEmails(
  registration: NonNullable<Awaited<ReturnType<typeof repo.findRegistration>>>,
  amount: number,
  chargeId: string,
) {
  const amountStr = formatCurrency(amount);
  // Parent email with invoice PDF (legacy `SummerRegistration`).
  if (registration.email) {
    try {
      const pdf = renderCampInvoicePdf({
        transactionId: chargeId,
        amount,
        date: iso(registration.created_at),
        studentName: registration.student_name,
        parentEmail: registration.email,
        phone: registration.phone,
        paymentStatus: "Paid",
      });
      const mail = campRegistrationEmail({
        name: registration.parent_name || registration.student_name || "Parent",
        amount: amountStr,
      });
      await sendMail({
        to: registration.email,
        ...mail,
        attachments: [
          {
            filename: "camp-invoice.pdf",
            content: pdf,
            contentType: "application/pdf",
          },
        ],
      });
    } catch (err) {
      logger.error("Camp parent email failed", err);
    }
  }

  // Admin alert (legacy `AdminSummerRegistration`).
  const recipients = (env.CAMP_ADMIN_RECIPIENTS ?? "")
    .split(",")
    .map((r) => r.trim())
    .filter(Boolean);
  const adminList =
    recipients.length > 0 ? recipients : DEFAULT_ADMIN_RECIPIENTS;
  const adminMail = campAdminEmail({
    studentName: registration.student_name,
    parentName: registration.parent_name,
    email: registration.email,
    phone: registration.phone,
    schoolName: registration.school_name,
    date: iso(registration.created_at),
  });
  for (const to of adminList) {
    try {
      await sendMail({ to, ...adminMail });
    } catch (err) {
      logger.error("Camp admin email failed", err);
    }
  }
}

export async function getRegistration(
  id: number,
): Promise<CampRegistrationView | null> {
  const r = await repo.findRegistration(BigInt(id));
  return r ? toView(r) : null;
}
