"use client";

/**
 * Escape and a stray press on the backdrop must not throw typed work away.
 *
 * Every panel in the portal closed on any request to close, whatever the
 * request was: a half-written broadcast, a parent's drawn pick-up signature, a
 * form in the middle of saving — all gone on one keypress, and a failed save
 * left a toast with no fields left to fix. Base UI says *why* a panel is being
 * closed, so the two can be told apart: Cancel, the X and Save are deliberate;
 * Escape, a click outside and focus leaving are not.
 *
 * Refusing silently would be its own puzzle, so the refusal says what is being
 * protected and how to close anyway.
 *
 * Called from the panel's own `onOpenChange`, when the press happens — never
 * while rendering, so a panel may read a signature pad or any other ref to
 * answer the question.
 */
import { toast } from "sonner";

/** The ways a panel closes without anybody meaning to close it. */
const ACCIDENTAL: ReadonlySet<string> = new Set([
  "escapeKey",
  "outsidePress",
  "closeWatcher",
  "focusOut",
]);

export interface DismissGuard {
  /** Typed work that closing would throw away. */
  hasUnsavedWork?: boolean;
  /** A save is in flight — closing now would leave it writing into a dead form. */
  isBusy?: boolean;
}

export interface CloseRequest extends DismissGuard {
  /** What closing does: go back, clear the draft, hide the panel. */
  close: () => void;
}

/** What Base UI hands an `onOpenChange` as its second argument. */
interface CloseEventDetails {
  reason?: string;
  cancel?: () => void;
}

/**
 * One request to open or close a panel, answered.
 *
 * Opening is nothing to do with this and is ignored; closing goes through
 * unless it was accidental and there is something to lose.
 */
export function handleCloseRequest(
  open: boolean,
  details: CloseEventDetails | undefined,
  { close, hasUnsavedWork = false, isBusy = false }: CloseRequest,
): void {
  if (open) return;
  if ((isBusy || hasUnsavedWork) && ACCIDENTAL.has(details?.reason ?? "")) {
    /* For an uncontrolled panel, which would otherwise close itself. */
    details?.cancel?.();
    toast.info(
      isBusy
        ? "Still saving — one moment."
        : "Nothing has been lost. Use Cancel to close without saving.",
    );
    return;
  }
  close();
}
