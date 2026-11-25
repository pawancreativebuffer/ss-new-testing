import { Skeleton } from "@/components/ui/skeleton";

/**
 * What a panel shows while its page is on its way.
 *
 * Every one of these panels is a route: opening one asks the server for the
 * record, and until that answered nothing happened at all — the click seemed
 * to do nothing for the better part of a second, and longer on a cold route.
 * The panel opens straight away now, with the shape of a record in it, and
 * fills in when the data lands.
 */
export function DrawerSkeleton() {
  return (
    <div className="space-y-5">
      {/* The heading */}
      <div className="space-y-2">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-3 w-56" />
      </div>

      {/* A record's own block — a face, then lines of label and answer */}
      <div className="flex flex-col items-center gap-2 py-2">
        <Skeleton className="size-20 rounded-full" />
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-4 w-20 rounded-chip" />
      </div>

      <div className="space-y-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="flex items-center justify-between gap-4">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-3 w-36" />
          </div>
        ))}
      </div>

      <div className="space-y-2.5">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full rounded-chip" />
        ))}
      </div>
    </div>
  );
}
