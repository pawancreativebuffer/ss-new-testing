import { PageSkeleton } from "@/shared/ui/page-skeleton";

/**
 * Portal-wide loading UI. Sits directly under `(portal)/layout.tsx`, so it forms the
 * Suspense boundary that every client navigation *between portal pages* falls into.
 *
 * Without this, the only `loading.tsx` is the root one (above the shared dashboard
 * layout) — which is invisible to sibling navigations, so async pages kept the user on
 * the previous screen until their data resolved (Next.js docs: instant-navigation). With
 * it, navigation is immediate: the sidebar stays mounted and the content area shows this
 * skeleton until the destination page streams in.
 */
export default function Loading() {
  return <PageSkeleton />;
}
