"use client";

/**
 * Incident create/edit form — mirrors the legacy add/edit-incident modal (PHASE_5_PLAN §5b):
 * multi-student select, staff-present teacher, nature of injury, date/time, first-aid
 * administered, parents-notified, note, an incident photo upload, and a teacher signature pad.
 * Posts a `FormData` (JSON `payload` + `incident_pic` + `teacher_sign_file`).
 */
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ImageIcon, Loader2, Lock, X } from "lucide-react";
import { Controller, useForm, type FieldPath } from "react-hook-form";
import { toast } from "sonner";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { nowTimeInputValue } from "@/lib/time";
import { uploadFailure, uploadToS3 } from "@/lib/upload";
import { todayISO } from "@/lib/validations";
import { useAuth } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { schoolToday } from "@/shared/school-day";
import { FormSelect } from "@/shared/ui/form-select";
import { useCloseAfterSave } from "@/shared/ui/route-drawer";
import { useUnsavedWork } from "@/shared/ui/unsaved-work";
import type { SelectOption } from "@/types";

import { createIncidentAction, updateIncidentAction } from "../actions";
import { incidentCreateSchema } from "../schemas";
import type { IncidentDetail } from "../types";
import { SignaturePad } from "./signature-pad";

interface FormValues {
  teacher_id: string;
  /** The office's own flag — a report a family never sees. */
  staff_only: boolean;
  nature_of_injury: string;
  first_aid_administered: string;
  /** Who was told, and how — the app asks for it on every report. */
  parent_notified: string;
  incident_date: string;
  incident_time: string;
  note: string;
}

function buildDefaults(initial: IncidentDetail | null): FormValues {
  const s = (v: string | null | undefined) => v ?? "";
  return {
    teacher_id: initial?.teacher_id ? String(initial.teacher_id) : "",
    staff_only: initial?.staff_only ?? false,
    nature_of_injury: s(initial?.nature_of_injury),
    first_aid_administered: s(initial?.first_aid_administered),
    parent_notified: s(initial?.parent_notified),
    incident_date: s(initial?.incident_date),
    incident_time: initial?.incident_time
      ? initial.incident_time.slice(0, 5)
      : "",
    note: s(initial?.note),
  };
}

