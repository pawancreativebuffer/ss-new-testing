import { PageSkeleton } from "@/shared/ui/page-skeleton";

/**
 * Public storefront loading UI. Sits under `(public)/layout.tsx`, forming the Suspense
 * boundary for client navigations between public pages — the header/footer shell stays
 * mounted while the destination page streams in (see `(portal)/loading.tsx`).
 */
export default function Loading() {
  return <PageSkeleton />;
}
