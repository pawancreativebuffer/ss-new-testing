import { Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";

/** Inline spinner. Use for buttons and small async regions. */
export function Loader({
  className,
  label = "Loading",
}: {
  className?: string;
  label?: string;
}) {
  return (
    <Loader2
      role="status"
      aria-label={label}
      className={cn("size-4 animate-spin text-muted-foreground", className)}
    />
  );
}

/** Full-height centered loader for page/section loading states. */
export function PageLoader({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex min-h-[40vh] w-full flex-col items-center justify-center gap-3">
      <Loader className="size-6" />
      <p className="text-sm text-muted-foreground">{label}</p>
    </div>
  );
}
