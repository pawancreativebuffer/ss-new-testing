"use client";

/**
 * Public job-application form (legacy `Api\VacancyController@applyJob` + `uploadResume`).
 * Fields: name · email · phone · position · experience · résumé file. Posts FormData to the
 * unauthenticated `applyJobAction`; on success shows a thank-you state.
 */
import { useState, useTransition } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import {
  Controller,
  useForm,
  type FieldPath,
  type UseFormReturn,
} from "react-hook-form";
import { toast } from "sonner";

import { uploadFailure, uploadToS3 } from "@/lib/upload";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PhoneInput } from "@/shared/ui";

import { applyJobAction } from "../actions";
import { applyJobSchema } from "../schemas";

interface FormValues {
  name: string;
  email: string;
  phone: string;
  position: string;
  tell_us_about_experience: string;
}

function Field({
  form,
  name,
  label,
  type = "text",
  required = false,
  phone,
}: {
  form: UseFormReturn<FormValues>;
  name: keyof FormValues;
  label: string;
  /** Ask for it the way every phone field does. */
  phone?: boolean;
  type?: string;
  required?: boolean;
}) {
  const error = form.formState.errors[name]?.message as string | undefined;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={name}>
        {label}
        {required ? <span className="text-destructive"> *</span> : null}
      </Label>
      {phone ? (
        <Controller
          control={form.control}
          name={name}
          render={({ field }) => (
            <PhoneInput
              id={name}
              value={field.value as string}
              onChange={field.onChange}
              aria-invalid={!!error}
            />
          )}
        />
      ) : (
        <Input
          id={name}
          type={type}
          aria-invalid={!!error}
          {...form.register(name)}
        />
      )}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

export function JobApplyForm({
  jobId,
  defaultPosition,
}: {
  jobId?: number;
  defaultPosition?: string;
}) {
  const [done, setDone] = useState(false);
  const [resume, setResume] = useState<File | null>(null);
  const [isPending, startTransition] = useTransition();
  const form = useForm<FormValues>({
    defaultValues: {
      name: "",
      email: "",
      phone: "",
      position: defaultPosition ?? "",
      tell_us_about_experience: "",
    },
  });

  const onSubmit = form.handleSubmit((values) => {
    const payload = { ...values, job_id: jobId };
    const parsed = applyJobSchema.safeParse(payload);
    if (!parsed.success) {
      for (const i of parsed.error.issues)
        form.setError(i.path.join(".") as FieldPath<FormValues>, {
          message: i.message,
        });
      return;
    }
    startTransition(async () => {
      const fd = new FormData();
      fd.append("payload", JSON.stringify(payload));
      if (resume) {
        /* A refused CV used to be caught by nobody, so an applicant watched the
           button spin and never learnt their file was too large. */
        try {
          fd.append(
            "resume_key",
            await uploadToS3(resume, { category: "resumes" }),
          );
        } catch (uploadError) {
          toast.error(uploadFailure(uploadError));
          return;
        }
      }
      const res = await applyJobAction(fd);
      if (res.ok) setDone(true);
      else {
        toast.error(res.error);
        if (res.fieldErrors)
          for (const [path, message] of Object.entries(res.fieldErrors))
            form.setError(path as FieldPath<FormValues>, { message });
      }
    });
  });

  if (done) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-lg border bg-muted/30 p-8 text-center">
        <CheckCircle2 className="size-10 text-emerald-600" />
        <h3 className="text-lg font-medium">Application received</h3>
        <p className="text-sm text-muted-foreground">
          Thank you for applying. Our team will review your application and be
          in touch.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field form={form} name="name" label="Full name" required />
        <Field form={form} name="email" label="Email" type="email" required />
        <Field form={form} name="phone" label="Phone" phone />
        <Field form={form} name="position" label="Position" required />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="experience">Tell us about your experience</Label>
        <Textarea
          id="experience"
          rows={5}
          {...form.register("tell_us_about_experience")}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="resume">Résumé (PDF or image)</Label>
        <Input
          id="resume"
          type="file"
          accept=".pdf,.doc,.docx,image/*"
          onChange={(e) => setResume(e.target.files?.[0] ?? null)}
        />
      </div>
      <Button type="submit" disabled={isPending}>
        {isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
        Submit application
      </Button>
    </form>
  );
}
