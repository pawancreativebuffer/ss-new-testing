"use client";

/**
 * Job create/edit form (legacy `VacancyController@store`/`update`). Fields: title · location ·
 * contract · schedule · pay · expected hours · description.
 */
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useForm, type FieldPath, type UseFormReturn } from "react-hook-form";
import { toast } from "sonner";

import { ROUTES } from "@/config/routes";
import { htmlToPlainText } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FieldError } from "@/shared/ui/field-error";
import { useCloseAfterSave } from "@/shared/ui/route-drawer";
import { useUnsavedWork } from "@/shared/ui/unsaved-work";

import { saveVacancyAction } from "../actions";
import { vacancyFormSchema } from "../schemas";
import type { VacancyDetail } from "../types";

interface FormValues {
  title: string;
  location: string;
  contract: string;
  schedule_info: string;
  pay_info: string;
  expected_hours_info: string;
  description: string;
}

function defaults(initial: VacancyDetail | null): FormValues {
  const s = (v: string | null | undefined) => v ?? "";
  return {
    title: s(initial?.title),
    location: s(initial?.location),
    contract: s(initial?.contract),
    schedule_info: s(initial?.schedule_info),
    pay_info: s(initial?.pay_info),
    expected_hours_info: s(initial?.expected_hours_info),
    /* Postings written in the legacy portal's WYSIWYG are on file as HTML, and
       this box would hand them back tag and all. The editor is shown the words;
       what they save is the plain text they were looking at. */
    description: htmlToPlainText(initial?.description),
  };
}

function Field({
  form,
  name,
  label,
  required = false,
}: {
  form: UseFormReturn<FormValues>;
  name: keyof FormValues;
  label: string;
  required?: boolean;
}) {
  const error = form.formState.errors[name]?.message as string | undefined;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={name}>
        {label}
        {required ? <span className="text-destructive"> *</span> : null}
      </Label>
      <Input id={name} aria-invalid={!!error} {...form.register(name)} />
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

export function VacancyForm({
  mode,
  jobId,
  initial = null,
  onSuccess,
  onCancel,
}: {
  mode: "create" | "edit";
  jobId?: number;
  initial?: VacancyDetail | null;
  /** Called on a successful save. When omitted, the form redirects (page mode). */
  onSuccess?: (id: number | null) => void;
  /** Called when Cancel is clicked. When omitted, navigates back (page mode). */
  onCancel?: () => void;
}) {
  const router = useRouter();
  const closeAfterSave = useCloseAfterSave();
  const [isPending, startTransition] = useTransition();
  const form = useForm<FormValues>({ defaultValues: defaults(initial) });

  /* The panel this form sits in reads these before it lets Escape or a press
     on the backdrop close it — a half-filled form is not something to throw
     away on a stray keypress, and a save in flight even less so. */
  useUnsavedWork({ isDirty: form.formState.isDirty, isSaving: isPending });

  const onSubmit = form.handleSubmit((values) => {
    const parsed = vacancyFormSchema.safeParse(values);
    if (!parsed.success) {
      for (const i of parsed.error.issues)
        form.setError(i.path.join(".") as FieldPath<FormValues>, {
          message: i.message,
        });
      /* Said out loud as well as on the field: a complaint about the
         description — a real job description runs past the 2,000 characters
         the field takes — was set on a box that drew nothing, so Post job did
         nothing at all and gave no reason. */
      toast.error(
        parsed.error.issues[0]?.message ?? "Check the form and try again.",
      );
      return;
    }
    startTransition(async () => {
      const res = await saveVacancyAction(jobId ?? null, values);
      if (res.ok) {
        toast.success(mode === "create" ? "Job posted." : "Job updated.");
        if (onSuccess) {
          onSuccess(res.id ?? null);
        } else {
          closeAfterSave(ROUTES.schoolAdmin.jobs);
        }
      } else {
        toast.error(res.error);
        if (res.fieldErrors)
          for (const [path, message] of Object.entries(res.fieldErrors))
            form.setError(path as FieldPath<FormValues>, { message });
      }
    });
  });

  return (
    <form
      onSubmit={onSubmit}
      /* Nothing in the form is squeezed; the panel scrolls. */
      className="flex flex-1 flex-col gap-5 [&>*]:shrink-0"
    >
      <Field form={form} name="title" label="Job title" required />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field form={form} name="location" label="Location" />
        <Field form={form} name="contract" label="Contract" />
        <Field form={form} name="schedule_info" label="Job Schedule" required />
        <Field form={form} name="pay_info" label="Pay" />
        <Field form={form} name="expected_hours_info" label="Expected hours" />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="description">Description</Label>
        <Textarea
          id="description"
          rows={6}
          /* The length the schema takes, so the box stops at the limit
             instead of refusing the form after it is written. */
          maxLength={2000}
          aria-invalid={!!form.formState.errors.description}
          {...form.register("description")}
        />
        <FieldError>
          {form.formState.errors.description?.message as string | undefined}
        </FieldError>
      </div>

      {/* At the bottom of the panel while the form is short; once it is long
          enough to scroll they travel with it. */}
      <div className="mt-auto flex items-center justify-end gap-2 border-t border-border pt-4">
        <Button
          type="button"
          variant="outline"
          onClick={() => (onCancel ? onCancel() : router.back())}
          disabled={isPending}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={isPending}>
          {isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
          {mode === "create" ? "Post job" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
