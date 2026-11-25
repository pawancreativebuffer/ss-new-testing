"use client";

/**
 * Small coloured punctuality label shared by the payroll table — renders the legacy
 * Early / Late / On-Time / Not-Completed status with its "{h}h {m}m" magnitude
 * (CLAUDE.md §8), without the legacy inline-HTML colour spans.
 */
import type { StatusKind } from "@/lib/salary-calc";
import { cn } from "@/lib/utils";

const COLOR: Record<StatusKind, string> = {
  Early: "text-chart-2",
  "On-Time": "text-chart-2",
  Late: "text-destructive",
  "Not Completed": "text-destructive",
  "N/A": "text-muted-foreground",
};

export function PayrollStatus({
  kind,
  detail,
}: {
  kind: StatusKind;
  detail?: string;
}) {
  return (
    <span className={cn("text-sm", COLOR[kind])}>
      {kind}
      {detail ? <span className="ml-1 text-xs">({detail})</span> : null}
    </span>
  );
}
