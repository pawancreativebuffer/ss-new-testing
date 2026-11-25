"use client";

/**
 * The filters of a list, behind one button.
 *
 * A toolbar used to carry them all in a row — "Start Month" and its input,
 * "End Month" and its input, a date, a select — which made the line above the
 * table longer than the table's own header and put a label in front of every
 * control. This is the app's filter sheet on the web: an icon that says how
 * many filters are on, a panel with the fields in it, and Reset and Apply at
 * the bottom.
 *
 * Nothing is filtered while the panel is open. The fields edit a draft; Apply
 * hands it back in one go, so the list is fetched once rather than on every
 * keystroke, and Cancel simply throws the draft away. Reset puts the list back
 * to unfiltered and closes, because that is the whole of what it is for.
 */
import { useState, type ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";

export function FilterMenu<F extends Record<string, unknown>>({
  values,
  defaults,
  onApply,
  children,
  label = "Filters",
  className,
}: {
  /** What the list is filtered by right now. */
  values: F;
  /** What "no filter" means — Reset writes these back. */
  defaults: F;
  onApply: (values: F) => void;
  /** The fields, given the draft and a way to change it. */
  children: (
    draft: F,
    set: <K extends keyof F>(key: K, value: F[K]) => void,
  ) => ReactNode;
  label?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<F>(values);

  const set = <K extends keyof F>(key: K, value: F[K]) =>
    setDraft((prev) => ({ ...prev, [key]: value }));

  /* How many of them are actually doing something — the number on the button. */
  const activeCount = Object.keys(defaults).filter((key) => {
    const now = values[key as keyof F];
    const base = defaults[key as keyof F];
    return now !== base && now !== "" && now !== null && now !== undefined;
  }).length;

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        /* Opening starts from what the list is actually filtered by, so a
           panel never shows a draft somebody abandoned last time. */
        if (next) setDraft(values);
        setOpen(next);
      }}
    >
      <DropdownMenuTrigger
        render={<Button variant="outline" className={cn("gap-2", className)} />}
      >
        <SlidersHorizontal className="size-4" />
        {label}
        {activeCount > 0 ? (
          <span className="inline-flex size-5 items-center justify-center rounded-chip bg-primary text-[12px] font-bold text-primary-foreground tabular-nums">
            {activeCount}
          </span>
        ) : null}
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="end"
        className="w-[min(22rem,calc(100vw-2rem))] p-0"
      >
        <div className="space-y-3 px-4 py-3">{children(draft, set)}</div>

        <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-3">
          {/* Reset clears the list, it does not merely clear the fields —
              pressing it and then having to press Apply is one step for a
              button whose whole point is to undo. */}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setDraft(defaults);
              onApply(defaults);
              setOpen(false);
            }}
          >
            Reset
          </Button>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                onApply(draft);
                setOpen(false);
              }}
            >
              Apply
            </Button>
          </div>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** One field inside the panel: its name, then the control under it. */
export function FilterField({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor} className="text-xs text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
}
