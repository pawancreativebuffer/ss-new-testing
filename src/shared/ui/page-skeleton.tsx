import { Skeleton } from "@/components/ui/skeleton";

/**
 * Generic page-level loading skeleton shown during route transitions.
 *
 * Used by the route-group `loading.tsx` files so that navigating to any async
 * server-component page swaps the content area for this fallback *immediately*
 * (the shared layout — e.g. the dashboard sidebar — stays mounted), instead of
 * keeping the user on the previous page until the page's data resolves.
 *
 * Shape mirrors the common portal page: a header (title + description) followed
 * by a toolbar and a list/table. It reads as a sensible placeholder for detail
 * and form pages too.
 */
export function PageSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="space-y-6" role="status" aria-label="Loading page">
      {/* Page header */}
      <div className="space-y-2">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>

      {/* Toolbar (search / filters / actions) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Skeleton className="h-9 w-64 max-w-full" />
        <Skeleton className="h-9 w-32" />
      </div>

      {/* Content rows */}
      <div className="space-y-3 rounded-lg border p-4">
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    </div>
  );
}
