"use client";

/**
 * Edit Payroll Punch — allows School Admin to edit an existing attendance punch
 * (legacy `editAttLog` in `payrolls/show.blade.php` → `updateAtteAndPayroll`).
 * Allows updating in-time, out-time, leave type, remarks — and signing again,
 * which is required: the correction is what is being declared.
 */
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { dataUriToFile } from "@/lib/signature";
import { toTimeInputValue } from "@/lib/time";
import { uploadToS3 } from "@/lib/upload";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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

import { updatePayrollPunchAction } from "../actions";
import { PAYROLL_LEAVE_TYPES } from "../schemas";
import type { PayrollDetailRow } from "../types";
import { SignaturePad, type SignaturePadHandle } from "./signature-pad";

function EditPayrollContent({
  punch,
  onClose,
  onDone,
}: {
  punch: PayrollDetailRow;
  onClose: () => void;
  onDone: () => void;
}) {
  /* The record writes times for people ("08:30 AM"); a time control takes
     `HH:MM`. Read in, so the clock opens on the time already recorded. */
  const [intime, setIntime] = useState(
    punch.checkin && punch.checkin !== "N/A"
      ? toTimeInputValue(punch.checkin)
      : "",
  );
  const [outtime, setOuttime] = useState(
    punch.checkout && punch.checkout !== "N/A"
      ? toTimeInputValue(punch.checkout)
      : "",
  );
  const [leaveType, setLeaveType] = useState(punch.leave_type ?? "");
  const [remarks, setRemarks] = useState(punch.remarks ?? "");
  const [isPending, startTransition] = useTransition();
  const sign = useRef<SignaturePadHandle>(null);
  /* Every complaint this form has, by the field it belongs to. */
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = () => {
    const uri = sign.current?.toDataURL();
    const found: Record<string, string> = {};
    if (!intime.trim()) found.intime = "Pick the in-time.";
    if (!uri) found.sign = "Sign before saving.";

    setErrors(found);
    if (Object.keys(found).length > 0) return;

    const payload = {
      id: punch.id,
      teacher_id: punch.teacher_id,
      date: punch.date_raw,
      intime: intime.trim(),
      outtime: outtime.trim() || null,
      leavetype: leaveType || null,
      remarks: remarks.trim() || null,
    };

    const formData = new FormData();
    formData.set("payload", JSON.stringify(payload));

    startTransition(async () => {
      const file = dataUriToFile(
        uri as string,
        `${punch.date_raw}_edit_signature.png`,
      );
      formData.set("sign", file);
      try {
        const signKey = await uploadToS3(file, {
          category: "attendance",
          scope: punch.date_raw,
        });
        if (signKey) {
          formData.set("sign_key", signKey);
        }
      } catch {
        // fallback to form file directly
      }

      const res = await updatePayrollPunchAction(formData);
      if (res.ok) {
        toast.success("Attendance punch updated successfully.");
        onClose();
        onDone();
      } else {
        toast.error(res.error);
      }
    });
  };

  const [onSubmit] = useOnce(submit);

  return (
    <>
      <DialogHeader>
        <DialogTitle>Edit entry</DialogTitle>
        <DialogDescription>
          {punch.name ?? "Staff"}
          {punch.date ? ` · ${punch.date}` : ""}
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="edit-intime">
              In-Time <span className="text-destructive">*</span>
            </Label>
            <Input
              id="edit-intime"
              type="time"
              value={intime}
              onChange={(e) => setIntime(e.target.value)}
              aria-invalid={!!errors.intime}
            />
            <FieldError>{errors.intime}</FieldError>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-outtime">Out-Time</Label>
            <Input
              id="edit-outtime"
              type="time"
              value={outtime}
              onChange={(e) => setOuttime(e.target.value)}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label>Leave / attendance type</Label>
          <FormSelect
            value={leaveType}
            onChange={setLeaveType}
            options={PAYROLL_LEAVE_TYPES}
            placeholder="Select leave type…"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="edit-remarks">Remarks</Label>
          <Textarea
            id="edit-remarks"
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            placeholder="Add optional notes or justification…"
            rows={2}
          />
        </div>

        <div className="space-y-1.5">
          {/* Signed again, every time. A corrected time is its own declaration,
              and leaving it on the signature given for the time it replaces is
              what the school asked us to stop. */}
          <Label>
            Signature <span className="text-destructive">*</span>
          </Label>
          <SignaturePad ref={sign} height={140} />
          <FieldError>{errors.sign}</FieldError>
        </div>
      </div>

      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
        <Button onClick={onSubmit} disabled={isPending}>
          {isPending ? "Saving…" : "Save changes"}
        </Button>
      </DialogFooter>
    </>
  );
}

export function EditPayrollDialog({
  punch,
  open,
  onOpenChange,
  onDone,
}: {
  punch: PayrollDetailRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {punch && open ? (
          <EditPayrollContent
            key={`${punch.id}-${punch.date_raw}`}
            punch={punch}
            onClose={() => onOpenChange(false)}
            onDone={onDone}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
