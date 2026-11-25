import type { Metadata } from "next";

import { CAMP_FEE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { formatCurrency } from "@/lib/format";
import { buildMetadata } from "@/lib/metadata";
import { CampRegistrationForm } from "@/features/camp";

export const metadata: Metadata = buildMetadata({
  title: "Summer Camp Registration",
  path: ROUTES.public.summerCamp,
});

/** Public summer-camp registration (legacy `Api\CampController` → Stripe Checkout). */
export default async function SummerCampPage({
  searchParams,
}: {
  searchParams: Promise<{ canceled?: string }>;
}) {
  const { canceled } = await searchParams;

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div className="space-y-2 text-center">
        <h1 className="text-3xl font-semibold">Summer Camp Registration</h1>
        <p className="text-muted-foreground">
          Register your child for our summer program. The registration fee is{" "}
          {formatCurrency(CAMP_FEE)}.
        </p>
      </div>

      {canceled ? (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-center text-sm text-amber-800">
          Your registration payment was canceled. Your details weren&apos;t
          submitted for payment — you can complete the form again whenever
          you&apos;re ready.
        </div>
      ) : null}

      <CampRegistrationForm />
    </div>
  );
}
