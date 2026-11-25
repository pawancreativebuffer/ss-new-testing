import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * Consistent wrapper for a row of table filters — uniform gaps + wrap behavior.
 * Drop `<FormSelect>`s (or any control) inside; pairs with `ServerDataTable`'s
 * `filters` slot.
 */
export function FilterBar({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      {children}
    </div>
  );
}
