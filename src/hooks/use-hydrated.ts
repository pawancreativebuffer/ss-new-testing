"use client";

import { useSyncExternalStore } from "react";

const emptySubscribe = () => () => {};

/**
 * Returns `false` during SSR and the first client render, then `true` after hydration.
 * Lets components read persisted client state (e.g. Zustand `persist`) without causing a
 * hydration mismatch — gate the persisted value behind this flag.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}
