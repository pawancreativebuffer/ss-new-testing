"use client";

/**
 * Teacher / Staff create & edit form — mirrors the legacy `TeacherController` add/edit modal
 * (CLAUDE.md §4): Upload Profile Photo · Basic Details (incl. Assign Room + Choose Shift +
 * Basic Details · Employment · Salary Details · Shift · Address — the same
 * fields the app's staff sheet asks for, in the same order.
 * String-typed react-hook-form; validates with the shared `teacherFormSchema` on submit,
 * builds `FormData` (so the photo uploads), and calls the create/update server action. On
 * save it also writes the room (`room_teachers`) and shift (`teacher_shift_assignments`)
 * assignments. Password is required on create and optional on edit (blank = keep current).
 */
import { useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Camera, ChevronDown, ImagePlus, Loader2 } from "lucide-react";
import {
  Controller,
  useForm,
  useWatch,
  type FieldPath,
  type UseFormReturn,
} from "react-hook-form";
import { toast } from "sonner";

import { DISEASE_TYPE, ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { uploadFailure, uploadToS3 } from "@/lib/upload";
import { cn } from "@/lib/utils";
import { todayISO } from "@/lib/validations";
import { useAuth, useCan } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { schoolToday } from "@/shared/school-day";
import { FieldNote, PhoneInput } from "@/shared/ui";
import { FormSelect } from "@/shared/ui/form-select";
import { useCloseAfterSave } from "@/shared/ui/route-drawer";
import { useUnsavedWork } from "@/shared/ui/unsaved-work";
import { existingAccountNote } from "@/features/auth/lib/account-match";
import { useExistingAccount } from "@/features/auth/use-existing-account";
import {
  parseAttendDays,
  SCHOOL_WEEKDAYS,
} from "@/features/students/lib/attend-days";
import type { SelectOption } from "@/types";

import { createTeacherAction, updateTeacherAction } from "../actions";
import { teacherFormSchema } from "../schemas";
import type { StaffFormOptions, TeacherDetail } from "../types";

interface FormValues {
  name: string;
  email: string;
  phone: string;
  teacher_id: string;
  gender: string;
  dob: string;
  disease: string;
  qualification: string;
  department: string;
  designation: string;
  experience: string;
  assign_class: string;
  joining_date: string;
  work_days: string;
  assigned_shift: string;
  effective_from: string;
  salary: string;
  salary_type: string;
  status: string;
  address: string;
  city: string;
  state: string;
  country: string;
  zipcode: string;
}

type FieldName = keyof FormValues;

const GENDER_OPTIONS: SelectOption[] = [
  { value: "Male", label: "Male" },
  { value: "Female", label: "Female" },
  { value: "Other", label: "Other" },
];
/** A random password for a new account — the same alphabet the app uses. */
function generatePassword(): string {
  const alphabet =
    "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%";
  let password = "";
  for (let index = 0; index < 16; index += 1) {
    password += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return password;
}

const STATUS_OPTIONS: SelectOption[] = [
  { value: "1", label: "Active" },
  { value: "0", label: "Inactive" },
];

const SALARY_TYPE_OPTIONS: SelectOption[] = [
  { value: "Monthly", label: "Monthly" },
  { value: "Weekly", label: "Weekly" },
  { value: "Hourly", label: "Hourly" },
];
const DISEASE_OPTIONS: SelectOption[] = Object.entries(DISEASE_TYPE).map(
  ([value, label]) => ({ value, label }),
);

/**
 * Today as `yyyy-MM-dd` (default Shift Effective Date, legacy `date('d-m-Y')`).
 * On the school's clock, like every other date this portal writes.
 */
function today(): string {
  return schoolToday();
}

function buildDefaults(initial: TeacherDetail | null): FormValues {
  const s = (v: string | null | undefined) => v ?? "";
  return {
    name: s(initial?.name),
    email: s(initial?.email),
    phone: s(initial?.phone),
    teacher_id: s(initial?.teacher_id),
    gender: s(initial?.gender),
    dob: s(initial?.dob),
    disease: initial?.disease != null ? String(initial.disease) : "",
    qualification: s(initial?.qualification),
    department: s(initial?.department),
    designation: s(initial?.designation),
    experience: s(initial?.experience),
    assign_class: s(initial?.assign_class),
    joining_date: s(initial?.joining_date),
    work_days: parseAttendDays(initial?.work_days).join(","),
    assigned_shift:
      initial?.assigned_shift_id != null
        ? String(initial.assigned_shift_id)
        : "",
    effective_from: initial?.shift_effective_from ?? today(),
    salary: initial?.salary != null ? String(initial.salary) : "",
    salary_type: s(initial?.salary_type),
    status: initial ? String(initial.status) : "1",
    address: s(initial?.address),
    city: s(initial?.city),
    state: s(initial?.state),
    country: s(initial?.country),
    zipcode: s(initial?.zipcode),
  };
}

function RequiredMark() {
  return <span className="text-destructive"> *</span>;
}

function TextField({
  form,
  name,
  label,
  type = "text",
  placeholder,
  prefix,
  required,
  digitsOnly,
  maxLength,
  min,
  max,
}: {
  form: UseFormReturn<FormValues>;
  name: FieldName;
  label: string;
  type?: string;
  placeholder?: string;
  /** Static prefix rendered inside the input's left edge (e.g. "$" for salary). */
  prefix?: string;
  required?: boolean;
  /** Restrict input to digits (e.g. phone), capped at `maxLength` (default 10). */
  digitsOnly?: boolean;
  maxLength?: number;
  /** Range for a date field — a birth date stops at today. */
  min?: string;
  max?: string;
}) {
  const error = form.formState.errors[name]?.message as string | undefined;
  const cap = maxLength ?? (digitsOnly ? 10 : undefined);
  const registered = form.register(name);
  return (
    <div className="space-y-1.5">
      <Label htmlFor={name}>
        {label}
        {required ? <RequiredMark /> : null}
      </Label>
      <div className="relative">
        {prefix ? (
          <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-2.5 text-sm text-muted-foreground">
            {prefix}
          </span>
        ) : null}
        <Input
          id={name}
          type={digitsOnly ? "tel" : type}
          inputMode={digitsOnly ? "numeric" : undefined}
          maxLength={cap}
          min={min}
          max={max}
          placeholder={placeholder}
          aria-invalid={!!error}
          className={prefix ? "pl-7" : undefined}
          {...registered}
          onChange={
            digitsOnly
              ? (e) =>
                  form.setValue(
                    name,
                    e.target.value.replace(/\D/g, "").slice(0, cap ?? 10),
                    { shouldValidate: false },
                  )
              : registered.onChange
          }
        />
      </div>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

function SelectField({
  form,
  name,
  label,
  options,
  placeholder,
}: {
  form: UseFormReturn<FormValues>;
  name: FieldName;
  label: string;
  options: SelectOption[];
  placeholder?: string;
}) {
  const error = form.formState.errors[name]?.message as string | undefined;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={name}>{label}</Label>
      <Controller
        control={form.control}
        name={name}
        render={({ field }) => (
          <FormSelect
            id={name}
            value={field.value}
            onChange={field.onChange}
            options={options}
            placeholder={placeholder}
          />
        )}
      />
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

/**
 * Which fold holds which field.
 *
 * A fold that is shut draws nothing, so a complaint that landed in one was set
 * on a box nobody could see: Submit did nothing at all and said nothing. The
 * fold is opened on the field that is wrong, and the reason is said out loud as
 * well.
 */
const FIELD_SECTION: Record<string, string> = {
  name: "basic",
  email: "basic",
  phone: "basic",
  teacher_id: "basic",
  gender: "basic",
  dob: "basic",
  disease: "basic",
  designation: "employment",
  department: "employment",
  qualification: "employment",
  experience: "employment",
  joining_date: "employment",
  work_days: "employment",
  salary: "salary",
  salary_type: "salary",
  assigned_shift: "shift",
  effective_from: "shift",
  status: "shift",
  address: "address",
  city: "address",
  state: "address",
  country: "address",
  zipcode: "address",
};

/**
 * One fold of the form — the same row the student's form and record draw, so a
 * staff member is written the way a student is.
 */
function FormSection({
  section,
  label,
  open,
  onOpen,
  children,
}: {
  /** The fold's key — what `FIELD_SECTION` points at, and how it is found. */
  section: string;
  label: string;
  open: boolean;
  onOpen: () => void;
  children: ReactNode;
}) {
  return (
    <div
      data-staff-section={section}
      className="overflow-hidden rounded-chip border border-border bg-card"
    >
      <button
        type="button"
        onClick={onOpen}
        aria-expanded={open}
        className={cn(
          "flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-bold transition-colors",
          open ? "bg-muted/70" : "bg-muted/40 hover:bg-muted/70",
        )}
      >
        {label}
        <ChevronDown
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-180",
          )}
        />
      </button>
      {open ? (
        <div className="space-y-4 border-t border-border px-4 py-4">
          {children}
        </div>
      ) : null}
    </div>
  );
}

export function TeacherForm({
  mode,
  teacherId,
  initial = null,
  options,
  onSuccess,
  onCancel,
}: {
  mode: "create" | "edit";
  teacherId?: number;
  initial?: TeacherDetail | null;
  options: StaffFormOptions;
  /** Called on a successful save. When omitted, the form redirects (page mode). */
  onSuccess?: (id: number | null) => void;
  /** Called when Cancel is clicked. When omitted, navigates back (page mode). */
  onCancel?: () => void;
}) {
  const router = useRouter();
  const closeAfterSave = useCloseAfterSave();
  const queryClient = useQueryClient();
  /* One fold at a time; the first is the one you land on. */
  const [openSection, setOpenSection] = useState("basic");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  /*
   * The room this member of staff is in — one, not several.
   *
   * The legacy portal's Assign Room is a plain `<select>` with no `multiple`
   * (schoolManagement/teachers/index.blade.php) and the phone app picks a single
   * room too, so this was the odd one out: a grid of checkboxes here let an
   * admin put one teacher in six rooms, which nothing else in the system
   * expects. A record that already carries several keeps the first.
   */
  const [roomId, setRoomId] = useState<string>(
    initial?.assigned_room_ids?.[0] != null
      ? String(initial.assigned_room_ids[0])
      : "",
  );
  /* Giving a role is School Admin's alone — never a written role's (the
     server keeps anyone else's form from changing it). */
  const canGiveRole = useAuth().user?.role === ROLE.SCHOOL_ADMIN;
  /* Pay is Payroll's; without it the pay on file is left as it is. */
  const seesPay = useCan("payroll", "read") ?? true;
  /* Activating and deactivating is Admin on Staff list; Write adds and edits.
     A new member of staff still starts with a status. */
  const runsStaff = useCan("staff", "admin") ?? true;
  const changesStatus = mode === "create" || runsStaff;
  /* The role they work under — "0" is built-in Staff. */
  const [accessRoleId, setAccessRoleId] = useState<string>(
    String(initial?.access_role_id ?? 0),
  );
  const [isPending, startTransition] = useTransition();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const onImageChange = (file: File | null) => {
    setImageFile(file);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return file ? URL.createObjectURL(file) : null;
    });
  };

  const imagePreview = previewUrl ?? initial?.image_url ?? null;

  const form = useForm<FormValues>({ defaultValues: buildDefaults(initial) });

  /* The panel this form sits in reads these before it lets Escape or a press
     on the backdrop close it — a half-filled form is not something to throw
     away on a stray keypress, and a save in flight even less so. */
  useUnsavedWork({ isDirty: form.formState.isDirty, isSaving: isPending });

  /**
   * Whether this person is already a parent here.
   *
   * A member of staff with a child on the roll keeps two accounts — one per
   * role, because `users.role` holds a single number — and the office is told so
   * before it opens the second rather than after. It is a statement: the save
   * goes through, the family record is left exactly as it was, and the two are
   * paired by their phone number, which is what the account switch reads.
   */
  const watchedPhone = useWatch({ control: form.control, name: "phone" });
  const watchedEmail = useWatch({ control: form.control, name: "email" });
  const alreadyHere = useExistingAccount("staff", watchedPhone, watchedEmail);

  const applyErrors = (errors: { path: string; message: string }[]) => {
    for (const { path, message } of errors) {
      form.setError(path as FieldPath<FormValues>, { message });
    }
  };

  const onSubmit = form.handleSubmit((values) => {
    // One id, inside the array the legacy `assigned_room[]` field still takes.
    const payload = {
      ...values,
      assigned_room: roomId ? [Number(roomId)] : [],
      access_role_id: Number(accessRoleId),
      /*
       * A new account starts on a generated password, because the server will
       * not create one without it. An edit sends none: its absence is what
       * tells the server to leave the existing password alone, and nobody is
       * asked to type a password for somebody else.
       */
      password: mode === "create" ? generatePassword() : "",
    };

    // Collect every field error at once so all mandatory fields — Name, Email,
    // Phone — highlight together with their own inline message, not just
    // whichever check runs first.
    const errors: { path: string; message: string }[] = [];
    const parsed = teacherFormSchema.safeParse(payload);
    if (!parsed.success) {
      errors.push(
        ...parsed.error.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      );
    }
    if (errors.length > 0) {
      form.clearErrors();
      applyErrors(errors);
      const first = errors[0];
      const section = FIELD_SECTION[first?.path.split(".")[0] ?? ""];
      if (section) {
        setOpenSection(section);
        /* The fold may be well down the panel; bring it to the eye once it has
           opened. */
        requestAnimationFrame(() => {
          document
            .querySelector(`[data-staff-section="${section}"]`)
            ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
        });
      }
      toast.error(first?.message ?? "Check the form and try again.");
      return;
    }

    startTransition(async () => {
      const fd = new FormData();
      fd.append("payload", JSON.stringify(payload));
      if (imageFile) {
        /* A refused photograph used to be caught by nobody, leaving the form
           spinning with nothing said about why. */
        try {
          fd.append(
            "image_key",
            await uploadToS3(imageFile, { category: "teachers" }),
          );
        } catch (uploadError) {
          toast.error(uploadFailure(uploadError));
          return;
        }
      }

      const res =
        mode === "create"
          ? await createTeacherAction(fd)
          : await updateTeacherAction(teacherId as number, fd);

      if (res.ok) {
        toast.success(
          mode === "create" ? "Staff member created." : "Staff member updated.",
        );
        /* Fire and forget: awaiting every query in the cache holds the
           panel open until the slowest of them answers. */
        void queryClient.invalidateQueries();
        if (onSuccess) {
          onSuccess(res.id ?? null);
        } else {
          closeAfterSave(ROUTES.schoolAdmin.staff);
        }
      } else {
        toast.error(res.error);
        if (res.fieldErrors) {
          applyErrors(
            Object.entries(res.fieldErrors).map(([path, message]) => ({
              path,
              message,
            })),
          );
        }
      }
    });
  });

  return (
    <form
      onSubmit={onSubmit}
      /* Nothing in the form is squeezed; the panel scrolls. */
      className="flex flex-1 flex-col gap-4 [&>*]:shrink-0"
    >
      {/*
        The photograph, exactly as the phone asks for it: a round face with a
        green camera badge on its corner. You tap the face to change the face.
      */}
      <section className="flex flex-col items-center gap-2">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          aria-label={imageFile ? "Change photo" : "Upload photo"}
          className="relative block size-24 rounded-full"
        >
          <span className="block size-full overflow-hidden rounded-full border bg-muted">
            {imagePreview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={imagePreview}
                alt="Profile preview"
                loading="lazy"
                decoding="async"
                className="size-full object-cover"
              />
            ) : (
              <span className="flex size-full items-center justify-center text-muted-foreground">
                <ImagePlus className="size-6" />
              </span>
            )}
          </span>
          <span className="absolute right-0 bottom-0 flex size-8 items-center justify-center rounded-full border-[3px] border-background bg-success text-white">
            <Camera className="size-3.5" />
          </span>
        </button>

        <span className="text-xs text-muted-foreground">
          {imagePreview ? "Tap to change photo" : "Tap to upload photo"}
        </span>

        <input
          ref={fileInputRef}
          id="image"
          type="file"
          accept="image/png,image/jpeg,image/jpg"
          className="hidden"
          // Only update when a file is actually chosen — cancelling the picker
          // (empty file list) must NOT clear a previously selected photo.
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onImageChange(file);
            /* Cleared so choosing the same file again still fires `change`. */
            e.target.value = "";
          }}
        />
      </section>

      {/* The folds sit close together so they read as one stack. */}
      <div className="space-y-2">
        <FormSection
          label="Basic Details"
          section="basic"
          open={openSection === "basic"}
          onOpen={() => setOpenSection("basic")}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField form={form} name="name" label="Name" required />
            <TextField
              form={form}
              name="email"
              label="Email"
              type="email"
              required
            />
            <div className="space-y-1.5">
              <Label htmlFor="phone">
                Phone
                <RequiredMark />
              </Label>
              <Controller
                control={form.control}
                name="phone"
                render={({ field }) => (
                  <PhoneInput
                    id="phone"
                    value={field.value}
                    onChange={field.onChange}
                    aria-invalid={!!form.formState.errors.phone}
                  />
                )}
              />
              {form.formState.errors.phone ? (
                <p className="text-xs text-destructive">
                  {form.formState.errors.phone.message}
                </p>
              ) : null}
            </div>
            <div className="sm:col-span-2">
              <FieldNote>{existingAccountNote(alreadyHere)}</FieldNote>
            </div>
            <TextField form={form} name="teacher_id" label="Staff ID" />
            <SelectField
              form={form}
              name="gender"
              label="Gender"
              options={GENDER_OPTIONS}
              placeholder="Select Gender"
            />
            <TextField
              form={form}
              name="dob"
              label="Date of birth"
              type="date"
              min="1900-01-01"
              max={todayISO()}
            />
            <SelectField
              form={form}
              name="disease"
              label="Speciality"
              options={DISEASE_OPTIONS}
              placeholder="Select Speciality"
            />
          </div>
        </FormSection>

        <FormSection
          label="Employment"
          section="employment"
          open={openSection === "employment"}
          onOpen={() => setOpenSection("employment")}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField form={form} name="designation" label="Designation" />
            <TextField form={form} name="department" label="Department" />
            <TextField form={form} name="qualification" label="Qualification" />
            <TextField form={form} name="experience" label="Experience" />
            <div className="space-y-1.5">
              <Label htmlFor="assigned_room">Assigned room</Label>
              {options.rooms.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No rooms available.
                </p>
              ) : (
                <FormSelect
                  id="assigned_room"
                  value={roomId}
                  onChange={setRoomId}
                  options={options.rooms}
                  placeholder="Select Room"
                />
              )}
            </div>
            <TextField
              form={form}
              name="joining_date"
              label="Joining date"
              type="date"
            />
            <WorkDaysField form={form} />
            {canGiveRole ? (
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="access_role_id">Role</Label>
                <FormSelect
                  id="access_role_id"
                  value={accessRoleId}
                  onChange={setAccessRoleId}
                  options={[
                    { value: "0", label: "Staff (built in)" },
                    ...options.roles,
                  ]}
                />
                <p className="text-xs text-muted-foreground">
                  What they can see and do — the roles on the Roles page.
                  Changing it signs them out, so they sign in again under the
                  new one.
                </p>
              </div>
            ) : null}
          </div>
        </FormSection>

        {seesPay ? (
          <FormSection
            label="Salary Details"
            section="salary"
            open={openSection === "salary"}
            onOpen={() => setOpenSection("salary")}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                form={form}
                name="salary"
                label="Salary"
                type="number"
                prefix="$"
              />
              <SelectField
                form={form}
                name="salary_type"
                label="Salary type"
                options={SALARY_TYPE_OPTIONS}
                placeholder="Select…"
              />
            </div>
          </FormSection>
        ) : null}

        <FormSection
          label="Shift"
          section="shift"
          open={openSection === "shift"}
          onOpen={() => setOpenSection("shift")}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField
              form={form}
              name="assigned_shift"
              label="Shift"
              options={options.shifts}
              placeholder="Select Shift"
            />
            <TextField
              form={form}
              name="effective_from"
              label="Shift effective from"
              type="date"
            />
            {changesStatus ? (
              <SelectField
                form={form}
                name="status"
                label="Status"
                options={STATUS_OPTIONS}
              />
            ) : null}
          </div>
        </FormSection>

        <FormSection
          label="Address"
          section="address"
          open={openSection === "address"}
          onOpen={() => setOpenSection("address")}
        >
          <div className="space-y-1.5">
            <Label htmlFor="address">Address</Label>
            <Textarea id="address" rows={3} {...form.register("address")} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField form={form} name="city" label="City" />
            <TextField form={form} name="state" label="State" />
            <TextField form={form} name="country" label="Country" />
            <TextField
              form={form}
              name="zipcode"
              label="Zip code"
              digitsOnly
              maxLength={9}
            />
          </div>
        </FormSection>
      </div>

      {/* At the bottom of the panel while the form is short; once it is long
          enough to scroll they travel with it. The gap underneath is the
          panel's own. */}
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
          {mode === "create" ? "Submit" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}

