"use client";

/**
 * Global error boundary — catches errors in the root layout itself.
 * Must render its own <html>/<body> because it replaces the root layout.
 */
import { Button } from "@/components/ui/button";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="flex min-h-svh items-center justify-center p-6">
        <div className="max-w-md text-center">
          <h1 className="text-2xl font-semibold">Application error</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {error.message || "Something went wrong. Please reload the page."}
          </p>
          <Button className="mt-6" onClick={reset}>
            Reload
          </Button>
        </div>
      </body>
    </html>
  );
}
