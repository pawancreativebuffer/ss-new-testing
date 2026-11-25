import { redirect } from "next/navigation";

import { ROUTES } from "@/config/routes";

/**
 * The storefront cart is a single gift-card item held client-side, and the detail page routes
 * straight to checkout — so `/cart` simply forwards to the checkout summary.
 */
export default function CartPage() {
  redirect(ROUTES.public.checkout);
}
