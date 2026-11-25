import { PageLoader } from "@/shared/ui/loader";

/**
 * Auth-group loading UI. Suspense boundary under `(auth)/layout.tsx` so navigations
 * within the auth shell (login ↔ admin login) show a fallback instead of blocking.
 */
export default function Loading() {
  return <PageLoader />;
}
