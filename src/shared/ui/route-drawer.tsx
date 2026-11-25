"use client";

/**
 * A page shown as a panel over the page it was opened from.
 *
 * Opening a student, editing a shift, reading a medication log — each of those
 * is its own route, and each used to take the whole screen: you left the list,
 * looked, then came back and found your place again. Next's intercepting routes
 * let the same route render here instead, so the list stays where it was and
 * the record slides in beside it.
 *
 * Nothing about the page changes — it is the very same server component, header
 * and all. Closing is `router.back()`, which is what the browser's own Back
 * button does, so the two agree.
 *
 * A direct link (a bookmark, a refresh, a new tab) gets the panel too — each of
 * these routes carries a layout that puts it in one — so a record is a panel
 * wherever it is opened from, and never a page that swallows the screen.
 */
import { useCallback, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";

import { cn } from "@/lib/utils";
import { Sheet, SheetContent } from "@/components/ui/sheet";

import { handleCloseRequest } from "./dismiss-guard";
import { UnsavedWorkProvider, useUnsavedWorkRegistry } from "./unsaved-work";

export function RouteDrawer({
  children,
  className,
  fallbackHref,
  wide = false,
}: {
  children: ReactNode;
  className?: string;
  /**
   * Where closing goes when there is no history to go back to — a link opened
   * in a fresh tab. Without it the panel would simply refuse to close.
   */
  fallbackHref?: string;
  /** Force the wider, form-sized panel for a route that is not `/new` or `/edit`. */
  wide?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  /*
   * A form gets more room than a record.
   *
   * Reading a student is one column of label-and-answer lines; filling one in
   * is two fields to a row, and at 450px each of those is 200px. Creating and
   * editing are always the last word of the path, so the panel can tell which
   * it is without every route having to say so.
   */
  const isForm = wide || /\/(new|edit)$/.test(pathname);

  /*
   * What the form inside reports, read at the moment something tries to close.
   *
   * The panel used to go back on any request to close at all: Escape or a
   * mis-aimed click on the backdrop threw away a half-filled enrolment, and
   * mid-save it left the action finishing into a form that was no longer
   * there — so a refusal arrived as a toast with no fields left to correct.
   */
  const { registry, read } = useUnsavedWorkRegistry();

  const close = () => {
    const canGoBack =
      typeof window !== "undefined" && window.history.length > 1;
    if (canGoBack || !fallbackHref) router.back();
    else router.push(fallbackHref);
  };

  return (
    <Sheet
      open
      onOpenChange={(open, details) =>
        handleCloseRequest(open, details, { close, ...read() })
      }
    >
      <SheetContent
        side="right"
        /* No close button of its own: whatever the heading carries sits on the
           panel's right edge instead, and closing is the backdrop, Escape, or
           the browser's Back — which is what this panel is. */
        showCloseButton={false}
        className={cn(
          /* A record reads in one column; a form needs two fields in a row. */
          "flex w-full flex-col gap-0 p-0 sm:max-w-[450px] data-[side=right]:sm:max-w-[450px]",
          isForm && "sm:max-w-[600px] data-[side=right]:sm:max-w-[600px]",
          className,
        )}
      >
        {/*
          The page's own heading becomes the panel's: pinned to the top, a rule
          under it and the close button to its right — the same header every
          side panel in the product carries. The page's Back button is hidden;
          the panel's close does that job.
        */}
        {/*
          The same margin on both sides.

          The panel used to keep 48px clear on the right so the close button had
          somewhere to sit — but the padding was on the whole scroll area, so
          every card inside stopped short of the right edge while touching the
          left one. The gap belongs to the heading alone; everything below it
          runs the full width.
        */}
        {/*
          The page's heading band is flattened here: no rule, no colour, no
          negative margins reaching for edges the panel does not have — and the
          section's tabs, which belong to the screen behind, are hidden.
        */}
        <div className="flex min-h-0 flex-1 flex-col overflow-auto px-5 pt-0 [&_[data-slot=back-button]]:hidden [&_[data-slot=page-header]]:sticky [&_[data-slot=page-header]]:top-0 [&_[data-slot=page-header]]:z-20 [&_[data-slot=page-header]]:-mx-5 [&_[data-slot=page-header]]:mt-0 [&_[data-slot=page-header]]:mb-4 [&_[data-slot=page-header]]:min-h-0 [&_[data-slot=page-header]]:border-b [&_[data-slot=page-header]]:border-border [&_[data-slot=page-header]]:bg-popover [&_[data-slot=page-header]]:px-5 [&_[data-slot=page-header]]:py-4 [&_[data-slot=page-header]_nav]:hidden [&_[data-slot=page-header]>div:first-child]:gap-0 [&>div]:flex [&>div]:flex-1 [&>div]:flex-col [&>div>*]:shrink-0">
          <UnsavedWorkProvider registry={registry}>
            {children}
          </UnsavedWorkProvider>
          {/* The gap under the last thing in the panel.
              A scroll container drops its own bottom padding once the content
              overflows, so the space is an element in the flow instead — and a
              span, not a div: the rules above turn every direct div into a
              flex-1 child, which collapsed this one to nothing. */}
          <span aria-hidden className="block h-5 shrink-0" />
        </div>
      </SheetContent>
    </Sheet>
  );
}

/**
 * Where a form goes once its work is saved.
 *
 * Add and edit are routes here, shown as a panel over the list they were opened
 * from — so a form that stays put after a successful save leaves the panel
 * sitting there with nothing left to do, and the record it just wrote hidden
 * behind it. Saving takes you to the list instead: the panel closes because the
 * route it belongs to is gone, and the row is right there, up to date.
 *
 * The same call also works when the form was opened as a page of its own (a
 * refresh, a bookmark, a new tab) — it simply lands on the list.
 */
export function useCloseAfterSave() {
  const router = useRouter();
  return useCallback(
    (listHref: string) => {
      router.push(listHref);
      /* The list behind the panel was rendered before the save; ask the server
         for it again so the row that was just written is the one shown. */
      router.refresh();
    },
    [router],
  );
}
