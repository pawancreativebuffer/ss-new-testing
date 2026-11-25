import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * Clean label-over-value grid for detail pages — replaces the legacy bordered
 * `DetailRow` boxes. Use `<FieldGroup>` to wrap and `<Field>` per item.
 */
export function FieldGroup({
  children,
  columns = 2,
  className,
}: {
  children: ReactNode;
  /** Responsive column count on sm+ (1–4). */
  columns?: 1 | 2 | 3 | 4;
  className?: string;
}) {
  const cols = {
    1: "sm:grid-cols-1",
    2: "sm:grid-cols-2",
    3: "sm:grid-cols-2 lg:grid-cols-3",
    4: "sm:grid-cols-2 lg:grid-cols-4",
  }[columns];

  return (
    <dl className={cn("grid grid-cols-1 gap-x-6 gap-y-4", cols, className)}>
      {children}
    </dl>
  );
}

export function Field({
  label,
  children,
  className,
}: {
  label: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {label}
      </dt>
      <dd className="mt-1 text-sm break-words text-foreground">
        {children ?? <span className="text-muted-foreground">—</span>}
      </dd>
    </div>
  );
}
