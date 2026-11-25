"use client";

/**
 * Assign the staff member who administers a medication (legacy `medicineAdmin` modal —
 * CLAUDE.md §4, Phase 5c). Picks a teacher and sets `kid_medications.medication_given_by`.
 * On success the dialog reports the assigned teacher name back to the caller.
 */
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { FieldError, FormSelect, useOnce } from "@/shared/ui";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";
import type { SelectOption } from "@/types";

import { assignMedicineAdminAction } from "../actions";

export function AssignMedicineAdminDialog({
  open,
  onOpenChange,
  studentId,
  medicationId,
  medicationName,
  teachers,
  onAssigned,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  studentId: number;
  medicationId: number;
  medicationName: string | null;
  teachers: SelectOption[];
  onAssigned?: (teacherName: string) => void;
}) {
  const [givenBy, setGivenBy] = useState<string>("");
  const [error, setError] = useState("");

  const [onSubmit, isPending] = useOnce(async () => {
    if (!givenBy) {
      setError("Choose who gives this medication.");
      return;
    }
    setError("");
    const result = await assignMedicineAdminAction({
      student_id: studentId,
      kid_medication_id: medicationId,
      medicine_given_by: Number(givenBy),
    });
    if (result.ok) {
      toast.success("Medicine admin updated successfully.");
      onAssigned?.(result.data.teacher_name);
      onOpenChange(false);
    } else {
      toast.error(result.error);
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Assign medicine admin</DialogTitle>
          <DialogDescription>
            Choose the staff member responsible for administering{" "}
            <strong>{medicationName ?? "this medication"}</strong>.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="medicine_given_by">Administered by</Label>
          <FormSelect
            id="medicine_given_by"
            value={givenBy}
            onChange={setGivenBy}
            options={teachers}
            placeholder="Select staff"
          />
          <FieldError>{error}</FieldError>
        </div>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            Cancel
          </DialogClose>
          <Button onClick={onSubmit} disabled={isPending}>
            {isPending ? (
              <Loader2 className="mr-2 size-4 animate-spin" />
            ) : null}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
