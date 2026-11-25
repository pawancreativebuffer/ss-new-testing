"use client";

/**
 * Consistent "Back" navigation used across every detail / edit / create / settings /
 * nested page. Prefers the browser history (so filters, search, sorting, pagination and
 * scroll position of the page we came from are restored — list state is URL-synced via
 * `usePaginatedList`, and Next.js restores scroll on history navigation). When there is no
 * in-app history to go back to (e.g. a deep link opened in a fresh tab), it falls back to
 * the given parent/list route.
 */
import type { ComponentProps } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

type ButtonProps = ComponentProps<typeof Button>;

export interface BackButtonProps {
  /** Parent/list route used when there is no browser history to return to. */
  fallbackHref: string;
  label?: string;
  className?: string;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
}

export function BackButton({
  fallbackHref,
  label = "Back",
  className,
  variant = "outline",
  size = "sm",
}: BackButtonProps) {
  const router = useRouter();

  const onClick = () => {
    // `history.length > 1` means the tab has somewhere to go back to within the app.
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push(fallbackHref);
    }
  };

  return (
    <Button
      type="button"
      /* Named so a page shown in a panel can hide it — the panel has its own
         close, and two ways out of one screen is one too many. */
      data-slot="back-button"
      variant={variant}
      size={size}
      onClick={onClick}
      className={cn("gap-1", className)}
    >
      <ArrowLeft className="size-4" />
      {label}
    </Button>
  );
}
