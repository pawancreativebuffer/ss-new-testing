"use client";

/** Route-segment error boundary (App Router). Must be a Client Component. */
import { useEffect } from "react";

import { logger } from "@/lib/logger";
import { ErrorState } from "@/shared/ui/error-state";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    logger.error("Route error boundary caught an error", {
      message: error.message,
      digest: error.digest,
    });
  }, [error]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6">
      <ErrorState
        title="Something went wrong"
        description={
          error.message || "We could not load this just now. Please try again."
        }
        onRetry={reset}
      />
    </div>
  );
}
