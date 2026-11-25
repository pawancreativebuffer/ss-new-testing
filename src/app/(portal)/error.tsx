"use client";

/**
 * Portal route-group error boundary. Scoped under `(portal)/layout.tsx`, so a failure in
 * any portal page (including a failed lazily-loaded chunk that bubbles past a local
 * boundary) is isolated to the content area — the sidebar/header shell stays mounted —
 * and `reset()` retries the segment without a full reload.
 */
import { useEffect } from "react";

import { logger } from "@/lib/logger";
import { ErrorState } from "@/shared/ui";

export default function PortalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    logger.error("Portal route error boundary caught an error", {
      message: error.message,
      digest: error.digest,
    });
  }, [error]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6">
      {/* The message belongs in the log, which already has it above: an
          office user reading "Cannot read properties of undefined" learns
          nothing and worries anyway. */}
      <ErrorState
        title="Something went wrong"
        description="We could not load this just now. Please try again — nothing has been lost."
        onRetry={reset}
      />
    </div>
  );
}
