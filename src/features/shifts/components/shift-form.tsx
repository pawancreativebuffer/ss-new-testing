"use client";

/**
 * Add or rename a shift — the app's sheet, field for field.
 *
 * A name, then the two times; the hours are read back from them rather than
 * asked for. Editing shows the times as a line of text and takes only the name:
 * hours already worked were recorded against those times.
 */
import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useForm, useWatch, type FieldPath } from "react-hook-form";
import { toast } from "sonner";

import { ROUTES } from "@/config/routes";
import { durationMinutes, parseTimeToMinutes } from "@/lib/time";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCloseAfterSave } from "@/shared/ui/route-drawer";
import { useUnsavedWork } from "@/shared/ui/unsaved-work";

import { createShiftAction, updateShiftAction } from "../actions";
import { shiftFormSchema } from "../schemas";
import type { ShiftDetail } from "../types";

interface FormValues {
  name: string;
  start_time: string;
  end_time: string;
  shift_hours: string;
}

function buildDefaults(initial: ShiftDetail | null): FormValues {
  return {
    name: initial?.name ?? "",
    start_time: initial?.start_time ?? "",
    end_time: initial?.end_time ?? "",
    shift_hours:
      initial?.shift_hours != null ? String(initial.shift_hours) : "",
  };
}

export function ShiftForm({
  mode,
  shiftId,
  initial = null,
  embedded = false,
  onSuccess,
  onCancel,
}: {
  mode: "create" | "edit";
  shiftId?: number;
  initial?: ShiftDetail | null;
  /** When rendered inside a dialog: suppress page navigation and use the callbacks below. */
  embedded?: boolean;
  onSuccess?: () => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const closeAfterSave = useCloseAfterSave();
  const queryClient = useQueryClient();
  const [isPending, startTransition] = useTransition();
  const isEdit = mode === "edit";

  const form = useForm<FormValues>({ defaultValues: buildDefaults(initial) });
  /* The panel this form sits in reads these before it lets Escape or a press
     on the backdrop close it — a half-filled form is not something to throw
     away on a stray keypress, and a save in flight even less so. */
  useUnsavedWork({ isDirty: form.formState.isDirty, isSaving: isPending });

  const errors = form.formState.errors;

  // Auto-derive whole-hour `shift_hours` from the two times (create mode only).
  const [start, end] = useWatch({
    control: form.control,
    name: ["start_time", "end_time"],
  });
  useEffect(() => {
    if (isEdit) return;
    const s = parseTimeToMinutes(start);
    const e = parseTimeToMinutes(end);
    if (s === null || e === null) {
      form.setValue("shift_hours", "");
      return;
    }
    /* Rounded to the hour, as the app does — a shift of 8h30 is filed as 9,
       and the schema allows the half-hour either way. */
    form.setValue(
      "shift_hours",
      String(Math.round(durationMinutes(s, e) / 60)),
    );
  }, [start, end, isEdit, form]);

  const hoursValue = useWatch({ control: form.control, name: "shift_hours" });
  const hoursLabel = hoursValue ? `${hoursValue}h` : "";

  const onSubmit = form.handleSubmit((values) => {
    if (isEdit) {
      startTransition(async () => {
        const res = await updateShiftAction(shiftId as number, {
          name: values.name,
        });
        if (res.ok) {
          toast.success("Shift updated.");
          /* Fire and forget: awaiting every query in the cache holds the
           panel open until the slowest of them answers. */
          void queryClient.invalidateQueries();
          if (embedded) {
            onSuccess?.();
          } else {
            closeAfterSave(ROUTES.schoolAdmin.shifts);
          }
        } else {
          if (res.fieldErrors) {
            for (const [key, message] of Object.entries(res.fieldErrors)) {
              form.setError(key as FieldPath<FormValues>, { message });
            }
          }
          toast.error(res.error);
        }
      });
      return;
    }

    const parsed = shiftFormSchema.safeParse(values);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        form.setError(issue.path.join(".") as FieldPath<FormValues>, {
          message: issue.message,
        });
      }
      return;
    }

    startTransition(async () => {
      const res = await createShiftAction(values);
      if (res.ok) {
        toast.success("Shift created.");
        /* Fire and forget: awaiting every query in the cache holds the
           panel open until the slowest of them answers. */
        void queryClient.invalidateQueries();
        if (embedded) {
          onSuccess?.();
        } else {
          closeAfterSave(ROUTES.schoolAdmin.shifts);
        }
      } else {
        if (res.fieldErrors) {
          for (const [key, message] of Object.entries(res.fieldErrors)) {
            form.setError(key as FieldPath<FormValues>, { message });
          }
        }
        toast.error(res.error);
      }
    });
  });

  return (
    <form
      onSubmit={onSubmit}
      className="flex flex-1 flex-col gap-4 [&>*]:shrink-0"
    >
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="name">
            Shift name <span className="text-destructive">*</span>
          </Label>
          <Input
            id="name"
            placeholder="Enter shift name"
            aria-invalid={!!errors.name}
            {...form.register("name")}
          />
          {errors.name ? (
            <p className="text-xs text-destructive">{errors.name.message}</p>
          ) : null}
        </div>

        {isEdit ? (
          /* The times are the record — hours already worked were counted
             against them, so only the name can change. */
          <p className="text-xs leading-5 text-muted-foreground">
            {initial?.start_time} – {initial?.end_time} · {initial?.shift_hours}
            h. Times cannot be changed: hours already worked were recorded
            against them. Add a new shift instead.
          </p>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="start_time">
                  Start time <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="start_time"
                  type="time"
                  aria-invalid={!!errors.start_time}
                  {...form.register("start_time")}
                />
                {errors.start_time ? (
                  <p className="text-xs text-destructive">
                    {errors.start_time.message}
                  </p>
                ) : null}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="end_time">
                  End time <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="end_time"
                  type="time"
                  aria-invalid={!!errors.end_time}
                  {...form.register("end_time")}
                />
                {errors.end_time ? (
                  <p className="text-xs text-destructive">
                    {errors.end_time.message}
                  </p>
                ) : null}
              </div>
            </div>

            {/* Read back, not asked for — the two times above decide it. */}
            <div className="space-y-1.5">
              <Label>Shift hours</Label>
              <div className="flex h-10 items-center rounded-control border border-input px-3 text-sm">
                {hoursLabel ? (
                  <span>{hoursLabel}</span>
                ) : (
                  <span className="text-muted-foreground">
                    Set both times and this fills itself
                  </span>
                )}
              </div>
              {errors.shift_hours ? (
                <p className="text-xs text-destructive">
                  {errors.shift_hours.message}
                </p>
              ) : null}
            </div>
          </>
        )}
      </div>

      <div className="mt-auto flex items-center justify-end gap-2 border-t border-border pt-4">
        <Button
          type="button"
          variant="outline"
          onClick={() => (embedded ? onCancel?.() : router.back())}
          disabled={isPending}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={isPending}>
          {isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
          {isEdit ? "Save name" : "Add shift"}
        </Button>
      </div>
    </form>
  );
}