/**
 * The weekdays a member of staff works.
 *
 * Part-time staff come in on some days only; a day they are not due in is
 * never counted as one they missed. At least one day stays picked.
 */
function WorkDaysField({ form }: { form: UseFormReturn<FormValues> }) {
  return (
    <div className="space-y-1.5 sm:col-span-2">
      <Label>Works on</Label>
      <Controller
        control={form.control}
        name="work_days"
        render={({ field }) => {
          const picked = parseAttendDays(field.value);
          const toggle = (day: number) => {
            const next = picked.includes(day)
              ? picked.filter((d) => d !== day)
              : [...picked, day];
            if (next.length > 0)
              field.onChange(parseAttendDays(next.join(",")).join(","));
          };
          return (
            <div className="flex flex-wrap gap-2">
              {SCHOOL_WEEKDAYS.map((day) => {
                const on = picked.includes(day.value);
                return (
                  <button
                    key={day.value}
                    type="button"
                    onClick={() => toggle(day.value)}
                    aria-pressed={on}
                    aria-label={day.name}
                    className={cn(
                      "min-w-14 rounded-control border px-3 py-2 text-[13px] font-bold transition-colors",
                      on
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-card text-muted-foreground hover:bg-muted",
                    )}
                  >
                    {day.label}
                  </button>
                );
              })}
            </div>
          );
        }}
      />
      <p className="text-xs text-muted-foreground">
        Days they are not due in are never counted as missed.
      </p>
    </div>
  );
}
