import Link from "next/link";

import { ROUTES } from "@/config/routes";
import { Button } from "@/components/ui/button";

/** Root 404 page. */
export default function NotFound() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center p-6 text-center">
      <p className="text-sm font-medium text-primary">404</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">
        Page not found
      </h1>
      <p className="mt-2 max-w-sm text-sm text-muted-foreground">
        The page you’re looking for doesn’t exist or has been moved.
      </p>
      <Button
        className="mt-6"
        render={<Link href={ROUTES.schoolAdmin.dashboard} />}
      >
        Back to dashboard
      </Button>
    </div>
  );
}
