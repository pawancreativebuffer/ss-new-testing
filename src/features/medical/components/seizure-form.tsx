"use client";

/**
 * Seizure create/edit form. Fields mirror the legacy add/edit seizure form (CLAUDE.md §4,
 * Phase 5c): Student, Date, Start/End time, Type of Seizure, Antecedent, Postictal,
 * Medication Given. All required (legacy validator). On create it returns to the student's
 * logs; on edit it stays.
 */
import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Controller, useForm, type FieldPath } from "react-hook-form";
import { toast } from "sonner";

import { ROUTES } from "@/config/routes";
import { nowTimeInputValue } from "@/lib/time";
import { todayISO } from "@/lib/validations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { schoolToday } from "@/shared/school-day";
import { FormSelect } from "@/shared/ui";
import { useCloseAfterSave } from "@/shared/ui/route-drawer";
import { useUnsavedWork } from "@/shared/ui/unsaved-work";
import type { SelectOption } from "@/types";

import { createSeizureAction, updateSeizureAction } from "../actions";
import { seizureSchema } from "../schemas";
import type { SeizureItem } from "../types";

/**
 * The types, written as the app writes them.
 *
 * The web stored two of them hyphenated — "Simple-Partial-Seizure" — so the
 * same seizure read one way here and another on the phone, and the colour the
 * list gives a type (keyed on the name) never matched.
 */
const SEIZURE_TYPE_OPTIONS: SelectOption[] = [
  { value: "Simple Partial Seizure", label: "Simple Partial Seizure" },
  { value: "Complex Partial Seizure", label: "Complex Partial Seizure" },
  { value: "Absence", label: "Absence" },
  { value: "Atonic", label: "Atonic" },
  { value: "Myoclonic", label: "Myoclonic" },
  { value: "Clonic", label: "Clonic" },
  { value: "Tonic", label: "Tonic" },
];

interface FormValues {
  kid_id: string;
  date: string;
  start_time: string;
  end_time: string;
  type_of_seizures: string;
  antecedent: string;
  postical: string;
  medication_given: string;
}

function buildDefaults(
  initial: SeizureItem | null,
  presetKidId: number | null,
): FormValues {
  return {
    kid_id: initial?.kid_id
      ? String(initial.kid_id)
      : presetKidId != null
        ? String(presetKidId)
        : "",
    date: initial?.date ?? "",
    start_time: initial?.start_time ?? "",
    end_time: initial?.end_time ?? "",
    type_of_seizures: initial?.type_of_seizures ?? "",
    antecedent: initial?.antecedent ?? "",
    postical: initial?.postical ?? "",
    medication_given: initial?.medication_given ?? "",
  };
}

