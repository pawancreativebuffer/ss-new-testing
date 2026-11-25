"use server";

/**
 * Server actions for the public donation flow (Phase 10). `startDonationAction` validates the
 * form, optionally links the logged-in user, and returns the Stripe Checkout URL to redirect to.
 */
import { getCurrentUser } from "@/server/auth/session";

import { donationSchema } from "./schemas";
import { startDonation } from "./services/donations.service";

type StartResult =
  | { ok: true; url: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

export async function startDonationAction(
  input: unknown,
): Promise<StartResult> {
  const parsed = donationSchema.safeParse(input);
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

  const user = await getCurrentUser();
  return startDonation(parsed.data, user?.id ?? null);
}
