"use client";

/**
 * A dialog that opens as a panel from the right, not a box in the middle.
 *
 * Everything the portal asks for in a modal — add, edit, or look at one record
 * — now arrives from the side, over the list it came from. A centred box covers
 * the very thing being worked on and, on a wide screen, throws the eye to the
 * middle and back again; a side panel keeps the row you clicked in view, and it
 * is the shape the phone app already uses for the same jobs.
 *
 * The names match `@/components/ui/dialog` exactly, so a screen moves over by
 * changing one import and nothing else: the header is pinned, the footer is
 * pinned, and whatever else the screen passes becomes the scrolling middle
 * without it having to say so.
 *
 * Confirmations and the command palette deliberately stay centred — a yes/no
 * question is not a panel of work.
 */
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

/** The panel's heading, pinned while the body scrolls. */
function DialogHeader({ className, ...props }: ComponentProps<"div">) {
  return (
    <SheetHeader
      data-slot="dialog-header"
      className={cn(
        "sticky top-0 z-10 shrink-0 gap-1 border-b bg-popover px-5 py-4 pr-12",
        className,
      )}
      {...props}
    />
  );
}

/** The actions, pinned to the bottom of the panel. */
function DialogFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <SheetFooter
      data-slot="dialog-footer"
      className={cn(
        "sticky bottom-0 z-10 mt-auto shrink-0 flex-row items-center justify-end gap-2 border-t bg-popover px-5 py-4",
        className,
      )}
      {...props}
    />
  );
}

function DialogTitle({
  className,
  ...props
}: ComponentProps<typeof SheetTitle>) {
  return <SheetTitle className={cn("text-base", className)} {...props} />;
}

/**
 * The panel itself.
 *
 * One scrolling column: the heading sticks to its top, the actions to its
 * bottom, and everything between them scrolls. It used to sort the children by
 * type and lift the header and footer out — which quietly failed whenever a
 * screen rendered them from inside a component of its own, dropping the heading
 * into the scroll with the fields.
 */
function DialogContent({
  className,
  children,
  /**
   * Accepted and ignored — the panel has one backdrop of its own.
   *
   * Some screens raised a centred dialog's overlay above another layer with
   * this; a panel that always sits at the same depth has no such fight, and
   * taking the prop means those screens move over without an edit.
   */
  overlayClassName: _overlayClassName,
  ...props
}: ComponentProps<typeof SheetContent> & { overlayClassName?: string }) {
  return (
    <SheetContent
      side="right"
      className={cn(
        /* A panel here is a form — 600px, so two fields sit in a row without
           squeezing either of them. */
        "flex w-full flex-col gap-0 p-0 sm:max-w-[600px] data-[side=right]:sm:max-w-[600px]",
        className,
      )}
      {...props}
    >
      <div
        data-slot="dialog-body"
        className={cn(
          "flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pt-0",
          /* Everything that is not the pinned heading or the pinned actions
             gets the panel's side margins. */
          "[&>*]:shrink-0 [&>*:not([data-slot=dialog-header]):not([data-slot=dialog-footer])]:mx-5",
        )}
      >
        {children}
        {/* The gap under the last thing in the panel — a scroll container's own
            bottom padding is dropped once its content overflows. The column's
            own `gap-4` already sits above it, so this only has to close the
            difference. Not after the actions: those draw their own. */}
        <span
          aria-hidden
          className="block h-0 shrink-0 [[data-slot=dialog-footer]+&]:hidden"
        />
      </div>
    </SheetContent>
  );
}

export {
  Sheet as Dialog,
  SheetClose as DialogClose,
  DialogContent,
  SheetDescription as DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  SheetTrigger as DialogTrigger,
};
