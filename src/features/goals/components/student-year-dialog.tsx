"use client";

/**
 * A child's whole year, the way the school's workbook holds it.
 *
 * The workbook is one sheet per goal, every quarter side by side, every day's
 * answer in its row and a chart on each sheet. This is that workbook on
 * screen: a tab per goal (the fixed goal last, as on every sheet), and in each
 * tab the year as a line, the chosen quarter as bars, and the full sheet of
 * answers underneath. Only the open tab is fetched; a tab opened once stays.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import { getReportAction } from "../actions";
import {
  GoalQuarterBars,
  GoalSheetGrid,
  GoalYearChart,
} from "./goal-sheet-grid";

export interface YearGoalTab {
  id: number;
  name: string;
  /** The assessment it was given under, to tell two of the same goal apart. */
  assessment: string | null;
  is_fixed: boolean;
}

export function StudentYearDialog({
  studentName,
  yearName,
  goals,
  open,
  onOpenChange,
}: {
  studentName: string;
  yearName: string;
  goals: YearGoalTab[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const ordered = [...goals].sort(
    (a, b) => Number(a.is_fixed) - Number(b.is_fixed) || a.id - b.id,
  );
  const [picked, setPicked] = useState<number | null>(null);
  const active = ordered.find((goal) => goal.id === picked) ?? ordered[0];

  const reportQuery = useQuery({
    queryKey: ["goal-report", active?.id],
    queryFn: () => getReportAction(active!.id),
    enabled: open && Boolean(active),
  });
  const report =
    reportQuery.data && !("error" in reportQuery.data)
      ? reportQuery.data
      : null;
  const loadError =
    reportQuery.data && "error" in reportQuery.data
      ? reportQuery.data.error
      : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[95vw] data-[side=right]:sm:max-w-[95vw]">
        <DialogHeader>
          <DialogTitle>
            {studentName} — {yearName}
          </DialogTitle>
        </DialogHeader>

        {ordered.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No goals were given to {studentName} in {yearName}.
          </p>
        ) : (
          <div className="space-y-5">
            {/* One tab per goal — the workbook's sheet tabs. */}
            <div className="flex gap-1 overflow-x-auto border-b">
              {ordered.map((goal) => (
                <button
                  key={goal.id}
                  type="button"
                  onClick={() => setPicked(goal.id)}
                  className={cn(
                    "-mb-px shrink-0 border-b-2 px-3 py-2 text-left text-sm",
                    goal.id === active?.id
                      ? "border-primary font-semibold text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {goal.name}
                  {goal.assessment ? (
                    <span className="block text-[11px] font-normal text-muted-foreground">
                      {goal.assessment}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>

            {loadError ? (
              <div className="space-y-2 rounded-md border p-4 text-sm">
                <p>{loadError}</p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void reportQuery.refetch()}
                >
                  Try again
                </Button>
              </div>
            ) : !report ? (
              <div className="space-y-3">
                <Skeleton className="h-6 w-2/3" />
                <Skeleton className="h-60 w-full" />
                <Skeleton className="h-60 w-full" />
              </div>
            ) : (
              <div className="space-y-6">
                <p className="text-sm text-muted-foreground">
                  {report.statement}
                </p>
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold">
                    The year, week by week
                  </h3>
                  <GoalYearChart report={report} />
                </section>
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold">
                    A quarter, day by day
                  </h3>
                  <GoalQuarterBars report={report} />
                </section>
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold">Every answer</h3>
                  <GoalSheetGrid report={report} />
                </section>
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          {ordered.length > 0 ? (
            <Button
              variant="outline"
              onClick={() =>
                window.open(
                  `/api/goals/export?ids=${ordered.map((goal) => goal.id).join(",")}`,
                  "_blank",
                )
              }
            >
              <Download className="size-4" />
              Whole year as Excel
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
