"use client";

/**
 * Update Remark — records assessment trials for the selected students of one goal (legacy
 * Goal-detail "Add Remark" modal in `tasks/show.blade.php`). Each selected kid gets up to 3
 * trials (First/Second/Third), each a result code + remark, under the legacy column headings
 * **Trail · Assessments · Remarks**. Saves all kids in one `saveAssessments` block (the action
 * already accepts an array of per-kid entries; the service enforces the ≤3-per-code cap).
 */
import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";

import { ASSESSMENT_CODES } from "@/config/constants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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

/** One selected student to record trials for. */
export interface RemarkKid {
  kidId: number;
  name: string;
  kidAssessmentId: number | null;
}

interface TrialRow {
  trailId: number | null;
  code: string;
  remark: string;
}

interface KidBlock {
  kid: RemarkKid;
  rows: TrialRow[];
}

const TRAIL_LABELS = ["First", "Second", "Third"] as const;
const EMPTY_ROW: TrialRow = { trailId: null, code: "", remark: "" };
const codeOptions = ASSESSMENT_CODES.map((c) => ({ value: c, label: c }));

export function RemarkEditorDialog({
  open,
  onOpenChange,
  taskId,
  kids,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  taskId: number;
  kids: RemarkKid[];
  onSaved?: () => void;
}) {
  const [blocks, setBlocks] = useState<KidBlock[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const load = async () => {
      const loaded = await Promise.all(
        kids.map(async (kid) => {
          const trials = kid.kidAssessmentId
            ? await getTrialsAction(kid.kidId, kid.kidAssessmentId)
            : [];
          const rows: TrialRow[] = trials.slice(0, 3).map((t) => ({
            trailId: t.id,
            code: t.assessments ?? "",
            remark: t.remarks ?? "",
          }));
          if (rows.length === 0) rows.push({ ...EMPTY_ROW });
          return { kid, rows };
        }),
      );
      if (!cancelled) setBlocks(loaded);
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [open, kids]);

  const setRow = (bi: number, ri: number, patch: Partial<TrialRow>) =>
    setBlocks((prev) =>
      prev.map((b, i) =>
        i === bi
          ? {
              ...b,
              rows: b.rows.map((r, j) => (j === ri ? { ...r, ...patch } : r)),
            }
          : b,
      ),
    );

  const addTrial = (bi: number) =>
    setBlocks((prev) =>
      prev.map((b, i) =>
        i === bi && b.rows.length < 3
          ? { ...b, rows: [...b.rows, { ...EMPTY_ROW }] }
          : b,
      ),
    );

  const [save, isPending] = useOnce(async () => {
    const entries = blocks
      .map((b) => {
        const active = b.rows.filter((r) => r.code);
        if (active.length === 0) return null;
        return {
          kid_id: b.kid.kidId,
          task_id: taskId,
          kidAssessment_id: b.kid.kidAssessmentId,
          kidAssessment_trail_id: active.map((r) => r.trailId),
          codes: active.map((r) => r.code),
          remarks: active.map((r) => r.remark || null),
        };
      })
      .filter((e): e is NonNullable<typeof e> => e !== null);

    if (entries.length === 0) {
      setError("Mark at least one trial.");
      return;
    }
    setError("");
    const res = await saveAssessmentsAction({ assessments: entries });
    if (res.ok) {
      toast.success("Remark has been added successfully.");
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
          <DialogTitle className="text-destructive">Add Remark</DialogTitle>
        </DialogHeader>

        {/* Legacy column headings for the trial grid. */}
        <div className="grid grid-cols-[6rem_1fr_1.5fr] items-center gap-3 rounded-md bg-muted/60 px-3 py-2 text-sm font-semibold">
          <span>Trail</span>
          <span>Assessments</span>
          <span>Remarks</span>
        </div>

        <div className="space-y-5">
          {blocks.map((block, bi) => (
            <div
              key={block.kid.kidId}
              className="space-y-2 rounded-lg border p-3"
            >
              <p className="text-sm font-medium">{block.kid.name}</p>
              {block.rows.map((row, ri) => (
                <div
                  key={ri}
                  className="grid grid-cols-[6rem_1fr_1.5fr] items-center gap-3"
                >
                  <span className="text-sm text-muted-foreground">
                    {TRAIL_LABELS[ri] ?? `Trail ${ri + 1}`}
                  </span>
                  <FormSelect
                    value={row.code}
                    onChange={(v) => setRow(bi, ri, { code: v })}
                    options={codeOptions}
                    placeholder="Result"
                  />
                  <Input
                    value={row.remark}
                    onChange={(e) => setRow(bi, ri, { remark: e.target.value })}
                    placeholder="Remarks"
                  />
                </div>
              ))}
              {block.rows.length < 3 ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => addTrial(bi)}
                >
                  <Plus className="size-4" /> Add
                </Button>
              ) : null}
            </div>
          ))}
        </div>

        <FieldError>{error}</FieldError>

        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            Cancel
          </DialogClose>
          <Button onClick={save} disabled={isPending}>
            {isPending ? "Saving…" : "Submit"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
