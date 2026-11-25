"use client";

/**
 * Auth route-group error boundary. Scoped under `(auth)/layout.tsx`, so a failure on the
 * login screens (including a failed lazily-loaded chunk) is isolated within the auth shell
 * and `reset()` retries the segment without a full reload.
 */
import { useEffect } from "react";

import { logger } from "@/lib/logger";
import { ErrorState } from "@/shared/ui";

export default function AuthError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    logger.error("Auth route error boundary caught an error", {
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
