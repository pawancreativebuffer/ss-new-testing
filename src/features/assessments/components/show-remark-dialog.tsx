"use client";

/**
 * Show Remark — read-only view of a kid's assessment trials for one goal (legacy Goal-detail
 * "Show Remark" modal in `tasks/show.blade.php`). Renders a table with the legacy column
 * headings **Trail · Assessments · Remarks** (note: the legacy spelling is "Trail"). Opened by
 * the per-row eye/view button. Falls back to a message when the kid has no recorded trials.
 */
import { useEffect, useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import { getTrialsAction } from "../actions";

/** Ordinal label for a trial position (legacy First/Second/Third). */
const TRAIL_LABELS = ["First", "Second", "Third"] as const;

interface TrialRow {
  id: number;
  assessments: string | null;
  remarks: string | null;
}

export function ShowRemarkDialog({
  open,
  onOpenChange,
  kidId,
  kidAssessmentId,
  title,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kidId: number;
  kidAssessmentId: number | null;
  title: string;
}) {
  const [rows, setRows] = useState<TrialRow[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const load = async () => {
      if (!kidAssessmentId) {
        if (!cancelled) setRows([]);
        return;
      }
      setLoading(true);
      const trials = await getTrialsAction(kidId, kidAssessmentId);
      if (!cancelled) {
        setRows(
          trials.map((t) => ({
            id: t.id,
            assessments: t.assessments,
            remarks: t.remarks,
          })),
        );
        setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [open, kidId, kidAssessmentId]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="z-[60] sm:max-w-lg"
        overlayClassName="z-[60] bg-black/50"
      >
        <DialogHeader>
          <DialogTitle className="text-destructive">Show Remark</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">{title}</p>
        {/* The app's card per attempt: which attempt it was, what was
            recorded, and the remark under it. */}
        {rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {loading ? "Loading…" : "No remarks recorded."}
          </p>
        ) : (
          <ul className="space-y-2.5">
            {rows.map((r, i) => (
              <li
                key={r.id}
                className="rounded-control border border-border px-3.5 py-3"
              >
                <p className="mb-2 text-[12px] font-bold tracking-wide text-muted-foreground uppercase">
                  {TRAIL_LABELS[i] ?? `Trail ${i + 1}`} attempt
                </p>
                <p className="text-[15px] font-bold">
                  {r.assessments ?? "Not recorded"}
                </p>
                {r.remarks ? (
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    {r.remarks}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
