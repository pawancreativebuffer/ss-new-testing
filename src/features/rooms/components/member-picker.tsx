"use client";

/**
 * Who belongs in this room, ticked off the school's own roll.
 *
 * This sits on the room's form — where the room is made and where it is
 * changed — and not on the page that shows it. A room is read there and
 * decided here; the two used to be the same screen, and a page for reading
 * carrying buttons that move children around is how somebody moves one by
 * accident.
 */
import { useMemo, useState } from "react";
import { Check, Search } from "lucide-react";

import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface AssignablePerson {
  id: number;
  name: string | null;
}

export function MemberPicker({
  label,
  hint,
  everyone,
  chosen,
  onChange,
  isLoading,
}: {
  label: string;
  hint: string;
  everyone: AssignablePerson[];
  chosen: number[];
  onChange: (next: number[]) => void;
  isLoading: boolean;
}) {
  const [search, setSearch] = useState("");

  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return everyone;
    return everyone.filter((person) =>
      (person.name ?? "").toLowerCase().includes(needle),
    );
  }, [everyone, search]);

  const toggle = (id: number) =>
    onChange(
      chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id],
    );

  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <Label>{label}</Label>
        <span className="text-[12px] text-muted-foreground">
          {chosen.length} chosen
        </span>
      </div>
      <p className="text-[12px] text-muted-foreground">{hint}</p>

      <div className="relative">
        <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={`Search ${label.toLowerCase()}`}
          className="pl-9"
        />
      </div>

      <div className="max-h-56 overflow-y-auto rounded-control border border-border">
        {isLoading ? (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">
            Loading…
          </p>
        ) : shown.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">
            {everyone.length === 0
              ? "Nobody to choose from yet."
              : "Nobody by that name."}
          </p>
        ) : (
          shown.map((person) => {
            const on = chosen.includes(person.id);
            return (
              <button
                key={person.id}
                type="button"
                onClick={() => toggle(person.id)}
                aria-pressed={on}
                className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-muted/50"
              >
                <span
                  className={cn(
                    "flex size-4 shrink-0 items-center justify-center rounded-[5px] border",
                    on
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border",
                  )}
                >
                  {on ? <Check className="size-3" /> : null}
                </span>
                <span className="truncate">{person.name ?? "Unnamed"}</span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
