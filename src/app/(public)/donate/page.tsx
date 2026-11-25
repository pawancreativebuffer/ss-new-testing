import type { Metadata } from "next";

import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { DonationForm } from "@/features/donations";

export const metadata: Metadata = buildMetadata({
  title: "Donate",
  path: ROUTES.public.donate,
});

/** Public donation page (legacy `donate-form` → Stripe Checkout). */
export default async function DonatePage({
  searchParams,
}: {
  searchParams: Promise<{ canceled?: string }>;
}) {
  const { canceled } = await searchParams;

  return (
    <div className="space-y-8">
      <div className="space-y-2 text-center">
        <h1 className="text-3xl font-semibold">Donate to Super School</h1>
        <p className="text-muted-foreground">
          Your gift supports our special-needs students every day.
        </p>
      </div>

      {canceled ? (
        <div className="mx-auto max-w-xl rounded-lg border border-amber-300 bg-amber-50 p-4 text-center text-sm text-amber-800">
          Your donation was canceled. No payment was taken — feel free to try
          again whenever you&apos;re ready.
        </div>
      ) : null}

      <DonationForm />
    </div>
  );
}
