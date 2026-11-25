import { z } from "zod";

import { DEDICATION_TYPES } from "./types";

/** Treat empty strings as "not provided" before validating optional emails. */
const optionalEmail = z.preprocess(
  (v) => (v === "" || v == null ? undefined : v),
  z.string().email("Enter a valid email address.").max(255).optional(),
);

/**
 * Public donation form (legacy `donate-form` → `CartController@donationPayment`). The donor's
 * card + payer email are collected by Stripe Checkout, so the form only captures the amount and
 * optional dedication. If a dedication type is chosen, the dedicatee's name is required.
 */
export const donationSchema = z
  .object({
    amount: z.coerce
      .number({ message: "Enter a donation amount." })
      .positive("Enter a donation amount.")
      .min(1, "The minimum donation is $1.")
      .max(1_000_000, "That amount is too large."),
    /** Hide the donor's name on public donor listings (→ `donation_status`). */
    anonymous: z.coerce.boolean().default(false),
    donate_type: z.enum(DEDICATION_TYPES).optional(),
    dedicatees_name: z.string().trim().max(255).optional(),
    dedicatees_email: optionalEmail,
    recipient_email: optionalEmail,
  })
  .refine((d) => !d.donate_type || !!d.dedicatees_name, {
    path: ["dedicatees_name"],
    message: "Enter who this donation is dedicated to.",
  });

export type DonationInput = z.infer<typeof donationSchema>;
