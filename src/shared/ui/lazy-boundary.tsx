"use client";

/**
 * Component-level error boundary for lazily-loaded UI (`next/dynamic` / `React.lazy`).
 *
 * Route-segment `error.tsx` files already catch render errors for a whole page, but a
 * lazily-loaded widget can fail to download its JS chunk on its own (flaky network, or a
 * stale chunk after a redeploy → `ChunkLoadError`). This boundary isolates that failure to
 * the widget: instead of blowing up the page, it shows a compact inline error with a
 * **Try again** action. For genuine chunk-load failures it also offers **Reload** (a hard
 * reload is the only reliable recovery when the deployed chunk hash changed).
 *
 * Usage:
 *   <LazyBoundary>
 *     <SomeDynamicallyImportedWidget />
 *   </LazyBoundary>
 */
import { Component, type ReactNode } from "react";

import { logger } from "@/lib/logger";

import { ErrorState } from "./error-state";

function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const name = (error as { name?: string }).name ?? "";
  const message = (error as { message?: string }).message ?? "";
  return (
    name === "ChunkLoadError" ||
    /Loading chunk [\w-]+ failed/i.test(message) ||
    /Loading CSS chunk/i.test(message) ||
    /importing a module script failed/i.test(message)
  );
}

interface LazyBoundaryProps {
  children: ReactNode;
  /** Custom fallback renderer; receives the error and a reset callback. */
  fallback?: (error: Error, reset: () => void) => ReactNode;
  /** Short label for the failed region (used in the default message). */
  label?: string;
}

interface LazyBoundaryState {
  error: Error | null;
}

export class LazyBoundary extends Component<
  LazyBoundaryProps,
  LazyBoundaryState
> {
  override state: LazyBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): LazyBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error) {
    logger.error("LazyBoundary caught an error", {
      message: error.message,
      name: error.name,
      label: this.props.label,
    });
  }

  reset = () => {
    this.setState({ error: null });
  };

  override render() {
    const { error } = this.state;
    if (error) {
      if (this.props.fallback) return this.props.fallback(error, this.reset);

      const chunkError = isChunkLoadError(error);
      return (
        <ErrorState
          title={
            chunkError ? "Couldn’t load this section" : "Something went wrong"
          }
          description={
            chunkError
              ? "Part of the page failed to load. This can happen after an update or on a flaky connection."
              : error.message ||
                `We could not load${this.props.label ? ` ${this.props.label}` : " this section"}. Please try again.`
          }
          onRetry={chunkError ? () => window.location.reload() : this.reset}
        />
      );
    }
    return this.props.children;
  }
}
