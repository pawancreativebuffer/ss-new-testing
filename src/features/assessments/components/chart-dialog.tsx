"use client";

/**
 * Student Score Chart — the legacy Goal-detail "View Chart" modal (ApexCharts bar of each
 * student's final assessment score %). Rendered as a dependency-free CSS bar chart from
 * `taskChartDataAction` ({ chartDataName, chartDataScore }).
 */
import { useEffect, useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import { taskChartDataAction } from "../actions";

export function ChartDialog({
  open,
  onOpenChange,
  taskId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  taskId: number;
}) {
  const [names, setNames] = useState<string[]>([]);
  const [scores, setScores] = useState<number[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      const data = await taskChartDataAction(taskId);
      if (!cancelled) {
        setNames(data.chartDataName);
        setScores(data.chartDataScore);
        setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [open, taskId]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="z-[60] sm:max-w-[450px]"
        overlayClassName="z-[60] bg-black/50"
      >
        <DialogHeader>
          <DialogTitle>Student Score Chart</DialogTitle>
        </DialogHeader>
        {loading ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Loading…
          </p>
        ) : names.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No assessment scores to chart yet.
          </p>
        ) : (
          <div className="flex h-72 items-end gap-3 overflow-x-auto border-b border-l p-4">
            {names.map((name, i) => {
              const score = scores[i] ?? 0;
              return (
                <div
                  key={`${name}-${i}`}
                  className="flex h-full min-w-16 flex-1 flex-col items-center justify-end gap-1"
                >
                  <span className="text-xs font-medium">{score}%</span>
                  <div
                    className="w-8 rounded-t bg-primary transition-all"
                    style={{ height: `${Math.max(2, score)}%` }}
                    title={`${name}: ${score}%`}
                  />
                  <span className="max-w-16 truncate text-xs text-muted-foreground">
                    {name}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
