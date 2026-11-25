"use server";

/**
 * Server actions for the public summer-camp registration (Phase 10). `registerCampAction`
 * validates the form, persists the registration, and returns the Stripe Checkout URL.
 */
import { getCurrentUser } from "@/server/auth/session";

import { campRegistrationSchema } from "./schemas";
import { registerAndStartCheckout } from "./services/camp.service";

type RegisterResult =
  | { ok: true; url: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

export async function registerCampAction(
  input: unknown,
): Promise<RegisterResult> {
  const parsed = campRegistrationSchema.safeParse(input);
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
  const res = await registerAndStartCheckout(parsed.data, user?.id ?? null);
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, url: res.url };
}
