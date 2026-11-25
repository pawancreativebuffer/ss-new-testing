"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * Standardized confirmation modal (delete / deactivate / approve). Controlled —
 * the caller owns `open` and runs the side effect in `onConfirm`. Replaces the
 * hand-rolled confirm dialogs scattered across feature modules.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  onConfirm,
  loading = false,
  destructive = false,
  confirmDisabled = false,
  className,
  overlayClassName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  /** Optional extra body content (e.g. a reason textarea). */
  children?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  loading?: boolean;
  destructive?: boolean;
  confirmDisabled?: boolean;
  /** Extra classes for the popup / backdrop — e.g. a higher z-index when stacked over another dialog. */
  className?: string;
  overlayClassName?: string;
}) {
  /*
   * One yes per asking.
   *
   * `loading` is optional and most callers never passed it, so the button that
   * deletes a student stayed pressable while the delete was in flight — press
   * it four times on a slow connection and the action ran four times.
   *
   * Waiting on the handler's own promise does not work here: almost every
   * caller is `() => startDelete(async () => …)`, and `startTransition`
   * returns the instant the work is handed to React, so a guard that released
   * when the handler returned would release before the first press had
   * achieved anything. The latch is held until the dialog is answered — `open`
   * going false clears it — because a confirmation is asked once and answered
   * once.
   *
   * A caller that passes `loading` gets the better behaviour as well: the
   * button comes back when the work finishes, so a failure that leaves the
   * question standing can be tried again without closing it.
   */
  const answered = useRef(false);
  const [pressed, setPressed] = useState(false);

  /*
   * Adjusted while rendering rather than in an effect — React's own pattern
   * for state that follows a prop, and it leaves no frame in which the button
   * is wrongly still disabled.
   */
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    setPressed(false);
  }

  const [wasLoading, setWasLoading] = useState(loading);
  if (wasLoading !== loading) {
    setWasLoading(loading);
    /* The work the caller was tracking is over: let them ask again. */
    if (wasLoading && !loading) setPressed(false);
  }

  /* The ref is the same-frame half of the latch, and a ref may only be written
     outside the render. Clearing it alongside the flag above keeps the two
     saying the same thing. */
  useEffect(() => {
    if (!open) answered.current = false;
  }, [open]);
  useEffect(() => {
    if (!loading) answered.current = false;
  }, [loading]);

  const confirm = () => {
    if (answered.current) return;
    answered.current = true;
    setPressed(true);
    onConfirm();
  };

  const busy = loading || pressed;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={className} overlayClassName={overlayClassName}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? (
            <DialogDescription>{description}</DialogDescription>
          ) : null}
        </DialogHeader>
        {children}
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={busy}
          >
            {cancelLabel}
          </Button>
          <Button
            variant={destructive ? "destructive" : "default"}
            onClick={confirm}
            disabled={busy || confirmDisabled}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
