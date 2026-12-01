"use client";

/**
 * Student create/edit wizard — mirrors the legacy add/edit-kid modal (CLAUDE.md §4):
 * the child's photograph at the top, then four sections — Students · Parents
 * Information · Additional Information · Medication — drawn as the same
 * accordion the student record uses, so reading a student and writing one look
 * like one screen. One section is open at a time; "Continue" opens the next and
 * the last one submits. String-typed react-hook-form; validates
 * with the shared `studentFormSchema` and posts a `FormData` (so the photo uploads).
 */
import { useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  Camera,
  ChevronDown,
  ImagePlus,
  Loader2,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import {
  Controller,
  useFieldArray,
  useForm,
  useWatch,
  type FieldPath,
  type UseFormReturn,
} from "react-hook-form";
import { toast } from "sonner";

import { ROOM_TYPE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { formatPhone } from "@/lib/format";
import { uploadFailure, uploadToS3 } from "@/lib/upload";
import { cn } from "@/lib/utils";
import { todayISO } from "@/lib/validations";
import { useCan } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError } from "@/shared/ui";
import { FormSelect } from "@/shared/ui/form-select";
import { useCloseAfterSave } from "@/shared/ui/route-drawer";
import { useUnsavedWork } from "@/shared/ui/unsaved-work";
import type { SelectOption } from "@/types";

import { createStudentAction, updateStudentAction } from "../actions";
import { guardiansOf, UNSAVED_GUARDIAN_ID } from "../guardians";
import { parseAttendDays, SCHOOL_WEEKDAYS } from "../lib/attend-days";
import {
  EDUCATION_MODE_OPTIONS,
  GENDER_OPTIONS,
  YES_NO_OPTIONS,
} from "../options";
import {
  studentFormSchema,
  type GuardianInput,
  type MedicationInput,
  type PhysicianInput,
} from "../schemas";
import type { StudentDetail } from "../types";
import {
  EMPTY_MEDICATION,
  EMPTY_PARENT,
  EMPTY_PHYSICIAN,
  MedicationSheet,
  ParentSheet,
  PhysicianSheet,
} from "./record-sheets";

/* ----------------------------------- types ----------------------------------- */

interface GuardianValues {
  id?: number;
  name: string;
  relationship: string;
  phone_number: string;
  email: string;
  address: string;
  is_primary: boolean;
  parent_priority: boolean;
}
interface MedicationValues {
  id?: number;
  name: string;
  dosage: string;
  type: string;
  route: string;
  time: string;
  administer: string;
  /**
   * Not an editable field — carried so saving does not drop it.
   *
   * Saving replaces every medication row, so anything the form does not send
   * back is gone. This is assigned from the student's detail page; without it
   * here, opening the wizard and saving silently unassigned the medicine admin.
   */
  medication_given_by?: number | null;
}
interface PhysicianValues {
  id?: number;
  name: string;
  email: string;
  phone: string;
  type: string;
}

interface FormValues {
  // Basic Details (header)
  admission_number: string;
  disease: string;
  room_id: string;
  part_time_room_id: string;
  // Students
  name: string;
  dob: string;
  gender: string;
  place_of_birth: string;
  address: string;
  street: string;
  city: string;
  country: string;
  state: string;
  postcode: string;
  // Parents
  guardians: GuardianValues[];
  // Additional — Admission
  grade: string;
  joining_date: string;
  /** The weekdays they attend, "1,2,3,4" — every weekday when all five. */
  attend_days: string;
  education_mode: string;
  // Additional — Medical
  allergies: string;
  medication: string;
  ditary_rest: string;
  food_cond: string;
  food_cond_desc: string;
  // Additional — Special needs
  disability: string;
  disability_desc: string;
  behaviour: string;
  behaviour_desc: string;
  accomodation: string;
  accomodation_desc: string;
  // Medication
  medications: MedicationValues[];
  physicians: PhysicianValues[];
}

type TextKey = {
  [K in keyof FormValues]: FormValues[K] extends string ? K : never;
}[keyof FormValues];

/* --------------------------------- options ----------------------------------- */

/** The folds of the form — the key each field belongs to. */
type TabKey = "students" | "parents" | "additional" | "medication";

const FIELD_TAB: Record<string, TabKey> = {
  name: "students",
  dob: "students",
  gender: "students",
  place_of_birth: "students",
  address: "students",
  street: "students",
  city: "students",
  country: "students",
  state: "students",
  postcode: "students",
  guardians: "parents",
  grade: "additional",
  joining_date: "additional",
  attend_days: "additional",
  education_mode: "additional",
  allergies: "additional",
  medication: "additional",
  ditary_rest: "additional",
  food_cond: "additional",
  food_cond_desc: "additional",
  disability: "additional",
  disability_desc: "additional",
  behaviour: "additional",
  behaviour_desc: "additional",
  accomodation: "additional",
  accomodation_desc: "additional",
  medications: "medication",
  physicians: "medication",
};

/* -------------------------------- defaults ----------------------------------- */

function buildDefaults(initial: StudentDetail | null): FormValues {
  const s = (v: string | null | undefined) => v ?? "";
  return {
    admission_number: s(initial?.admission_number),
    disease: s(initial?.disease),
    room_id: initial?.room_id ? String(initial.room_id) : "",
    part_time_room_id: initial?.part_time_room_id
      ? String(initial.part_time_room_id)
      : "",
    name: s(initial?.name),
    dob: s(initial?.dob),
    gender: s(initial?.gender),
    place_of_birth: s(initial?.place_of_birth),
    address: s(initial?.address),
    street: s(initial?.street),
    city: s(initial?.city),
    country: s(initial?.country),
    state: s(initial?.state),
    postcode: s(initial?.postcode),
    /*
     * Nothing on file, nothing on screen.
     *
     * A blank row seeded here drew a card reading "Parent — No details yet"
     * with Edit and Remove beside it, so a brand-new student looked as if a
     * parent had already been written. The list starts empty and the section's
     * own Add button is the way in — the same as the app's step.
     */
    guardians: (initial ? guardiansOf(initial) : []).map((g) => ({
      /* A parent the record only carries in its own `guardian_*` columns has no
         row yet, so it goes back without an id and is written as one. */
      id: g.id === UNSAVED_GUARDIAN_ID ? undefined : g.id,
      name: s(g.name),
      relationship: s(g.relationship),
      phone_number: s(g.phone_number),
      email: s(g.email),
      address: s(g.address),
      is_primary: g.is_primary,
      parent_priority: (g.parent_priority ?? 0) > 0,
    })),
    grade: s(initial?.grade),
    joining_date: s(initial?.joining_date),
    attend_days: parseAttendDays(initial?.attend_days).join(","),
    education_mode: initial?.education_mode ?? "Full Time",
    allergies: s(initial?.allergies),
    medication: s(initial?.medication),
    ditary_rest: s(initial?.ditary_rest),
    food_cond: s(initial?.food_cond),
    food_cond_desc: s(initial?.food_cond_desc),
    disability: s(initial?.disability),
    disability_desc: s(initial?.disability_desc),
    behaviour: s(initial?.behaviour),
    behaviour_desc: s(initial?.behaviour_desc),
    accomodation: s(initial?.accomodation),
    accomodation_desc: s(initial?.accomodation_desc),
    /*
     * The live list, never `medicationsAll`.
     *
     * The form sends back what it holds, so a row that was taken off the record
     * would be put straight back on by opening the wizard and saving it.
     */
    medications:
      (initial?.medications?.length ? initial.medications : null)?.map((m) => ({
        id: m.id,
        name: s(m.name),
        dosage: s(m.dosage),
        type: s(m.type),
        route: s(m.route),
        time: s(m.time),
        administer: s(m.administer),
        medication_given_by: m.medication_given_by,
      })) ?? [],
    physicians:
      (initial?.physicians?.length ? initial.physicians : null)?.map((p) => ({
        id: p.id,
        name: s(p.name),
        email: s(p.email),
        phone: s(p.phone),
        type: s(p.type),
      })) ?? [],
  };
}

/* ---------------------------- reusable field bits ----------------------------- */

function TextField({
  form,
  name,
  label,
  type = "text",
  required,
  min,
  max,
  maxLength,
  numeric,
}: {
  form: UseFormReturn<FormValues>;
  name: TextKey;
  label: string;
  type?: string;
  required?: boolean;
  min?: string;
  max?: string;
  /** Cap the number of characters (a zip is nine digits at most). */
  maxLength?: number;
  /** Ask the phone for its number pad. */
  numeric?: boolean;
}) {
  const error = form.formState.errors[name]?.message as string | undefined;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={name}>
        {label}
        {required ? <span className="text-destructive"> *</span> : null}
      </Label>
      <Input
        id={name}
        type={type}
        min={min}
        max={max}
        maxLength={maxLength}
        inputMode={numeric ? "numeric" : undefined}
        aria-invalid={!!error}
        {...form.register(name)}
      />
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

/**
 * The weekdays a student attends.
 *
 * Some students come four days a week; a day they are not due in is never
 * counted against them. At least one day stays picked — a student due in on
 * no day at all is not a schedule anybody means.
 */
function AttendDaysField({ form }: { form: UseFormReturn<FormValues> }) {
  return (
    <div className="space-y-1.5 sm:col-span-2">
      <Label>Attends on</Label>
      <Controller
        control={form.control}
        name="attend_days"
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
        Days the student is not due in are never counted as absent.
      </p>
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
  name: TextKey;
  label: string;
  options: SelectOption[];
  placeholder?: string;
}) {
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
    </div>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <h3 className="text-sm font-bold">{children}</h3>;
}

/**
 * What is wrong with one row of a list.
 *
 * The rules that run across a whole record — no two contacts may share a phone
 * number or an email — attach their complaint to a path like
 * `guardians.1.email`, which no field on this screen owns: an ordinary family
 * with one household email was refused and nothing was drawn anywhere. The row
 * that is complained about says so.
 */
function rowError(rows: unknown, index: number): string | undefined {
  const row = (rows as Record<string, unknown>[] | undefined)?.[index];
  if (!row) return undefined;
  const messageOf = (value: unknown): string | undefined => {
    const message = (value as { message?: unknown } | null | undefined)
      ?.message;
    return typeof message === "string" && message ? message : undefined;
  };
  return messageOf(row) ?? Object.values(row).map(messageOf).find(Boolean);
}

/** A list entry as the app shows it: what it is, its details, edit and remove. */
function RowCard({
  title,
  detail,
  error,
  onEdit,
  onRemove,
}: {
  title: string;
  detail: string;
  /** What is wrong with this row, said under it. */
  error?: string;
  onEdit: () => void;
  /** Left out when this person may not remove the row. */
  onRemove?: () => void;
}) {
  return (
    <div className="space-y-1.5">
      <div
        className={cn(
          "flex items-center gap-2 rounded-chip border border-border bg-card px-4 py-3",
          error && "border-destructive",
        )}
      >
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold">{title}</p>
          <p className="truncate text-[12px] text-muted-foreground">{detail}</p>
        </div>
        <Button
          type="button"
          variant="soft-success"
          size="icon"
          className="size-8 rounded-chip"
          title={`Edit ${title}`}
          onClick={onEdit}
        >
          <Pencil className="size-4" />
        </Button>
        {onRemove ? (
          <Button
            type="button"
            variant="soft-danger"
            size="icon"
            className="size-8 rounded-chip"
            title={`Remove ${title}`}
            onClick={onRemove}
          >
            <Trash2 className="size-4" />
          </Button>
        ) : null}
      </div>
      <FieldError>{error}</FieldError>
    </div>
  );
}

/**
 * One fold of the form — the same row the student record draws, so the two
 * screens are one design: a titled bar, a chevron, and the fields underneath.
 */
function FormSection({
  label,
  open,
  onOpen,
  children,
}: {
  label: string;
  open: boolean;
  onOpen: () => void;
  children: ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-chip border border-border bg-card">
      <button
        type="button"
        onClick={onOpen}
        aria-expanded={open}
        className={cn(
          "flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-bold transition-colors",
          /* A tinted bar, so the row reads as something that opens rather than
             as a blank card edge. */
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
        <div className="border-t border-border px-4 py-4">{children}</div>
      ) : null}
    </div>
  );
}

/* The form holds every field as a string; the panels speak the payload's own
   shape. These two pairs translate between them. */
function toMedicationInput(row: MedicationValues): MedicationInput {
  return {
    id: row.id,
    name: row.name,
    dosage: row.dosage,
    type: row.type,
    route: row.route,
    time: row.time,
    administer: row.administer,
    medication_given_by: row.medication_given_by ?? undefined,
  };
}

function toMedicationValues(input: MedicationInput): MedicationValues {
  return {
    id: input.id,
    name: input.name ?? "",
    dosage: input.dosage ?? "",
    type: input.type ?? "",
    route: input.route ?? "",
    time: input.time ?? "",
    administer: input.administer ?? "",
    medication_given_by: input.medication_given_by ?? null,
  };
}

function toGuardianInput(row: GuardianValues): GuardianInput {
  return {
    id: row.id,
    name: row.name,
    relationship: row.relationship,
    phone_number: row.phone_number,
    email: row.email,
    address: row.address,
    is_primary: row.is_primary,
    parent_priority: row.parent_priority ? 1 : 0,
  };
}

function toGuardianValues(input: GuardianInput): GuardianValues {
  return {
    id: input.id,
    name: input.name,
    relationship: input.relationship ?? "",
    phone_number: input.phone_number ?? "",
    email: input.email ?? "",
    address: input.address ?? "",
    is_primary: Boolean(input.is_primary),
    parent_priority: (input.parent_priority ?? 0) > 0,
  };
}

function toPhysicianInput(row: PhysicianValues): PhysicianInput {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    type: row.type,
  };
}

function toPhysicianValues(input: PhysicianInput): PhysicianValues {
  return {
    id: input.id,
    name: input.name ?? "",
    email: input.email ?? "",
    phone: input.phone ?? "",
    type: input.type ?? "",
  };
}

/* --------------------------------- component ---------------------------------- */

export function StudentForm({
  mode,
  studentId,
  initial = null,
  options,
}: {
  mode: "create" | "edit";
  studentId?: number;
  initial?: StudentDetail | null;
  options: {
    rooms: (SelectOption & { room_type?: number })[];
    teachers: SelectOption[];
  };
}) {
  const router = useRouter();
  const closeAfterSave = useCloseAfterSave();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<TabKey>("students");
  const seesCare = useCan("student_health", "read") ?? true;
  /* Parents is its own module too; without it the step is left out, and the
     server keeps the family on file as it is. */
  const seesParents = useCan("parents", "read") ?? true;
  /* Removing a parent already on file is Admin on Students or on Parents;
     Write adds and corrects. A new record's form removes freely. */
  const runsStudents = useCan("students", "admin") ?? true;
  const runsParents = useCan("parents", "admin") ?? false;
  const canRemoveParents = mode === "create" || runsStudents || runsParents;
  /* The same for a medication or physician: Admin on that module. */
  const runsCare = useCan("student_health", "admin") ?? true;
  const canRemoveCare = mode === "create" || runsCare;
  /* Which row of a care list is open in its panel — the app's own way of
     writing one: a sheet per entry, not six inputs in the page. */
  const [editMedication, setEditMedication] = useState<number | "new" | null>(
    null,
  );
  const [editPhysician, setEditPhysician] = useState<number | "new" | null>(
    null,
  );
  const [editParent, setEditParent] = useState<number | "new" | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  /* The Parents step complains where the parents would be, not in a toast. */
  const [parentsError, setParentsError] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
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

  /* One list of rooms comes back; the form asks for one of each kind. */
  const fullTimeRooms = options.rooms.filter(
    (room) => room.room_type !== ROOM_TYPE.PART_TIME,
  );
  const partTimeRooms = options.rooms.filter(
    (room) => room.room_type === ROOM_TYPE.PART_TIME,
  );
  const guardians = useFieldArray({ control: form.control, name: "guardians" });
  const medications = useFieldArray({
    control: form.control,
    name: "medications",
  });
  const physicians = useFieldArray({
    control: form.control,
    name: "physicians",
  });

  // Constrain date pickers to a plausible range: no earlier than 1900 and no later than
  // today (a birth/admission date can't be in the future). `toISOString` is UTC — fine
  // as a coarse upper bound for the native date input.

  const applyErrors = (errors: { path: string; message: string }[]) => {
    let firstTab: TabKey | undefined;
    for (const { path, message } of errors) {
      form.setError(path as FieldPath<FormValues>, { message });
      if (!firstTab)
        firstTab = FIELD_TAB[path.split(".")[0] ?? ""] ?? "students";
    }
    if (firstTab) setTab(firstTab);
    /* Said out loud as well as on the field. A complaint can land on a path no
       box on this screen owns — a parent row, a physician row — and the fold it
       opens is further down than the eye goes: Submit appeared to do nothing at
       all. */
    toast.error(errors[0]?.message ?? "Check the form and try again.");
  };

  /**
   * Opening a fold.
   *
   * Nothing is gated: the folds are not steps and a person filling a record in
   * does not always start at the top. What is missing is said when they save,
   * on the fold that holds it.
   */
  const handleTabChange = (value: string) => setTab(value as TabKey);

  const onSubmit = form.handleSubmit((values) => {
    /* The guardian fields on the student — name, phone — are copied from the
       primary parent, so a student saved without one has no contact on file.
       The app blocks the same submit. */
    if (seesParents && values.guardians.length === 0) {
      setTab("parents");
      setParentsError("At least one parent is required.");
      return;
    }
    setParentsError("");

    /*
     * A part-time room is joined from somewhere, so there has to be a
     * somewhere.
     *
     * A child in an after-school group and no room of their own belongs to no
     * teacher: their attendance has nowhere to be taken and the room's staff
     * never see them. The server refuses it too — this is only so the answer
     * arrives beside the box that has to change.
     */
    if (values.part_time_room_id && !values.room_id) {
      setTab("students");
      form.setError("room_id", {
        message:
          "Choose a full-time room first — a part-time room is joined from the student's own room.",
      });
      toast.error("The student needs a full-time room before a part-time one.");
      return;
    }

    const parsed = studentFormSchema.safeParse(values);
    if (!parsed.success) {
      applyErrors(
        parsed.error.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      );
      return;
    }

    startTransition(async () => {
      const fd = new FormData();
      /*
       * An emptied part-time picker means "take them out of it".
       *
       * The schema reads an absent value as "the form did not touch this",
       * which is right for a field that can only be set; here the box is on
       * screen, so empty is an instruction, not a silence.
       */
      fd.append(
        "payload",
        JSON.stringify({
          ...values,
          part_time_room_id: values.part_time_room_id || null,
        }),
      );
      if (imageFile) {
        /* A refused photograph used to be caught by nobody, leaving the form
           spinning with nothing said about why. */
        try {
          fd.append(
            "image_key",
            await uploadToS3(imageFile, { category: "students" }),
          );
        } catch (uploadError) {
          toast.error(uploadFailure(uploadError));
          return;
        }
      }

      const res =
        mode === "create"
          ? await createStudentAction(fd)
          : await updateStudentAction(studentId as number, fd);

      if (res.ok) {
        toast.success(
          mode === "create" ? "Student created." : "Student updated.",
        );
        /* Fire and forget: awaiting every query in the cache holds the
           panel open until the slowest of them answers. */
        void queryClient.invalidateQueries();
        closeAfterSave(ROUTES.schoolAdmin.students);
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
  const watchFood = useWatch({ control: form.control, name: "food_cond" });
  const watchDisability = useWatch({
    control: form.control,
    name: "disability",
  });
  const watchBehaviour = useWatch({
    control: form.control,
    name: "behaviour",
  });
  const watchAccom = useWatch({ control: form.control, name: "accomodation" });
  /* The saved rows, so each card can say what is in it. */
  const watchedMedications = useWatch({
    control: form.control,
    name: "medications",
  });
  const watchedPhysicians = useWatch({
    control: form.control,
    name: "physicians",
  });
  const watchedGuardians = useWatch({
    control: form.control,
    name: "guardians",
  });

  return (
    <form
      onSubmit={onSubmit}
      /* Nothing in the form is squeezed; the panel scrolls — the same shape
         every other form in a panel has. `min-h-full` pinned the footer to the
         panel's bottom edge and ate the gap under it. */
      className="flex flex-1 flex-col gap-4 [&>*]:shrink-0"
    >
      {/*
        The photograph, exactly as the phone asks for it.

        The picture is the button: a round face with a green camera badge on its
        corner. No file input, no "No file chosen", no second button beside it —
        you tap the face to change the face.
      */}
      <section className="flex flex-col items-center gap-2">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          aria-label={imageFile ? "Change photo" : "Upload photo"}
          className="relative block size-24 rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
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
          label="Student's Information"
          open={tab === "students"}
          onOpen={() => handleTabChange("students")}
        >
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                form={form}
                name="admission_number"
                label="Matrix Score"
              />
              <TextField form={form} name="disease" label="Diagnosis" />
              <SelectField
                form={form}
                name="room_id"
                label="Assign Room"
                options={fullTimeRooms}
                placeholder="Select room…"
              />
              {/*
               * A part-time room as well, if they attend one.
               *
               * It is a therapy or an after-school group a child goes to *from*
               * their own room, so it is a second, separate assignment — setting
               * one never replaces the other. Clearing it takes them out of it.
               */}
              <SelectField
                form={form}
                name="part_time_room_id"
                label="Part-Time Room"
                options={partTimeRooms}
                placeholder="None"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                form={form}
                name="name"
                label="Student Name"
                required
              />
              <TextField
                form={form}
                name="dob"
                label="Date of Birth"
                type="date"
                min="1900-01-01"
                max={todayISO()}
              />
              <SelectField
                form={form}
                name="gender"
                label="Gender"
                options={GENDER_OPTIONS}
                placeholder="Select Gender"
              />
              <TextField
                form={form}
                name="place_of_birth"
                label="Place of Birth"
              />
              <TextField form={form} name="address" label="Address" />
              <TextField form={form} name="street" label="Street" />
              <TextField form={form} name="city" label="City" />
              <TextField form={form} name="country" label="Country" />
              <TextField form={form} name="state" label="State" />
              <TextField
                form={form}
                name="postcode"
                label="Postcode"
                maxLength={10}
                numeric
              />
            </div>
          </div>
        </FormSection>

        {seesParents ? (
          <FormSection
            label="Parent's Information"
            open={tab === "parents"}
            onOpen={() => handleTabChange("parents")}
          >
            {/* A parent is written in the same panel as on the record; the step
                lists who has been added so far. */}
            <div>
              <div className="mb-3 flex items-center gap-2">
                <p className="flex-1 text-[14px] font-bold">
                  Parents ({guardians.fields.length})
                </p>
                <Button
                  type="button"
                  variant="soft-success"
                  size="sm"
                  onClick={() => setEditParent("new")}
                >
                  <Plus className="mr-1 size-4" /> Add parent
                </Button>
              </div>

              {guardians.fields.length === 0 ? (
                <div className="space-y-1.5">
                  <p className="rounded-chip border border-dashed border-border px-4 py-5 text-center text-sm text-muted-foreground">
                    Who the school calls. At least one is needed before the
                    record can be saved.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {guardians.fields.map((field, index) => {
                    const row = watchedGuardians?.[index];
                    return (
                      <RowCard
                        key={field.id}
                        title={row?.name || "Parent"}
                        detail={
                          [
                            row?.relationship,
                            row?.phone_number
                              ? formatPhone(row.phone_number)
                              : null,
                            row?.email,
                          ]
                            .filter(Boolean)
                            .join(" · ") || "No details yet"
                        }
                        error={rowError(form.formState.errors.guardians, index)}
                        onEdit={() => setEditParent(index)}
                        onRemove={
                          canRemoveParents
                            ? () => guardians.remove(index)
                            : undefined
                        }
                      />
                    );
                  })}
                </div>
              )}
              {/* Said whether or not a parent has been added — it used to sit
                  inside the empty-list branch, where a record that already had a
                  parent could never reach it. */}
              <div className="mt-1.5">
                <FieldError>{parentsError}</FieldError>
              </div>
            </div>
          </FormSection>
        ) : null}

        <FormSection
          label="Additional Information"
          open={tab === "additional"}
          onOpen={() => handleTabChange("additional")}
        >
          <div className="space-y-6">
            {/* Every field below is named the way the record view names it.
                The legacy wizard's own spellings were carried over with it —
                "Addmission Date", "Preffered mode of education",
                "Accomodations" — so the same fact went by two names depending
                on whether you were reading the record or filling it in. */}
            <div className="space-y-4">
              <SectionTitle>Admission Details</SectionTitle>
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  form={form}
                  name="grade"
                  label="Grade Applying For"
                />
                <TextField
                  form={form}
                  name="joining_date"
                  label="Admission Date"
                  type="date"
                  min="1900-01-01"
                />
                <SelectField
                  form={form}
                  name="education_mode"
                  label="Preferred mode of education"
                  options={EDUCATION_MODE_OPTIONS}
                />
                <AttendDaysField form={form} />
              </div>
            </div>

            <div className="space-y-4">
              <SectionTitle>Medical Information</SectionTitle>
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  form={form}
                  name="allergies"
                  label="Known Allergies"
                />
                <TextField
                  form={form}
                  name="medication"
                  label="Regular Medication"
                />
                <TextField
                  form={form}
                  name="ditary_rest"
                  label="Dietary Restrictions"
                />
                <SelectField
                  form={form}
                  name="food_cond"
                  label="Specific food condition"
                  options={YES_NO_OPTIONS}
                  placeholder="Select"
                />
                {watchFood === "Yes" ? (
                  <TextField
                    form={form}
                    name="food_cond_desc"
                    label="Food condition details"
                  />
                ) : null}
              </div>
            </div>

            <div className="space-y-4">
              <SectionTitle>Special Needs</SectionTitle>
              <div className="grid gap-4 sm:grid-cols-2">
                <SelectField
                  form={form}
                  name="disability"
                  label="Learning Disabilities"
                  options={YES_NO_OPTIONS}
                  placeholder="Select"
                />
                {watchDisability === "Yes" ? (
                  <TextField
                    form={form}
                    name="disability_desc"
                    label="Learning Disabilities details"
                  />
                ) : null}
                <SelectField
                  form={form}
                  name="behaviour"
                  label="Behavioral Challenges"
                  options={YES_NO_OPTIONS}
                  placeholder="Select"
                />
                {watchBehaviour === "Yes" ? (
                  <TextField
                    form={form}
                    name="behaviour_desc"
                    label="Behavioral Challenges details"
                  />
                ) : null}
                <SelectField
                  form={form}
                  name="accomodation"
                  label="Accommodations"
                  options={YES_NO_OPTIONS}
                  placeholder="Select"
                />
                {watchAccom === "Yes" ? (
                  <TextField
                    form={form}
                    name="accomodation_desc"
                    label="Accommodation details"
                  />
                ) : null}
              </div>
            </div>
          </div>
        </FormSection>

        {/* Medications & physicians is its own module; without it the lists
            on file are left as they are. */}
        {seesCare ? (
          <FormSection
            label="Medication"
            open={tab === "medication"}
            onOpen={() => handleTabChange("medication")}
          >
            {/*
            The two care lists, kept the way the app keeps them.

            A medication is written in the same panel here as it is on the
            student's record — name, dosage, type, route, administer, time — and
            what the form shows is the row it produced: the medicine, then its
            details on one quiet line. The web used to lay six inputs per
            medication straight into the wizard, so adding three of them buried
            everything else on the step.
          */}
            <div className="space-y-6">
              <div>
                <div className="mb-3 flex items-center gap-2">
                  <p className="flex-1 text-[14px] font-bold">
                    Medication ({medications.fields.length})
                  </p>
                  <Button
                    type="button"
                    variant="soft-success"
                    size="sm"
                    onClick={() => setEditMedication("new")}
                  >
                    <Plus className="mr-1 size-4" /> Add medication
                  </Button>
                </div>

                {medications.fields.length === 0 ? (
                  <p className="rounded-chip border border-dashed border-border px-4 py-5 text-center text-sm text-muted-foreground">
                    Anything the child takes at school — it can also be added
                    later, from their record.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {medications.fields.map((field, index) => {
                      const row = watchedMedications?.[index];
                      return (
                        <RowCard
                          key={field.id}
                          title={row?.name || "Medication"}
                          detail={
                            [row?.dosage, row?.type, row?.route, row?.time]
                              .filter(Boolean)
                              .join(" · ") || "No details yet"
                          }
                          onEdit={() => setEditMedication(index)}
                          onRemove={
                            canRemoveCare
                              ? () => medications.remove(index)
                              : undefined
                          }
                        />
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <div className="mb-3 flex items-center gap-2">
                  <p className="flex-1 text-[14px] font-bold">
                    Prescribing physician ({physicians.fields.length})
                  </p>
                  <Button
                    type="button"
                    variant="soft-success"
                    size="sm"
                    onClick={() => setEditPhysician("new")}
                  >
                    <Plus className="mr-1 size-4" /> Add physician
                  </Button>
                </div>

                {physicians.fields.length === 0 ? (
                  <p className="rounded-chip border border-dashed border-border px-4 py-5 text-center text-sm text-muted-foreground">
                    The doctor behind a medication, so the school can reach
                    them.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {physicians.fields.map((field, index) => {
                      const row = watchedPhysicians?.[index];
                      return (
                        <RowCard
                          key={field.id}
                          title={row?.name || "Physician"}
                          detail={
                            [
                              row?.type,
                              row?.phone ? formatPhone(row.phone) : null,
                              row?.email,
                            ]
                              .filter(Boolean)
                              .join(" · ") || "No details yet"
                          }
                          error={rowError(
                            form.formState.errors.physicians,
                            index,
                          )}
                          onEdit={() => setEditPhysician(index)}
                          onRemove={
                            canRemoveCare
                              ? () => physicians.remove(index)
                              : undefined
                          }
                        />
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </FormSection>
        ) : null}
      </div>

      {/* Mounted only while open, so each starts from the row that was clicked
          rather than from whatever was edited before. */}
      {editMedication !== null ? (
        <MedicationSheet
          initial={
            editMedication === "new"
              ? EMPTY_MEDICATION
              : toMedicationInput(
                  form.getValues(`medications.${editMedication}`),
                )
          }
          isEdit={editMedication !== "new"}
          isSaving={false}
          onCancel={() => setEditMedication(null)}
          onSave={(medication) => {
            const row = toMedicationValues(medication);
            if (editMedication === "new") medications.append(row);
            else medications.update(editMedication, row);
            setEditMedication(null);
          }}
        />
      ) : null}

      {editPhysician !== null ? (
        <PhysicianSheet
          initial={
            editPhysician === "new"
              ? EMPTY_PHYSICIAN
              : toPhysicianInput(form.getValues(`physicians.${editPhysician}`))
          }
          isEdit={editPhysician !== "new"}
          isSaving={false}
          onCancel={() => setEditPhysician(null)}
          onSave={(physician) => {
            const row = toPhysicianValues(physician);
            if (editPhysician === "new") physicians.append(row);
            else physicians.update(editPhysician, row);
            setEditPhysician(null);
          }}
        />
      ) : null}

      {editParent !== null ? (
        <ParentSheet
          initial={
            editParent === "new"
              ? EMPTY_PARENT
              : toGuardianInput(form.getValues(`guardians.${editParent}`))
          }
          isEdit={editParent !== "new"}
          isSaving={false}
          onCancel={() => setEditParent(null)}
          onSave={(parent) => {
            const row = toGuardianValues(parent);
            if (editParent === "new") guardians.append(row);
            else guardians.update(editParent, row);
            setEditParent(null);
          }}
        />
      ) : null}

      {/*
        The two buttons, at the foot of the panel.

        There is no Back and no Continue any more: the steps are folds you can
        open in any order, so a wizard's forward-and-back was walking you
        through a door that is not there. Saving validates the lot and opens the
        fold holding the first thing that is wrong.

        `mt-auto` puts them at the bottom of the panel while the form is short.
        Once it is long enough to scroll they simply travel with it — pinned,
        they sat on top of the fields passing underneath.
      */}
      <div className="mt-auto flex items-center justify-end gap-2 border-t border-border pt-4">
        <Button
          type="button"
          variant="outline"
          onClick={() => router.back()}
          disabled={isPending}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={isPending}>
          {isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
          {mode === "create" ? "Create student" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
