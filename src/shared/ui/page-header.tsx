import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import { SectionTabs } from "@/components/layout/section-tabs";

import { BackButton } from "./back-button";

/**
 * The page's title, the line under it, and whatever the page does — the same
 * heading the dashboard greets you with, so every screen opens the same way.
 * `count` renders a subtle pill next to the title (e.g. total records).
 * When `backHref` is set, a consistent "Back" button is rendered above the title
 * (used on every detail / edit / create / settings / nested page).
 */
export function PageHeader({
  title,
  description,
  actions,
  center,
  count,
  backHref,
  align = "start",
  className,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  /** Sits in the middle of the band — a tab strip, say. */
  center?: ReactNode;
  count?: number | string;
  /** Parent/list route; renders a consistent Back button beside the title. */
  backHref?: string;
  /** "center" puts the title in the middle of the band, Back staying on the left. */
  align?: "start" | "center";
  className?: string;
}) {
  return (
    /*
      One band across the top of the page, the height of the header above it.

      The title sat in the page and the section's tabs in a strip of their own,
      so a screen opened with two stacked bars saying two halves of the same
      thing. They are one bar now: what this page is on the left, where else you
      can go inside the section on the right. The negative margins take it out
      to the edges of the content area — the band is the page's lid, not a card
      inside it.
    */
    <div
      data-slot="page-header"
      className={cn(
        "relative -mx-4 -mt-4 mb-4 flex min-h-16 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-card px-4 py-3 sm:-mx-5 sm:-mt-5 sm:px-5",
        className,
      )}
    >
      <div
        className={cn(
          "flex min-w-0 flex-1 items-center gap-3",
          align === "center" && "relative justify-center",
        )}
      >
        {backHref ? (
          <div className={cn(align === "center" && "absolute left-0")}>
            <BackButton fallbackHref={backHref} />
          </div>
        ) : null}
        <div className={cn("min-w-0", align === "center" && "text-center")}>
          <div className="flex items-center gap-2">
            <h1 className="truncate font-heading text-lg leading-tight font-bold tracking-tight sm:text-xl">
              {title}
            </h1>
            {count !== undefined ? (
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-muted px-1.5 text-xs font-medium text-muted-foreground tabular-nums">
                {count}
              </span>
            ) : null}
          </div>
          {description ? (
            <p className="mt-0.5 truncate text-[12px] text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>
      </div>

      {center ? (
        <div className="absolute left-1/2 -translate-x-1/2">{center}</div>
      ) : null}

      <div className="flex items-center gap-2">
        <SectionTabs />
        {actions}
      </div>
    </div>
  );
}
