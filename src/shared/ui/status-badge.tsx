import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

/**
 * Semantic status tone — the single vocabulary every module uses for state
 * chips (attendance, approval, paid/active, etc.). Maps onto the tokenized
 * Badge variants so status color lives in exactly one place.
 */
export type StatusTone =
  | "success"
  | "danger"
  | "info"
  | "warning"
  | "neutral"
  | "primary";

const DOT: Record<StatusTone, string> = {
  success: "bg-success",
  danger: "bg-danger",
  info: "bg-info",
  warning: "bg-warning",
  neutral: "bg-neutral",
  primary: "bg-primary",
};

const VARIANT = {
  success: "success",
  danger: "danger",
  info: "info",
  warning: "warning",
  neutral: "neutral",
  primary: "default",
} as const;

/** Status chip: a soft, tokenized pill with an optional leading status dot. */
export function StatusBadge({
  tone,
  children,
  dot = true,
  className,
}: {
  tone: StatusTone;
  children: ReactNode;
  /** Show the small leading status dot (default true). */
  dot?: boolean;
  className?: string;
}) {
  return (
    <Badge variant={VARIANT[tone]} className={cn("gap-1.5", className)}>
      {dot ? (
        <span
          className={cn("size-1.5 shrink-0 rounded-full", DOT[tone])}
          aria-hidden
        />
      ) : null}
      {children}
    </Badge>
  );
}
