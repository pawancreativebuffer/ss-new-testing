"use client";

/**
 * Add Payroll — School-Admin dialog that records a teacher-day attendance punch and its salary
 * (legacy `payrolls/index.blade.php` "Add Payroll" modal → `storeAtteAndPayroll`, CLAUDE.md §4).
 * Captures Staff, Type (leave type), Date, In-Time, optional Out-Time, a required signature and
 * remarks, then posts `FormData` (JSON `payload` + signature image) to `storePayrollDayAction`.
 */
import { useRef, useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { dataUriToFile } from "@/lib/signature";
import { uploadToS3 } from "@/lib/upload";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FieldError, FormSelect, useOnce } from "@/shared/ui";
import { handleCloseRequest } from "@/shared/ui/dismiss-guard";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import { storePayrollDayAction } from "../actions";
import { PAYROLL_LEAVE_TYPES } from "../schemas";
import type { TeacherOption } from "../types";
import { SignaturePad, type SignaturePadHandle } from "./signature-pad";

/** Local `yyyy-MM-dd` for the default date (matches the legacy `date('Y-m-d')` default). */
function todayLocal(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function AddPayrollDialog({
  open,
  onOpenChange,
  teachers,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  teachers: TeacherOption[];
  onDone: () => void;
}) {
  const [teacherId, setTeacherId] = useState("");
  const [leaveType, setLeaveType] = useState("");
  const [date, setDate] = useState(todayLocal);
  const [intime, setIntime] = useState("");
  const [outtime, setOuttime] = useState("");
  const [remarks, setRemarks] = useState("");
  /* Every complaint this form has, by the field it belongs to. */
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isPending, startTransition] = useTransition();
  const sign = useRef<SignaturePadHandle>(null);

  const reset = () => {
    setTeacherId("");
    setLeaveType("");
    setDate(todayLocal());
    setIntime("");
    setOuttime("");
    setRemarks("");
    setErrors({});
    sign.current?.clear();
  };

  const submit = () => {
    /* Everything wrong at once, under the boxes that are wrong — a form that
       reveals its complaints one at a time is a form filled in twice. */
    const uri = sign.current?.toDataURL();
    const found: Record<string, string> = {};
    if (!teacherId) found.teacher = "Choose who this is for.";
    if (!date) found.date = "Pick the date.";
    if (!intime) found.intime = "Pick the in-time.";
    if (!uri) found.sign = "Sign before saving.";

    setErrors(found);
    if (Object.keys(found).length > 0) return;

    const file = dataUriToFile(uri as string, `${date}_in_signature.png`);
    const payload = {
      teacher_id: Number(teacherId),
      date,
      intime,
      outtime: outtime || null,
      leavetype: leaveType || null,
      remarks: remarks.trim() || null,
    };
    const formData = new FormData();
    formData.set("payload", JSON.stringify(payload));
    formData.set("sign", file);

    startTransition(async () => {
      try {
        const signKey = await uploadToS3(file, {
          category: "attendance",
          scope: date,
        });
        if (signKey) {
          formData.set("sign_key", signKey);
        }
      } catch (err) {
        console.warn(
          "[AddPayroll] Direct uploadToS3 fallback to form file:",
          err,
        );
      }
      const res = await storePayrollDayAction(formData);
      if (res.ok) {
        toast.success("Payroll added successfully.");
        onOpenChange(false);
        reset();
        onDone();
      } else if (res.field) {
        /* The server named a field — say it there, not in a corner. */
        setErrors({ [res.field]: res.error });
      } else {
        toast.error(res.error);
      }
    });
  };

  const [onSubmit] = useOnce(submit);

  return (
    <Dialog
      open={open}
      /* Escape and the backdrop do not throw away a signature or a filled-in
         punch; Cancel still does. */
      onOpenChange={(next, details) =>
        handleCloseRequest(next, details, {
          close: () => {
            reset();
            onOpenChange(false);
          },
          hasUnsavedWork: Boolean(
            teacherId ||
            leaveType ||
            intime ||
            outtime ||
            remarks.trim() ||
            sign.current?.toDataURL(),
          ),
          isBusy: isPending,
        })
      }
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add Payroll</DialogTitle>
          <DialogDescription>
            Record a teacher-day attendance punch and its salary.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ap-staff">
              Staff <span className="text-destructive">*</span>
            </Label>
            <FormSelect
              value={teacherId}
              onChange={setTeacherId}
              options={[
                { value: "", label: "Choose Staff" },
                ...teachers.map((t) => ({
                  value: String(t.id),
                  label: t.name ?? `#${t.id}`,
                })),
              ]}
            />
            <FieldError>{errors.teacher}</FieldError>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ap-type">Type</Label>
              <FormSelect
                value={leaveType}
                onChange={setLeaveType}
                options={[
                  { value: "", label: "Select type" },
                  ...PAYROLL_LEAVE_TYPES.map((t) => ({
                    value: t.value,
                    label: t.label,
                  })),
                ]}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ap-date">
                Date <span className="text-destructive">*</span>
              </Label>
              <Input
                id="ap-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                aria-invalid={!!errors.date}
              />
              <FieldError>{errors.date}</FieldError>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ap-intime">
                In-Time <span className="text-destructive">*</span>
              </Label>
              <Input
                id="ap-intime"
                type="time"
                value={intime}
                onChange={(e) => setIntime(e.target.value)}
                aria-invalid={!!errors.intime}
              />
              <FieldError>{errors.intime}</FieldError>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ap-outtime">Out-Time</Label>
              <Input
                id="ap-outtime"
                type="time"
                value={outtime}
                onChange={(e) => setOuttime(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ap-remarks">Remarks</Label>
            <Textarea
              id="ap-remarks"
              rows={4}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Optional notes"
            />
          </div>

          <div className="space-y-1.5">
            <Label>
              Sign <span className="text-destructive">*</span>
            </Label>
            <SignaturePad ref={sign} />
            <FieldError>{errors.sign}</FieldError>
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isPending}
          >
            Cancel
          </Button>
          <Button type="button" onClick={onSubmit} disabled={isPending}>
            {isPending ? (
              <Loader2 className="mr-2 size-4 animate-spin" />
            ) : null}
            Submit
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
