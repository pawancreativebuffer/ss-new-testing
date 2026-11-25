"use client";

/**
 * Student assessment detail — the legacy AssessmentController `show` screen (CLAUDE.md §4):
 * student header + period selector, a goals table (skill, goal, result, trials, score) with
 * a per-goal trial recorder, and an editable Summary Notes section. The PDF button streams
 * the period-scoped assessment report from `/api/assessments/download/:kidId`.
 */
import { useState } from "react";
import dynamic from "next/dynamic";
import { useQuery } from "@tanstack/react-query";
import { ClipboardEdit, FileDown } from "lucide-react";
import { toast } from "sonner";

import { useCan } from "@/providers/auth-provider";
import { Button, buttonVariants } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { FormSelect, useOnce } from "@/shared/ui";

import {
  getStudentAssessmentAction,
  listPeriodsAction,
  updateSummaryAction,
} from "../actions";
import type { AssessmentRow } from "../types";

// Lazy-loaded modal: shipped in its own client chunk, fetched on demand instead of in the parent's bundle.
const TrialEditorDialog = dynamic(() =>
  import("./trial-editor-dialog").then((m) => m.TrialEditorDialog),
);

export function AssessmentDetailView({
  kidId,
  onSaved,
}: {
  kidId: number;
  /**
   * Told once the summary notes are saved — the last thing this view has to
   * write, so a panel it was opened in can close itself on the way out. The
   * standalone page passes nothing and stays where it is. Recording a goal's
   * trials is its own dialog and does not reach for this.
   */
  onSaved?: () => void;
}) {
  const [period, setPeriod] = useState<string | undefined>(undefined);
  const [editing, setEditing] = useState<AssessmentRow | null>(null);
  /* Recording trials and the summary is Write on Assessments for a written
     role; Read only looks. */
  const canWrite = useCan("goal_assessments", "write") ?? true;
  const [summary, setSummary] = useState<string>("");
  const [summaryDirty, setSummaryDirty] = useState(false);

  const { data: periods = [] } = useQuery({
    queryKey: ["assessment-periods"],
    queryFn: () => listPeriodsAction(),
  });

  const { data, refetch } = useQuery({
    queryKey: ["student-assessment", kidId, period],
    queryFn: async () => {
      const res = await getStudentAssessmentAction(kidId, { period });
      if (res && !summaryDirty) setSummary(res.header.summary ?? "");
      return res;
    },
  });

  const header = data?.header;
  const rows = data?.rows ?? [];

  const [saveSummary, isSaving] = useOnce(async () => {
    const res = await updateSummaryAction({ id: kidId, summary });
    if (res.ok) {
      toast.success("Summary saved.");
      setSummaryDirty(false);
      onSaved?.();
    } else {
      toast.error(res.error);
    }
  });

  /* 0–100 for the bar; the score comes back as "40%" or as nothing at all. */
  const scoreValue = (score: string | null | undefined) => {
    const n = Number.parseInt(score ?? "", 10);
    return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 0;
  };

  return (
    <div className="space-y-4">
      <dl className="rounded-control border border-border px-4">
        <div className="flex items-start justify-between gap-4 py-3">
          <dt className="text-xs text-muted-foreground">Guardian</dt>
          <dd className="text-right text-[14px] font-semibold">
            {header?.guardian_name ?? "—"}
          </dd>
        </div>
        <div className="flex items-start justify-between gap-4 border-t border-border py-3">
          <dt className="text-xs text-muted-foreground">Staff</dt>
          <dd className="text-right text-[14px] font-semibold">
            {header?.teacher_name ?? "—"}
          </dd>
        </div>
      </dl>

      <div className="flex items-center gap-2">
        <FormSelect
          value={period ?? periods[0]?.value ?? ""}
          onChange={(v) => setPeriod(v)}
          options={periods.map((p) => ({ value: p.value, label: p.label }))}
          className="flex-1"
        />
        <a
          className={buttonVariants({ variant: "outline" })}
          href={`/api/assessments/download/${kidId}${
            (period ?? periods[0]?.value)
              ? `?period=${period ?? periods[0]?.value}`
              : ""
          }`}
        >
          <FileDown className="size-4" /> PDF
        </a>
      </div>

      {/* One card a goal — the app's own row: what it is, how far it has got,
          and the attempt recorder. A six-column table in a panel meant reading
          the last three through a scrollbar. */}
      {rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">
          No goals in this period.
        </p>
      ) : (
        <ul className="space-y-2.5">
          {rows.map((r) => {
            const value = scoreValue(r.score);
            return (
              <li
                key={r.task_id}
                className="rounded-control border border-border px-3.5 py-3"
              >
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold">
                      {r.task_name ?? "Goal"}
                    </p>
                    <p className="mt-0.5 truncate text-[12px] text-muted-foreground">
                      {r.skill_name ?? "No type"} ·{" "}
                      {`${r.assessments_trial} ${
                        r.assessments_trial === 1 ? "trial" : "trials"
                      }`}
                    </p>
                  </div>
                  <span className="text-sm font-bold">{r.score}</span>
                  {canWrite ? (
                    <Button
                      variant="soft-success"
                      size="icon"
                      className="size-8 shrink-0 rounded-chip"
                      title="Record"
                      aria-label={`Record ${r.task_name ?? "goal"}`}
                      onClick={() => setEditing(r)}
                    >
                      <ClipboardEdit className="size-4" />
                    </Button>
                  ) : null}
                </div>

                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-success"
                    style={{ width: `${value}%` }}
                  />
                </div>

                {r.assessments ? (
                  <p className="mt-2 text-[12px] text-muted-foreground">
                    Last recorded:{" "}
                    <span className="font-bold text-foreground">
                      {r.assessments}
                    </span>
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <div className="space-y-2">
        <h3 className="text-sm font-bold">Summary Notes</h3>
        <Textarea
          value={summary}
          onChange={(e) => {
            setSummary(e.target.value);
            setSummaryDirty(true);
          }}
          rows={4}
          readOnly={!canWrite}
        />
        {canWrite ? (
          <div className="flex justify-end">
            <Button onClick={saveSummary} disabled={isSaving || !summaryDirty}>
              Save Summary
            </Button>
          </div>
        ) : null}
      </div>

      {editing ? (
        <TrialEditorDialog
          open={editing !== null}
          onOpenChange={(open) => !open && setEditing(null)}
          kidId={kidId}
          taskId={editing.task_id}
          kidAssessmentId={editing.kidAssessment_id}
          title={`${header?.name ?? "Student"} — ${editing.task_name ?? "Goal"}`}
          onSaved={() => refetch()}
        />
      ) : null}
    </div>
  );
}
