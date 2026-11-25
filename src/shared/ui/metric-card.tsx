import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowUpRight, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Canonical KPI / stat tile used by the Dashboard and module summaries.
 * Tones map onto the tokenized status palette (single source of truth) — no
 * ad-hoc per-card colors. Renders as a link when `href` is provided.
 */
export type MetricTone =
  | "primary"
  | "success"
  | "danger"
  | "info"
  | "warning"
  | "neutral"
  | "cream";

const TONE: Record<MetricTone, { tile: string }> = {
  primary: { tile: "bg-primary/10 text-primary" },
  success: { tile: "bg-success-soft text-success-foreground" },
  danger: { tile: "bg-danger-soft text-danger-foreground" },
  info: { tile: "bg-info-soft text-info-foreground" },
  warning: { tile: "bg-warning-soft text-warning-foreground" },
  neutral: { tile: "bg-neutral-soft text-neutral-foreground" },
  // Warm cream badge (reference design) — the #FFF9E1 accent family.
  cream: { tile: "bg-canvas-accent text-warning-foreground" },
};

export interface MetricCardProps {
  label: string;
  value: ReactNode;
  icon: LucideIcon;
  tone?: MetricTone;
  /** Secondary line under the value (e.g. "82% of students · 3 late"). */
  sub?: ReactNode;
  href?: string;
  /** "hero" = prominent KPI; "stat" = compact volume count. */
  variant?: "hero" | "stat";
  className?: string;
}

export function MetricCard({
  label,
  value,
  icon: Icon,
  tone = "primary",
  sub,
  href,
  variant = "hero",
  className,
}: MetricCardProps) {
  const accent = TONE[tone];
  const hero = variant === "hero";

  const body = (
    <div
      className={cn(
        "relative h-full overflow-hidden bg-card shadow-card transition-all duration-200",
        // Hero = borderless, extra-rounded floating tile (reference). Stat keeps a hairline.
        hero
          ? "rounded-card-lg border border-transparent"
          : "rounded-lg border border-border",
        href &&
          "group-hover/metric:-translate-y-0.5 group-hover/metric:shadow-pop",
        className,
      )}
    >
      {hero ? (
        // Compact icon-first layout (reference): small round pastel icon, bold
        // value, short muted label. Low height so a full row fits on one line.
        <div className="flex flex-col p-3.5">
          <span
            className={cn(
              "flex size-9 shrink-0 items-center justify-center rounded-full transition-transform duration-200",
              href && "group-hover/metric:scale-110",
              accent.tile,
            )}
          >
            <Icon className="size-4" />
          </span>
          <p className="mt-2.5 font-heading text-2xl leading-none font-bold tracking-tight tabular-nums">
            {value}
          </p>
          <p className="mt-1 text-[12px] font-medium text-muted-foreground">
            {label}
          </p>
          {sub ? (
            <p className="mt-0.5 text-[12px] leading-tight text-muted-foreground">
              {sub}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="flex items-center gap-3 p-3">
          <span
            className={cn(
              "flex size-8 shrink-0 items-center justify-center rounded-lg",
              accent.tile,
            )}
          >
            <Icon className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs text-muted-foreground">{label}</p>
            <p className="font-heading text-base leading-tight font-semibold tabular-nums">
              {value}
            </p>
          </div>
          {href ? (
            <ArrowUpRight className="size-4 shrink-0 text-muted-foreground transition-colors duration-200 group-hover/metric:text-muted-foreground" />
          ) : null}
        </div>
      )}
    </div>
  );

  if (!href) return body;

  return (
    <Link
      href={href}
      className="group/metric block rounded-card-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
    >
      {body}
    </Link>
  );
}