export function IncidentForm({
  mode,
  incidentId,
  initial = null,
  options,
  presetStudentId,
  onSuccess,
  onCancel,
}: {
  mode: "create" | "edit";
  incidentId?: number;
  initial?: IncidentDetail | null;
  options: { students: SelectOption[]; teachers: SelectOption[] };
  /**
   * The child this is being reported about, already ticked.
   *
   * Reporting starts from the record as well as from the list — a knock is
   * noticed while a child's page is open, and asking who it was about then is
   * asking something already answered.
   */
  presetStudentId?: number;
  /** Called on a successful save. When omitted, the form redirects (page mode). */
  onSuccess?: (id: number | null) => void;
  /** Called when Cancel is clicked. When omitted, navigates back (page mode). */
  onCancel?: () => void;
}) {
  const router = useRouter();
  const closeAfterSave = useCloseAfterSave();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [isPending, startTransition] = useTransition();

  const [studentIds, setStudentIds] = useState<number[]>(
    initial?.student_ids ?? (presetStudentId ? [presetStudentId] : []),
  );
  const [studentError, setStudentError] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imageCleared, setImageCleared] = useState(false);
  const [signFile, setSignFile] = useState<File | null>(null);
  /** Said under the pad, where the missing signature is. */
  const [signError, setSignError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const form = useForm<FormValues>({ defaultValues: buildDefaults(initial) });
  /*
   * A new report is today, now — changed only when it is not.
   *
   * Set once the page is in the browser: the page is first built on the
   * server, whose clock is UTC, and seeding it there would open on the wrong
   * hour, or tomorrow's date in the evening.
   */
  useEffect(() => {
    if (mode !== "create" || initial) return;
    if (!form.getValues("incident_date"))
      form.setValue("incident_date", todayISO());
    if (!form.getValues("incident_time"))
      form.setValue("incident_time", nowTimeInputValue());
  }, [mode, initial, form]);

  /* The panel this form sits in reads these before it lets Escape or a press
     on the backdrop close it — a half-filled form is not something to throw
     away on a stray keypress, and a save in flight even less so. */
  useUnsavedWork({ isDirty: form.formState.isDirty, isSaving: isPending });

  const imagePreview =
    previewUrl ?? (imageCleared ? null : (initial?.incident_pic_url ?? null));
  const onImageChange = (file: File | null) => {
    setImageFile(file);
    setImageCleared(file === null);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return file ? URL.createObjectURL(file) : null;
    });
  };

  const clearImage = () => {
    onImageChange(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const toggleStudent = (id: number, checked: boolean) => {
    setStudentIds((prev) =>
      checked ? [...new Set([...prev, id])] : prev.filter((s) => s !== id),
    );
    setStudentError(null);
  };

  const studentOptions = useMemo(() => options.students, [options.students]);

  const isOffice = user?.role === ROLE.SCHOOL_ADMIN;

  const onSubmit = form.handleSubmit((values) => {
    const payload = {
      ...values,
      student_id: studentIds,
      /* A teacher never picks: the service files the report against their own
         teacher record, and an edit keeps whoever the report already names. */
      teacher_id:
        isOffice && values.teacher_id ? Number(values.teacher_id) : undefined,
    };

    /* Only the parts a report is useless without — the same four the app
       refuses to save without. */
    form.clearErrors();
    let missing = false;
    if (studentIds.length === 0) {
      setStudentError("Choose at least one student.");
      missing = true;
    }
    if (isOffice && !values.teacher_id) {
      form.setError("teacher_id", { message: "Staff present is required" });
      missing = true;
    }
    for (const [key, message] of [
      ["nature_of_injury", "What happened is required"],
      ["incident_date", "A date is required"],
      ["incident_time", "A time is required"],
    ] as const) {
      if (!values[key]?.trim()) {
        form.setError(key, { message });
        missing = true;
      }
    }
    if (missing) {
      return;
    }
    const parsed = incidentCreateSchema.safeParse(payload);
    if (!parsed.success) {
      let studentMsg: string | null = null;
      for (const issue of parsed.error.issues) {
        const key = issue.path.join(".");
        if (key === "student_id") studentMsg = issue.message;
        else
          form.setError(key as FieldPath<FormValues>, {
            message: issue.message,
          });
      }
      if (studentMsg) setStudentError(studentMsg);
      return;
    }

    /* Signed before it is sent, so the pad is still on screen to sign — the
       server refuses an unsigned report in any case. Only on a new one: an edit
       keeps the signature already given. */
    if (mode === "create" && !signFile) {
      setSignError("A signature is required.");
      return;
    }
    setSignError(null);

    startTransition(async () => {
      const fd = new FormData();
      fd.append("payload", JSON.stringify(payload));
      /*
       * The photograph and the signature go straight to S3, and either can be
       * refused — too large, or the upload itself failing. Neither used to be
       * caught, so the report sat with its button spinning and nothing said.
       * The report is not sent without them: a signature the server never saw
       * is a report it will refuse anyway.
       */
      try {
        if (imageFile) {
          fd.append(
            "incident_pic_key",
            await uploadToS3(imageFile, { category: "incident" }),
          );
        }
        if (signFile) {
          fd.append(
            "teacher_sign_file_key",
            await uploadToS3(signFile, { category: "incident" }),
          );
        }
      } catch (uploadError) {
        toast.error(uploadFailure(uploadError));
        return;
      }

      const res =
        mode === "create"
          ? await createIncidentAction(fd)
          : await updateIncidentAction(incidentId as number, fd);

      if (res.ok) {
        toast.success(
          mode === "create" ? "Incident reported." : "Incident updated.",
        );
        /* Fire and forget: awaiting every query in the cache holds the
           panel open until the slowest of them answers. */
        void queryClient.invalidateQueries();
        if (onSuccess) {
          onSuccess(mode === "create" ? res.data.id : (incidentId ?? null));
        } else {
          closeAfterSave(ROUTES.schoolAdmin.incidents);
        }
      } else {
        toast.error(res.error);
        if (res.fieldErrors) {
          if (res.fieldErrors.student_id)
            setStudentError(res.fieldErrors.student_id);
          for (const [key, message] of Object.entries(res.fieldErrors)) {
            if (key !== "student_id") {
              form.setError(key as FieldPath<FormValues>, { message });
            }
          }
        }
      }
    });
  });

  const teacherError = form.formState.errors.teacher_id?.message;
  const natureError = form.formState.errors.nature_of_injury?.message;
  const dateError = form.formState.errors.incident_date?.message;
  const timeError = form.formState.errors.incident_time?.message;

  return (
    <form
      onSubmit={onSubmit}
      /* Nothing in the form is squeezed; the panel scrolls. */
      className="flex flex-1 flex-col gap-5 [&>*]:shrink-0"
    >
      {/* Students involved */}
      <section className="space-y-3">
        <h3 className="text-sm font-bold">
          Students involved <span className="text-destructive">*</span>
        </h3>
        {studentOptions.length === 0 ? (
          <p className="text-sm text-muted-foreground">No students found.</p>
        ) : (
          <div className="space-y-2">
            <FormSelect
              value=""
              onChange={(value) => {
                const id = Number(value);
                if (id && !studentIds.includes(id)) toggleStudent(id, true);
              }}
              options={studentOptions.filter(
                (opt) => !studentIds.includes(Number(opt.value)),
              )}
              placeholder="Add a student…"
              className="w-full"
            />

            {studentIds.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {studentIds.map((id) => {
                  const name =
                    studentOptions.find((o) => Number(o.value) === id)?.label ??
                    `#${id}`;
                  return (
                    <span
                      key={id}
                      className="inline-flex items-center gap-1.5 rounded-chip border border-border px-2.5 py-1 text-xs font-semibold"
                    >
                      {name}
                      <button
                        type="button"
                        onClick={() => toggleStudent(id, false)}
                        aria-label={`Remove ${name}`}
                        className="text-muted-foreground transition-colors hover:text-destructive"
                      >
                        <X className="size-3.5" />
                      </button>
                    </span>
                  );
                })}
              </div>
            ) : null}
          </div>
        )}
        {studentError ? (
          <p className="text-xs text-destructive">{studentError}</p>
        ) : null}
      </section>

      {/* Details */}
      <section className="space-y-4">
        <h3 className="text-sm font-bold">Incident Details</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="teacher_id">
              Staff present{" "}
              {isOffice ? <span className="text-destructive">*</span> : null}
            </Label>
            {/* The office files on someone else's behalf and picks who was
                there. A teacher is the staff present — their own name, with a
                lock on it, and the server attributes the report to them. */}
            {isOffice ? (
              <Controller
                control={form.control}
                name="teacher_id"
                render={({ field }) => (
                  <FormSelect
                    id="teacher_id"
                    value={field.value}
                    onChange={field.onChange}
                    options={options.teachers}
                    placeholder="Select staff…"
                  />
                )}
              />
            ) : (
              <div className="flex h-10 items-center gap-2 rounded-control border border-border bg-muted px-3.5">
                <span className="flex-1 truncate text-sm text-muted-foreground">
                  {initial?.teacher_name ?? user?.name ?? "You"}
                </span>
                <Lock className="size-3.5 shrink-0 text-muted-foreground" />
              </div>
            )}
            {teacherError ? (
              <p className="text-xs text-destructive">{teacherError}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="nature_of_injury">
              Nature of injury / incident{" "}
              <span className="text-destructive">*</span>
            </Label>
            <Input
              id="nature_of_injury"
              placeholder="What happened"
              aria-invalid={!!natureError}
              {...form.register("nature_of_injury")}
            />
            {natureError ? (
              <p className="text-xs text-destructive">{natureError}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="first_aid_administered">
              First aid administered
            </Label>
            <Input
              id="first_aid_administered"
              placeholder="What was done"
              {...form.register("first_aid_administered")}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="parent_notified">Parent notified</Label>
            <Input
              id="parent_notified"
              placeholder="Who was told, and how"
              {...form.register("parent_notified")}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="incident_date">
              Date <span className="text-destructive">*</span>
            </Label>
            <Input
              id="incident_date"
              type="date"
              /* An incident being reported has already happened. */
              max={schoolToday()}
              aria-invalid={!!dateError}
              {...form.register("incident_date")}
            />
            {dateError ? (
              <p className="text-xs text-destructive">{dateError}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="incident_time">
              Time <span className="text-destructive">*</span>
            </Label>
            <Input
              id="incident_time"
              type="time"
              aria-invalid={!!timeError}
              {...form.register("incident_time")}
            />
            {timeError ? (
              <p className="text-xs text-destructive">{timeError}</p>
            ) : null}
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="note">Note</Label>
            <Textarea
              id="note"
              rows={3}
              placeholder="Anything else worth recording"
              {...form.register("note")}
            />
          </div>

          {/* Staff-only marks a report as the school's own, which decides
              whether a family ever sees it — the office's call, so a teacher
              filing a report is not asked. */}
          {isOffice ? (
            <Controller
              control={form.control}
              name="staff_only"
              render={({ field }) => (
                <label className="flex items-center justify-between gap-4 rounded-chip border border-border px-4 py-3 sm:col-span-2">
                  <span>
                    <span className="block text-sm font-semibold">
                      Staff only
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      Marks this report as the school&apos;s own
                    </span>
                  </span>
                  <Switch
                    checked={Boolean(field.value)}
                    onCheckedChange={field.onChange}
                  />
                </label>
              )}
            />
          ) : null}
        </div>
      </section>

      {/* Photo — the app offers a button and then shows the picture; a bare
          file input said "No file chosen" next to an empty grey square. */}
      <section className="space-y-3">
        <h3 className="text-sm font-bold">Photo</h3>
        <input
          ref={fileInputRef}
          id="incident_pic"
          type="file"
          accept="image/png,image/jpeg,image/jpg,image/gif"
          className="hidden"
          onChange={(e) => onImageChange(e.target.files?.[0] ?? null)}
        />
        {imagePreview ? (
          <div className="space-y-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={imagePreview}
              alt="Incident"
              loading="lazy"
              decoding="async"
              className="h-44 w-full rounded-control border border-border object-cover"
            />
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={clearImage}
            >
              Remove photo
            </Button>
          </div>
        ) : (
          <Button
            type="button"
            variant="outline"
            className="w-full gap-2"
            onClick={() => fileInputRef.current?.click()}
          >
            <ImageIcon className="size-4" />
            Choose a photo
          </Button>
        )}
      </section>

      {/* Teacher signature */}
      <section className="space-y-3">
        <h3 className="text-sm font-bold">
          Your signature <span className="text-destructive">*</span>
        </h3>
        <SignaturePad
          label=""
          fileName="teacher-sign"
          onChange={(file) => {
            setSignFile(file);
            if (file) setSignError(null);
          }}
        />
        {signError ? (
          <p className="text-xs text-destructive">{signError}</p>
        ) : null}
        <p className="text-[12px] text-muted-foreground">
          Optional — it can also be added later from the report itself.
        </p>
      </section>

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
          {mode === "create" ? "Report incident" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
