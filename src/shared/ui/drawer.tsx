"use client";

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

import { handleCloseRequest, type DismissGuard } from "./dismiss-guard";
import { UnsavedWorkProvider, useUnsavedWorkRegistry } from "./unsaved-work";

/**
 * Right-side drawer preset over the Sheet primitive — for quick-view / edit-in-
 * context (e.g. an attendance Mark panel) where keeping the underlying list
 * visible beats a centered modal. Controlled.
 */
export function Drawer({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  side = "right",
  className,
  hasUnsavedWork = false,
  isBusy = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  side?: "left" | "right";
  className?: string;
} & DismissGuard) {
  /* Whatever the caller knows, plus whatever the form inside reports: Escape
     and the backdrop do not throw away typed work. */
  const { registry, read } = useUnsavedWorkRegistry();
  const guard = (): DismissGuard => {
    const reported = read();
    return {
      hasUnsavedWork: hasUnsavedWork || reported.hasUnsavedWork,
      isBusy: isBusy || reported.isBusy,
    };
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next, details) =>
        handleCloseRequest(next, details, {
          close: () => onOpenChange(false),
          ...guard(),
        })
      }
    >
      <SheetContent
        side={side}
        className={cn("w-full gap-0 sm:max-w-md", className)}
      >
        <SheetHeader className="border-b">
          <SheetTitle>{title}</SheetTitle>
          {description ? (
            <SheetDescription>{description}</SheetDescription>
          ) : null}
        </SheetHeader>
        <div className="flex-1 overflow-y-auto p-4">
          <UnsavedWorkProvider registry={registry}>
            {children}
          </UnsavedWorkProvider>
        </div>
        {footer ? (
          <div className="flex items-center justify-end gap-2 border-t p-4">
            {footer}
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
