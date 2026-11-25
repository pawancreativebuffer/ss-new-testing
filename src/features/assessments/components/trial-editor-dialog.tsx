"use client";

/**
 * Trial editor — records up to 3 assessment trials (code + remark) for one Task × Kid,
 * mirroring the legacy assessment "remarks" modal + `store` payload (CLAUDE.md §4). On save
 * it posts a single `saveAssessments` block; the service enforces the ≤3-per-code cap.
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { ASSESSMENT_CODES } from "@/config/constants";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FieldError, FormSelect, useOnce } from "@/shared/ui";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import { getTrialsAction, saveAssessmentsAction } from "../actions";

interface Row {
  trailId: number | null;
  code: string;
  remark: string;
}

const EMPTY: Row = { trailId: null, code: "", remark: "" };
const codeOptions = ASSESSMENT_CODES.map((c) => ({ value: c, label: c }));

export function TrialEditorDialog({
  open,
  onOpenChange,
  kidId,
  taskId,
  kidAssessmentId,
  title,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kidId: number;
  taskId: number;
  kidAssessmentId: number | null;
  title: string;
  onSaved?: () => void;
}) {
  const [rows, setRows] = useState<Row[]>([EMPTY, EMPTY, EMPTY]);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const load = async () => {
      if (!kidAssessmentId) {
        if (!cancelled) setRows([EMPTY, EMPTY, EMPTY]);
        return;
      }
      const trials = await getTrialsAction(kidId, kidAssessmentId);
      const filled: Row[] = trials.slice(0, 3).map((t) => ({
        trailId: t.id,
        code: t.assessments ?? "",
        remark: t.remarks ?? "",
      }));
      while (filled.length < 3) filled.push(EMPTY);
      if (!cancelled) setRows(filled);
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [open, kidId, kidAssessmentId]);

  const setRow = (i: number, patch: Partial<Row>) =>
    setRows((prev) =>
      prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)),
    );

  const [save, isPending] = useOnce(async () => {
    const active = rows.filter((r) => r.code);
    if (active.length === 0) {
      setError("Mark at least one trial.");
      return;
    }
    setError("");
    const res = await saveAssessmentsAction({
      assessments: [
        {
          kid_id: kidId,
          task_id: taskId,
          kidAssessment_id: kidAssessmentId,
          kidAssessment_trail_id: active.map((r) => r.trailId),
          codes: active.map((r) => r.code),
          remarks: active.map((r) => r.remark || null),
        },
      ],
    });
    if (res.ok) {
      toast.success("Assessment saved.");
      onOpenChange(false);
      onSaved?.();
    } else {
      toast.error(res.error);
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          {rows.map((row, i) => (
            <div key={i} className="space-y-2 rounded-md border p-3">
              <div className="flex items-center gap-3">
                <Label className="w-16">Trial {i + 1}</Label>
                <FormSelect
                  value={row.code}
                  onChange={(v) => setRow(i, { code: v })}
                  options={codeOptions}
                  placeholder="Result"
                  className="w-32"
                />
              </div>
              <Textarea
                value={row.remark}
                onChange={(e) => setRow(i, { remark: e.target.value })}
                placeholder="Remarks (optional)"
                rows={2}
              />
            </div>
          ))}
        </div>

        <FieldError>{error}</FieldError>

        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            Cancel
          </DialogClose>
          <Button onClick={save} disabled={isPending}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
