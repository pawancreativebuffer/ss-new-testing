import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Route-level loading skeleton for the dashboard. Mirrors the layout of `page.tsx`
 * (greeting → stat row → chart + sign-ins/approvals → progress + side cards) so the
 * shell stays stable while the server component aggregates its data.
 */
export default function DashboardLoading() {
  return (
    <div className="space-y-4">
      {/* Greeting */}
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-2">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-4 w-80" />
        </div>
        <Skeleton className="h-8 w-40 rounded-full" />
      </div>

      {/* Stat row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {Array.from({ length: 10 }).map((_, i) => (
          <Card key={i} className="rounded-card p-0">
            <div className="flex items-center gap-3 p-3.5">
              <Skeleton className="size-10 rounded-card-sm" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-6 w-10" />
                <Skeleton className="h-3 w-16" />
              </div>
            </div>
          </Card>
        ))}
      </div>

      {/* Chart + sign-ins/approvals */}
      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="rounded-card-lg lg:col-span-3">
          <CardHeader>
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-3 w-56" />
          </CardHeader>
          <CardContent>
            <Skeleton className="h-56 w-full rounded-card-sm" />
          </CardContent>
        </Card>

        <div className="flex flex-col gap-4 lg:col-span-2">
          {Array.from({ length: 2 }).map((_, c) => (
            <Card key={c} className="rounded-card-lg">
              <CardHeader>
                <Skeleton className="h-5 w-36" />
                <Skeleton className="h-3 w-44" />
              </CardHeader>
              <CardContent className="space-y-3">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <Skeleton className="size-9 rounded-full" />
                    <div className="flex-1 space-y-1.5">
                      <Skeleton className="h-3.5 w-28" />
                      <Skeleton className="h-3 w-20" />
                    </div>
                    <Skeleton className="h-5 w-14 rounded-full" />
                  </div>
                ))}
              </CardContent>
            </Card>
          ))}
        </div>
      </div>

      {/* Progress + side cards */}
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Card className="rounded-card-lg lg:col-span-2">
          <CardHeader>
            <Skeleton className="h-5 w-44" />
            <Skeleton className="h-3 w-52" />
          </CardHeader>
          <CardContent className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3">
                <Skeleton className="size-8 rounded-full" />
                <Skeleton className="h-4 flex-1" />
                <Skeleton className="h-8 w-8 rounded-md" />
              </div>
            ))}
          </CardContent>
        </Card>
        <div className="flex flex-col gap-4">
          <Skeleton className="h-40 rounded-card-lg" />
          <Skeleton className="h-40 rounded-card-lg" />
        </div>
      </div>
    </div>
  );
}
