import type { ReactNode } from "react";

import { getInitials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

import { BackButton } from "./back-button";

/**
 * Entity header for detail pages — avatar/title, status chips, a meta line, and
 * right-aligned actions (Back / Edit / …). Consistent across Students, Staff,
 * Rooms, Incidents, etc. When `backHref` is set, a consistent Back button is
 * rendered above the card.
 */
export function DetailHeader({
  title,
  subtitle,
  imageUrl,
  badges,
  meta,
  actions,
  backHref,
  className,
}: {
  title: string;
  subtitle?: ReactNode;
  /** Avatar image; falls back to initials of `title`. */
  imageUrl?: string | null;
  /** Status chips (StatusBadge) shown next to the title. */
  badges?: ReactNode;
  /** Secondary meta line (e.g. "Admission #1024 · Sunflower Room"). */
  meta?: ReactNode;
  actions?: ReactNode;
  /** Parent/list route; renders a consistent Back button above the card. */
  backHref?: string;
  className?: string;
}) {
  const card = (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-lg border border-border bg-card p-4 shadow-card sm:flex-row sm:items-center sm:justify-between",
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        <Avatar className="size-12 shrink-0">
          {imageUrl ? <AvatarImage src={imageUrl} alt={title} /> : null}
          <AvatarFallback className="text-sm">
            {getInitials(title)}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-lg font-semibold tracking-tight">
              {title}
            </h1>
            {badges}
          </div>
          {subtitle ? (
            <p className="truncate text-sm text-muted-foreground">{subtitle}</p>
          ) : null}
          {meta ? (
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {meta}
            </p>
          ) : null}
        </div>
      </div>
      {actions ? (
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      ) : null}
    </div>
  );

  if (!backHref) return card;
  return (
    <div className="space-y-2">
      <BackButton fallbackHref={backHref} />
      {card}
    </div>
  );
}