export function SeizureForm({
  mode,
  seizureId,
  initial = null,
  presetKidId = null,
  students,
  embedded = false,
  onSuccess,
  onCancel,
}: {
  mode: "create" | "edit";
  seizureId?: number;
  initial?: SeizureItem | null;
  presetKidId?: number | null;
  students: SelectOption[];
  /** When rendered inside a dialog: suppress page navigation and use the callbacks below. */
  embedded?: boolean;
  onSuccess?: () => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const closeAfterSave = useCloseAfterSave();
  const queryClient = useQueryClient();
  const [isPending, startTransition] = useTransition();

  const form = useForm<FormValues>({
    defaultValues: buildDefaults(initial, presetKidId),
  });
  /*
   * A new log starts today, now. The end is left for the teacher: it is only
   * known once the seizure is over.
   *
   * Set once the page is in the browser: the page is first built on the
   * server, whose clock is UTC, and seeding it there would open on the wrong
   * hour, or tomorrow's date in the evening.
   */
  useEffect(() => {
    if (mode !== "create" || initial) return;
    if (!form.getValues("date")) form.setValue("date", todayISO());
    if (!form.getValues("start_time"))
      form.setValue("start_time", nowTimeInputValue());
  }, [mode, initial, form]);

  /* The panel this form sits in reads these before it lets Escape or a press
     on the backdrop close it — a half-filled form is not something to throw
     away on a stray keypress, and a save in flight even less so. */
  useUnsavedWork({ isDirty: form.formState.isDirty, isSaving: isPending });

  const errors = form.formState.errors;

  const onSubmit = form.handleSubmit((values) => {
    const parsed = seizureSchema.safeParse(values);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        form.setError(issue.path.join(".") as FieldPath<FormValues>, {
          message: issue.message,
        });
      }
      return;
    }

    startTransition(async () => {
      const res =
        mode === "create"
          ? await createSeizureAction(values)
          : await updateSeizureAction(seizureId as number, values);

      if (res.ok) {
        toast.success(
          mode === "create" ? "Seizure log added." : "Seizure log updated.",
        );
        /* Fire and forget: awaiting every query in the cache holds the
           panel open until the slowest of them answers. */
        void queryClient.invalidateQueries();
        if (embedded) {
          onSuccess?.();
        } else {
          closeAfterSave(ROUTES.schoolAdmin.seizureLogs(Number(values.kid_id)));
        }
      } else {
        toast.error(res.error);
      }
    });
  });

  return (
    <form
      onSubmit={onSubmit}
      /* Nothing in the form is squeezed; the panel scrolls. */
      className="flex flex-1 flex-col gap-4 [&>*]:shrink-0"
    >
      <section className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="kid_id">
            Student <span className="text-destructive">*</span>
          </Label>
          <Controller
            control={form.control}
            name="kid_id"
            render={({ field }) => (
              <FormSelect
                id="kid_id"
                value={field.value}
                onChange={field.onChange}
                options={students}
                placeholder="Select a student"
                disabled={mode === "edit"}
              />
            )}
          />
          {errors.kid_id ? (
            <p className="text-xs text-destructive">{errors.kid_id.message}</p>
          ) : null}
        </div>

        {/* The date on its own line, then the two times beside each other.
            They were the other way about — the date sharing a row with the
            start and the end left below on its own — which read as two
            unrelated fields rather than one span of time. */}
        <div className="space-y-1.5">
          <Label htmlFor="date">
            Date <span className="text-destructive">*</span>
          </Label>
          <Input
            id="date"
            type="date"
            /* A seizure being logged has already happened. */
            max={schoolToday()}
            {...form.register("date")}
          />
          {errors.date ? (
            <p className="text-xs text-destructive">{errors.date.message}</p>
          ) : null}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="start_time">
              Start Time <span className="text-destructive">*</span>
            </Label>
            {/* `step` in seconds: without it a browser's time picker offers
                hours and minutes only, and a seizure of forty seconds could
                not be written down. */}
            <Input
              id="start_time"
              type="time"
              step={1}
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
              End Time <span className="text-destructive">*</span>
            </Label>
            <Input
              id="end_time"
              type="time"
              step={1}
              {...form.register("end_time")}
            />
            {errors.end_time ? (
              <p className="text-xs text-destructive">
                {errors.end_time.message}
              </p>
            ) : null}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="type_of_seizures">
            Type of Seizure <span className="text-destructive">*</span>
          </Label>
          <Controller
            control={form.control}
            name="type_of_seizures"
            render={({ field }) => (
              <FormSelect
                id="type_of_seizures"
                value={field.value}
                onChange={field.onChange}
                options={SEIZURE_TYPE_OPTIONS}
                placeholder="Choose Type Of Seizures"
              />
            )}
          />
          {errors.type_of_seizures ? (
            <p className="text-xs text-destructive">
              {errors.type_of_seizures.message}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="antecedent">
            Antecedent <span className="text-destructive">*</span>
          </Label>
          <Textarea id="antecedent" rows={2} {...form.register("antecedent")} />
          {errors.antecedent ? (
            <p className="text-xs text-destructive">
              {errors.antecedent.message}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="postical">
            Postictal <span className="text-destructive">*</span>
          </Label>
          <Textarea id="postical" rows={2} {...form.register("postical")} />
          {errors.postical ? (
            <p className="text-xs text-destructive">
              {errors.postical.message}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="medication_given">
            Medication Given <span className="text-destructive">*</span>
          </Label>
          <Textarea
            id="medication_given"
            rows={2}
            {...form.register("medication_given")}
          />
          {errors.medication_given ? (
            <p className="text-xs text-destructive">
              {errors.medication_given.message}
            </p>
          ) : null}
        </div>
      </section>

      {/* At the bottom of the panel while the form is short; once it is long
          enough to scroll they travel with it. */}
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
          {mode === "create" ? "Add seizure log" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
