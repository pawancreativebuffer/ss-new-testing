"use client";

/**
 * Add In-Time / Out-Time log for a student (legacy `addIntimeLog` / `addouttimeLog` modals,
 * CLAUDE.md §4). In-time captures the check-in time + "Drop By Name" + signature; out-time
 * captures the check-out time + "Pick By Name" + signature. Posts `FormData` (a JSON
 * `payload` + the signature image file) to `markStudentAttendanceAction`.
 */
import { useRef, useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { ATTENDANCE_STATUS } from "@/config/constants";
import { dataUriToFile } from "@/lib/signature";
import { parseTimeToMinutes } from "@/lib/time";
import { uploadFailure, uploadToS3 } from "@/lib/upload";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError, useOnce } from "@/shared/ui";
import { handleCloseRequest } from "@/shared/ui/dismiss-guard";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import { markStudentAttendanceAction } from "../actions";
import type { StudentAttendanceItem } from "../types";
import { SignaturePad, type SignaturePadHandle } from "./signature-pad";

export type MarkTimeMode = "in" | "out";

export function MarkTimeDialog({
  mode,
  student,
  date,
  open,
  onOpenChange,
  onDone,
}: {
  mode: MarkTimeMode;
  student: StudentAttendanceItem | null;
  date: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const [time, setTime] = useState("");
  const [personName, setPersonName] = useState("");
  /* Every complaint this form has, by the field it belongs to. */
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isPending, startTransition] = useTransition();
  const sign = useRef<SignaturePadHandle>(null);

  const isIn = mode === "in";
  const title = isIn ? "Add In-Time Log" : "Add Out-Time Log";
  const timeLabel = isIn ? "In Time" : "Out Time";
  const nameLabel = isIn ? "Drop By Name" : "Pick By Name";

  const reset = () => {
    setTime("");
    setPersonName("");
    setErrors({});
    sign.current?.clear();
  };

  const submit = () => {
    if (!student) return;
    const uri = sign.current?.toDataURL();
    const found: Record<string, string> = {};

    if (!time) found.time = `Pick the ${timeLabel.toLowerCase()}.`;
    if (!personName.trim()) found.name = `Who is it — ${nameLabel}?`;
    // Out-time cannot be earlier than the recorded check-in time.
    if (!isIn && student.intime && time) {
      const inMins = parseTimeToMinutes(student.intime);
      const outMins = parseTimeToMinutes(time);
      if (inMins !== null && outMins !== null && outMins < inMins) {
        found.time = "This is before they were checked in.";
      }
    }
    if (!uri) found.sign = "Sign before saving.";

    setErrors(found);
    if (Object.keys(found).length > 0) return;

    const payload = {
      student_id: student.kid_id,
      date,
      status: ATTENDANCE_STATUS.PRESENT,
      intime: isIn ? time : null,
      outtime: isIn ? null : time,
      droped_by_name: isIn ? personName.trim() : null,
      picked_by_name: isIn ? null : personName.trim(),
    };
    const formData = new FormData();
    formData.set("payload", JSON.stringify(payload));

    startTransition(async () => {
      /*
       * The signature goes straight to S3, filed under the day it belongs to.
       *
       * A refused upload used to throw out of here and be caught by nobody, so
       * the panel sat with its button spinning over a signature that had gone
       * nowhere — and the day would have been marked without it.
       */
      try {
        formData.set(
          isIn ? "in_sign_key" : "out_sign_key",
          await uploadToS3(
            dataUriToFile(uri as string, isIn ? "in-sign.png" : "out-sign.png"),
            { category: "attendance", scope: payload.date },
          ),
        );
      } catch (uploadError) {
        toast.error(uploadFailure(uploadError));
        return;
      }
      const res = await markStudentAttendanceAction(formData);
      if (res.ok) {
        toast.success(
          `${isIn ? "In-Time" : "Out-Time"} attendance marked successfully.`,
        );
        onOpenChange(false);
        reset();
        onDone();
      } else {
        toast.error(res.error);
      }
    });
  };

  /* The guard belongs with the other hooks, above the early return below: a
     hook after it would not run on every render. */
  const [onSubmit] = useOnce(submit);

  if (!student) return null;

  return (
    <Dialog
      open={open}
      /* Escape and the backdrop do not throw away a signature: the parent is
         standing at the desk and cannot draw it twice. Cancel still does. */
      onOpenChange={(next, details) =>
        handleCloseRequest(next, details, {
          close: () => {
            reset();
            onOpenChange(false);
          },
          hasUnsavedWork: Boolean(
            time || personName.trim() || sign.current?.toDataURL(),
          ),
          isBusy: isPending,
        })
      }
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {student.name ?? "Student"} — {date}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="mt-time">
                {timeLabel} <span className="text-destructive">*</span>
              </Label>
              <Input
                id="mt-time"
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                aria-invalid={!!errors.time}
              />
              <FieldError>{errors.time}</FieldError>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mt-name">
                {nameLabel} <span className="text-destructive">*</span>
              </Label>
              <Input
                id="mt-name"
                value={personName}
                onChange={(e) => setPersonName(e.target.value)}
                placeholder="Name"
                aria-invalid={!!errors.name}
              />
              <FieldError>{errors.name}</FieldError>
            </div>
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
