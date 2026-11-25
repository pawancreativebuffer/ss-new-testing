"use client";

/**
 * How a panel knows there is work inside it worth keeping.
 *
 * A route panel renders a whole page — the form in it is nested somewhere below
 * and the panel has no way to ask it anything. So the form says so instead:
 * each one reports whether it has been typed in and whether it is saving, and
 * the panel reads the lot when something tries to close it.
 *
 * A registry rather than state: a stray keypress reads it, so nothing here has
 * to cause a render.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  type ReactNode,
} from "react";

import type { DismissGuard } from "./dismiss-guard";

interface FormState {
  dirty: boolean;
  busy: boolean;
}

interface Registry {
  report: (id: string, state: FormState) => void;
  forget: (id: string) => void;
}

const UnsavedWorkContext = createContext<Registry | null>(null);

/** The panel's half: a registry to hand down, and one read of everything in it. */
export function useUnsavedWorkRegistry(): {
  registry: Registry;
  read: () => DismissGuard;
} {
  const states = useRef<Map<string, FormState>>(new Map());
  const registry = useMemo<Registry>(
    () => ({
      report: (id, state) => {
        states.current.set(id, state);
      },
      forget: (id) => {
        states.current.delete(id);
      },
    }),
    [],
  );
  const read = useCallback<() => DismissGuard>(() => {
    let hasUnsavedWork = false;
    let isBusy = false;
    for (const state of states.current.values()) {
      hasUnsavedWork = hasUnsavedWork || state.dirty;
      isBusy = isBusy || state.busy;
    }
    return { hasUnsavedWork, isBusy };
  }, []);
  return { registry, read };
}

export function UnsavedWorkProvider({
  registry,
  children,
}: {
  registry: Registry;
  children: ReactNode;
}) {
  return (
    <UnsavedWorkContext.Provider value={registry}>
      {children}
    </UnsavedWorkContext.Provider>
  );
}

/**
 * The form's half: one line in a form that lives inside a panel.
 *
 * Harmless outside one — a form rendered as a page of its own simply finds no
 * registry to report to.
 */
export function useUnsavedWork({
  isDirty,
  isSaving = false,
}: {
  isDirty: boolean;
  isSaving?: boolean;
}): void {
  const registry = useContext(UnsavedWorkContext);
  const id = useId();
  useEffect(() => {
    if (!registry) return;
    registry.report(id, { dirty: isDirty, busy: isSaving });
    return () => registry.forget(id);
  }, [registry, id, isDirty, isSaving]);
}
