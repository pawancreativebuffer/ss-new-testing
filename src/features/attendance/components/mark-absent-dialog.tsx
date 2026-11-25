"use client";

/**
 * Mark a student as absent for a date (legacy `openMarkAbsentModal` / `markAbsent`,
 * CLAUDE.md §4). Captures the absent date (prefilled), time, and a required note, then calls
 * `markStudentAbsentAction`.
 */
import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FieldError } from "@/shared/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/side-dialog";

import { markStudentAbsentAction } from "../actions";
import type { StudentAttendanceItem } from "../types";

export function MarkAbsentDialog({
  student,
  date,
  open,
  onOpenChange,
  onDone,
}: {
  student: StudentAttendanceItem | null;
  date: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const [absentTime, setAbsentTime] = useState("");
  const [note, setNote] = useState("");
  /* Every complaint this form has, by the field it belongs to. */
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isPending, startTransition] = useTransition();

  if (!student) return null;

  const reset = () => {
    setAbsentTime("");
    setNote("");
    setErrors({});
  };

  const submit = () => {
    const found: Record<string, string> = {};
    if (!absentTime) found.time = "Pick the time.";
    if (!note.trim()) found.note = "Say why they are absent.";

    setErrors(found);
    if (Object.keys(found).length > 0) return;
    startTransition(async () => {
      const res = await markStudentAbsentAction({
        student_id: student.kid_id,
        date,
        absent_time: absentTime,
        absent_note: note.trim(),
      });
      if (res.ok) {
        toast.success(`${student.name ?? "Student"} marked absent.`);
        onOpenChange(false);
        reset();
        onDone();
      } else {
        toast.error(res.error);
      }
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Mark Student as Absent</DialogTitle>
          <DialogDescription>
            {student.name ?? "Student"} — {date}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="abs-date">Date</Label>
              <Input id="abs-date" type="date" value={date} disabled />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="abs-time">
                Time <span className="text-destructive">*</span>
              </Label>
              <Input
                id="abs-time"
                type="time"
                value={absentTime}
                onChange={(e) => setAbsentTime(e.target.value)}
                aria-invalid={!!errors.time}
              />
              <FieldError>{errors.time}</FieldError>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="abs-note">
              Note <span className="text-destructive">*</span>
            </Label>
            <Textarea
              id="abs-note"
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Reason for absence"
              aria-invalid={!!errors.note}
            />
            <FieldError>{errors.note}</FieldError>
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
          <Button type="button" onClick={submit} disabled={isPending}>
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
