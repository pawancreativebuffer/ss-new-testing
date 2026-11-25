"use client";

/**
 * Public storefront route-group error boundary. Scoped under `(public)/layout.tsx`, so a
 * failure in any public page (including a failed lazily-loaded chunk) is isolated to the
 * content area — the header/footer shell stays mounted — and `reset()` retries the segment.
 */
import { useEffect } from "react";

import { logger } from "@/lib/logger";
import { ErrorState } from "@/shared/ui";

export default function PublicError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    logger.error("Public route error boundary caught an error", {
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
