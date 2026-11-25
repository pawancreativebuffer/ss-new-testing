"use client";

/**
 * A member of staff's own payroll, read as a month.
 *
 * The office's table exists because it is reading forty people at once; reading
 * one person is a different question — "what have I worked, and what does it
 * come to" — and it is asked about a month. The month itself is the shared one
 * the office opens out of a range's row, so the two never drift apart. All that
 * is added here is the one thing still worth choosing: which days to show.
 */
import { useState } from "react";

import { FilterField, FilterMenu } from "@/shared/ui";
import { FormSelect } from "@/shared/ui/form-select";

import { PayrollMonth } from "./payroll-month";

const STATUS_FILTER = [
  { value: "all", label: "All" },
  { value: "completed", label: "Completed" },
  { value: "not completed", label: "Not Completed" },
];

export function MyPayrollCalendar() {
  const [timestatus, setTimestatus] = useState("all");

  return (
    <div className="space-y-5 rounded-card-lg border border-border/70 bg-card p-4 shadow-card sm:p-5">
      <div className="flex justify-end">
        <FilterMenu
          values={{ timestatus }}
          defaults={{ timestatus: "all" }}
          onApply={(next) => setTimestatus(next.timestatus)}
        >
          {(draft, set) => (
            <FilterField label="Status">
              <FormSelect
                value={draft.timestatus}
                onChange={(v) => set("timestatus", v)}
                options={STATUS_FILTER}
                className="w-full"
              />
            </FilterField>
          )}
        </FilterMenu>
      </div>

      <PayrollMonth timestatus={timestatus} />
    </div>
  );
}
