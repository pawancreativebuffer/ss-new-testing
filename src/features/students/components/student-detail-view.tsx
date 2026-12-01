"use client";

/**
 * Student profile — tabbed view mirroring the legacy `kids/show.blade.php` (CLAUDE.md §4):
 * Overview · Admission details · Medical Information · Medication · Physicians ·
 * Special needs · Parent's · Media · Incidents.
 *
 * Tabs backed by data we already migrate are populated; the rest (Media, Incidents)
 * show placeholders until those modules land.
 */
import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { DISEASE_TYPE, ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { formatDate, formatPhone, getInitials } from "@/lib/format";
import { formatTimeLabel } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useAuth, useCan } from "@/providers/auth-provider";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ConfirmDialog, EmptyState, useOnce } from "@/shared/ui";
import { AssignedPanel } from "@/features/assignments/components/assigned-panel";
import { StudentIncidents } from "@/features/incidents";

import {
  deleteGuardianAction,
  deleteStudentAction,
  setStudentStatusAction,
  updateStudentListsAction,
} from "../actions";
import { guardiansOf, UNSAVED_GUARDIAN_ID } from "../guardians";
import { attendDaysLabel } from "../lib/attend-days";
import type {
  GuardianInput,
  MedicationInput,
  PhysicianInput,
} from "../schemas";
import type {
  StudentDetail,
  StudentGuardian,
  StudentMedication,
  StudentPhysician,
} from "../types";
import {
  EMPTY_MEDICATION,
  EMPTY_PARENT,
  EMPTY_PHYSICIAN,
  MedicationSheet,
  ParentSheet,
  PhysicianSheet,
} from "./record-sheets";

/**
 * A block of the record, the way the app draws one: label on the left, what it
 * says on the right, a hairline between the lines, and an optional small
 * heading above.
 *
 * Empty fields keep their line and show a dash rather than being dropped — a
 * missing answer is a fact about the record, not a row to hide.
 */
function FieldList({
  title,
  fields,
}: {
  title?: string;
  fields: { label: string; value: ReactNode }[];
}) {
  return (
    <div>
      {title ? (
        <p className="mb-1 text-[12px] font-bold tracking-wide text-muted-foreground uppercase">
          {title}
        </p>
      ) : null}
      <dl>
        {fields.map((field) => (
          <div
            key={field.label}
            className="flex items-start justify-between gap-4 border-t border-border py-2.5 first:border-t-0"
          >
            <dt className="text-xs text-muted-foreground">{field.label}</dt>
            <dd className="min-w-0 text-right text-[14px] font-semibold break-words">
              {field.value || <span className="text-border">—</span>}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function diseaseLabel(disease: string | null): string {
  if (!disease) return "—";
  return DISEASE_TYPE[Number(disease)] ?? disease;
}

/**
 * One row of an editable record list — the card the phone draws.
 *
 * The record's own name is the heading (the medicine, the doctor, the parent),
 * and under it one line per field: what it is on the left, what it says on the
 * right, a hairline between. The web used to box every single field, inside a
 * card, inside the fold — three borders around one word — and to number the
 * cards "Medication Detail 1" while the phone simply names the medicine.
 * A blank keeps its line and shows a dash: on a record, an empty field is a
 * fact, not a row to hide.
 */
function RecordCard({
  title,
  badge,
  action,
  fields,
}: {
  title: string;
  badge?: ReactNode;
  action?: ReactNode;
  fields: { label: string; value: ReactNode }[];
}) {
  return (
    <div className="border-border pt-4 first:pt-0 [&:not(:first-child)]:border-t">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex-1 truncate text-sm font-bold">{title}</p>
        {badge}
        {action}
      </div>
      <dl className="mt-2.5">
        {fields.map((field) => (
          <div
            key={field.label}
            className="flex items-start justify-between gap-4 border-t border-border py-2.5"
          >
            <dt className="text-xs text-muted-foreground">{field.label}</dt>
            <dd className="min-w-0 text-right text-[14px] font-semibold break-words">
              {field.value || <span className="text-border">—</span>}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** The heading a writable list carries: its name, how many, and Add. */
function SectionHeader({
  title,
  count,
  onAdd,
  addLabel = "Add",
}: {
  title: string;
  count: number;
  /** Absent when the person may only read the record. */
  onAdd?: () => void;
  addLabel?: string;
}) {
  return (
    <div className="mb-3 flex items-center gap-2">
      <p className="flex-1 text-[14px] font-bold">
        {title} ({count})
      </p>
      {onAdd ? (
        <Button
          variant="soft-danger"
          size="sm"
          className="rounded-chip"
          onClick={onAdd}
        >
          <Plus className="mr-1 size-4" />
          {addLabel}
        </Button>
      ) : null}
    </div>
  );
}

/** Edit and delete, the pair every row of a writable list carries. */
function RowActions({
  label,
  onEdit,
  onDelete,
}: {
  label: string;
  onEdit?: () => void;
  /** Absent when this row is the last one that may not be removed. */
  onDelete?: () => void;
}) {
  return (
    <>
      {onEdit ? (
        <Button
          variant="soft-success"
          size="icon"
          className="size-8 rounded-chip"
          title={`Edit ${label}`}
          onClick={onEdit}
        >
          <Pencil className="size-4" />
        </Button>
      ) : null}
      {onDelete ? (
        <Button
          variant="soft-danger"
          size="icon"
          className="size-8 rounded-chip"
          title={`Remove ${label}`}
          onClick={onDelete}
        >
          <Trash2 className="size-4" />
        </Button>
      ) : null}
    </>
  );
}

/*
 * What the phone shows, and nothing else.
 *
 * "Assign medication admin" and the "Medicine given by" line under it are gone.
 * The medicine is given by whoever is on shift, and the day's medication log is
 * what records who actually gave it — the app dropped the pair for that reason
 * and the web now says the same thing about a student. Nothing is removed from
 * the database; the column simply is not shown or set from here.
 */
function MedicationCard({
  medication,
  onEdit,
  onDelete,
}: {
  medication: StudentMedication;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  return (
    <RecordCard
      title={medication.name || "Medication"}
      action={
        <RowActions
          label={medication.name || "medication"}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      }
      fields={[
        { label: "Dosage", value: medication.dosage },
        { label: "Type", value: medication.type },
        { label: "Time", value: formatTimeLabel(medication.time) },
        { label: "Route", value: medication.route },
        { label: "Administer", value: medication.administer },
      ]}
    />
  );
}

function PhysicianCard({
  physician,
  onEdit,
  onDelete,
}: {
  physician: StudentPhysician;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  return (
    <RecordCard
      title={physician.name || "Physician"}
      action={
        <RowActions
          label={physician.name || "physician"}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      }
      fields={[
        { label: "Contact Number", value: formatPhone(physician.phone) },
        { label: "Email", value: physician.email },
        { label: "Type", value: physician.type },
      ]}
    />
  );
}

function ParentCard({
  guardian,
  isPrimary,
  isEmergency,
  onEdit,
  onDelete,
}: {
  guardian: StudentGuardian;
  onEdit?: () => void;
  isPrimary: boolean;
  isEmergency: boolean;
  onDelete?: () => void;
}) {
  return (
    <RecordCard
      title={guardian.name || "Parent"}
      badge={
        <>
          {isPrimary ? (
            <Badge className="bg-success-soft text-success-foreground">
              PRIMARY
            </Badge>
          ) : null}
          {isEmergency ? (
            <Badge className="bg-warning-soft text-warning-foreground">
              EMERGENCY
            </Badge>
          ) : null}
        </>
      }
      action={
        <RowActions
          label={guardian.name || "parent"}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      }
      fields={[
        { label: "Relationship to child", value: guardian.relationship },
        {
          label: "Contact Number",
          value: formatPhone(guardian.phone_number),
        },
        { label: "Email", value: guardian.email },
        { label: "Address", value: guardian.address },
      ]}
    />
  );
}

/*
 * The record's own pages — the phone app's list, in its order.
 *
 * Skills is gone from both: it belonged to the old assessment module, which
 * Goals & Assessment replaces. Media has gone the same way — the wall is where
 * the school looks at photographs, and a child's own gallery is still there
 * under Media. Nothing is deleted from the database; the tab simply no longer
 * asks for it.
 */
const LABELS_OF = (key: string) => LABELS[key] ?? key;

const LABELS: Record<string, string> = {
  overview: "Overview",
  admission: "Admission details",
  medical: "Medical Information",
  medication: "Medication",
  physicians: "Physicians",
  "special-needs": "Special needs",
  parents: "Parent's",
  assigned: "Assigned staff",
  incidents: "Incidents",
};

/**
 * One row of the record's accordion.
 *
 * Nine tabs across a 600px panel had to scroll sideways, so the ones a person
 * wanted were usually off-screen and nothing said they were there. Stacked and
 * named, every part of the record is visible at once, and the one being read is
 * the only one open. Closed sections render nothing, so opening a student still
 * costs one request rather than nine.
 */
function RecordSection({
  label,
  open,
  onToggle,
  scroll = false,
  children,
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
  /** Caps the fold and scrolls inside it — for a list that keeps going. */
  scroll?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-chip border border-border bg-card">
      <button
        type="button"
        onClick={onToggle}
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
        <div
          className={cn(
            "border-t border-border px-4 py-4",
            /* Only where the content has no end to it. Every other fold is as
               tall as what it holds. */
            scroll && "max-h-[28rem] overflow-y-auto",
          )}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}

export function StudentDetailView({ student }: { student: StudentDetail }) {
  const router = useRouter();
  const { user } = useAuth();
  /* The record itself — the roll, and removing a child from it — is the
     office's, exactly as it is on the phone. */
  const isOffice =
    useCan("students", "admin") ?? user?.role === ROLE.SCHOOL_ADMIN;
  /* The family list: Write on Students, or Write on Parents alone. */
  const editsRecord =
    useCan("students", "write") ?? user?.role === ROLE.SCHOOL_ADMIN;
  const keepsParents = useCan("parents", "write") ?? false;
  const canEditParents = editsRecord || keepsParents;
  /* Removing a parent is Admin on Students or on Parents. */
  const runsParents = useCan("parents", "admin") ?? false;
  const canRemoveParents = isOffice || runsParents;
  /* The day's care — the medications a child is on and the doctors behind them
     — is kept current by whoever is with them; the family list is the office's,
     exactly as the app splits it. */
  const canEditCare =
    useCan("student_health", "write") ?? user?.role !== ROLE.PARENT;
  /* Removing a medication or physician is Admin on that module for a written
     role. */
  const canRemoveCare =
    useCan("student_health", "admin") ?? user?.role !== ROLE.PARENT;
  const canAddIncident = useCan("incidents", "write") ?? canEditCare;
  const seesCare = useCan("student_health", "read") ?? true;
  /* Parents and Incidents are modules of their own too: No access hides them. */
  const seesParents = useCan("parents", "read") ?? true;
  const seesIncidents = useCan("incidents", "read") ?? true;
  /* Assigning staff by name is the School Admin's, like giving roles. */
  const isSchoolAdmin = user?.role === ROLE.SCHOOL_ADMIN;
  /* The list that is edited is the live one — sending a removed row back would
     bring it to life again. */
  const medications = student.medications;
  const physicians = student.physicians;
  /* Rows if the record has them, else the parent written in the student's
     own columns — the same fallback the app makes. */
  const parents = guardiansOf(student);

  const [editMedication, setEditMedication] = useState<number | "new" | null>(
    null,
  );
  const [removeMedication, setRemoveMedication] = useState<number | null>(null);
  const [editPhysician, setEditPhysician] = useState<number | "new" | null>(
    null,
  );
  const [removePhysician, setRemovePhysician] = useState<number | null>(null);
  const [editParent, setEditParent] = useState<number | "new" | null>(null);
  const [removeParent, setRemoveParent] = useState<StudentGuardian | null>(
    null,
  );
  const [isSaving, startSave] = useTransition();
  const [isActive, setIsActive] = useState(student.status !== 0);
  const [isToggling, startToggle] = useTransition();
  const [isDeleting, startDelete] = useTransition();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isDeletingGuardian, startDeleteGuardian] = useTransition();

  const confirmDeleteGuardian = () => {
    if (!removeParent) return;
    const guardian = removeParent;
    startDeleteGuardian(async () => {
      const res = await deleteGuardianAction(guardian.id);
      if (res.ok) {
        toast.success("Parent deleted.");
        setRemoveParent(null);
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });
  };

  /**
   * Saving one list of the record.
   *
   * Every one of these lists writes through the same endpoint — it takes the
   * whole student — so the server is given the edited list and rebuilds it. The
   * record is read back afterwards rather than patched here: the ids it hands
   * back are the ones the next edit has to work from.
   */
  const saveLists = (
    edits: Parameters<typeof updateStudentListsAction>[1],
    done?: () => void,
  ) =>
    startSave(async () => {
      const res = await updateStudentListsAction(student.id, edits);
      if (res.ok) {
        done?.();
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });

  const medicationDraft = (list: StudentMedication[]): MedicationInput[] =>
    list.map((m) => ({
      id: m.id,
      name: m.name ?? undefined,
      dosage: m.dosage ?? undefined,
      type: m.type ?? undefined,
      route: m.route ?? undefined,
      time: m.time ?? undefined,
      administer: m.administer ?? undefined,
      medication_given_by: m.medication_given_by ?? undefined,
    }));

  const physicianDraft = (list: StudentPhysician[]): PhysicianInput[] =>
    list.map((p) => ({
      id: p.id,
      name: p.name ?? undefined,
      email: p.email ?? undefined,
      phone: p.phone ?? undefined,
      type: p.type ?? undefined,
    }));

  const parentDraft = (list: StudentGuardian[]): GuardianInput[] =>
    list.map((g) => ({
      id: g.id === UNSAVED_GUARDIAN_ID ? undefined : g.id,
      name: g.name ?? "",
      relationship: g.relationship ?? undefined,
      phone_number: g.phone_number ?? "",
      email: g.email ?? "",
      address: g.address ?? undefined,
      is_primary: g.is_primary,
      parent_priority: g.parent_priority,
    }));

  /**
   * On the roll, or not.
   *
   * Nothing is removed by turning it off — every note, photograph and
   * attendance row stays where it is; the child simply stops appearing as a
   * current student.
   */
  const toggleStatus = (next: boolean) => {
    setIsActive(next);
    startToggle(async () => {
      const res = await setStudentStatusAction(student.id, next ? 1 : 0);
      if (res.ok) {
        /* Taking a child off the roll changes who sees them across the whole
           school, and a switch that just slides says nothing about that. It is
           said in words, with the name, so nobody has to guess whether it
           took. */
        const who = student.name ?? "Student";
        toast.success(
          next
            ? `${who} is active again.`
            : `${who} is now inactive — their record stays on file.`,
        );
        router.refresh();
      } else {
        setIsActive(!next);
        toast.error(res.error);
      }
    });
  };

  const [onToggleStatus] = useOnce(toggleStatus);

  const removeStudent = () =>
    startDelete(async () => {
      const res = await deleteStudentAction(student.id);
      if (res.ok) {
        toast.success(`${student.name ?? "Student"} deleted.`);
        router.push(ROUTES.schoolAdmin.students);
      } else {
        toast.error(res.error);
      }
    });

  /*
   * Who wears which badge, and whether the legacy emergency block says anything
   * new — the same rules the app applies: the marked parent, or the first one.
   */
  const primaryParent = parents.find((g) => g.is_primary) ?? parents[0] ?? null;
  const emergencyParent =
    parents.find((g) => (g.parent_priority ?? 0) > 0) ?? parents[0] ?? null;
  const emergencyName = student.em_parent_name?.trim();
  const strangerContact =
    Boolean(emergencyName) &&
    !parents.some((g) => g.name?.trim() === emergencyName);

  /* One section open at a time, and Overview is the one you land on. */
  const [activeTab, setActiveTab] = useState("overview");
  const toggle = (value: string) =>
    setActiveTab((current) => (current === value ? "" : value));

  return (
    <div className="space-y-4">
      {/*
        The face, centred, on the panel itself.

        The phone opens a record this way: the photograph, the name under it,
        the room under that, and nothing drawn around any of it. A card here
        only put a box inside a box.
      */}
      <div className="relative flex flex-col items-center gap-2 pt-1 pb-2 text-center">
        {isOffice ? (
          <label className="absolute top-0 right-0 flex items-center gap-2 text-xs text-muted-foreground">
            {isToggling ? <Loader2 className="size-3.5 animate-spin" /> : null}
            {isActive ? "Active" : "Inactive"}
            <Switch
              checked={isActive}
              disabled={isToggling}
              onCheckedChange={onToggleStatus}
              aria-label={isActive ? "Deactivate student" : "Activate student"}
            />
          </label>
        ) : null}
        <Avatar className="size-20">
          {student.image_url ? (
            <AvatarImage src={student.image_url} alt={student.name ?? ""} />
          ) : null}
          <AvatarFallback className="text-xl">
            {getInitials(student.name)}
          </AvatarFallback>
        </Avatar>
        <div>
          <p className="text-base font-semibold text-foreground">
            {student.name ?? "Student"}
          </p>
          {student.room_name ? (
            <span className="mt-1.5 inline-block rounded-chip bg-muted px-3 py-1 text-[12px] font-bold text-muted-foreground">
              {student.room_name}
            </span>
          ) : null}
        </div>
      </div>

      <div className="space-y-2">
        {/* Overview */}
        <RecordSection
          label={LABELS_OF("overview")}
          open={activeTab === "overview"}
          onToggle={() => toggle("overview")}
        >
          {/*
            The app's overview, field for field: who they are, then where they
            live, then the summary if the record carries one. No "Assigned
            Teacher" — nothing writes that column any more; a child's staff come
            from their room.
          */}
          <div className="space-y-4">
            <FieldList
              fields={[
                { label: "Student Name", value: student.name },
                { label: "Room", value: student.room_name },
                /* Only when they attend one — an empty line about a thing that
                   does not apply is noise. */
                ...(student.part_time_room_name
                  ? [
                      {
                        label: "Part-time room",
                        value: student.part_time_room_name,
                      },
                    ]
                  : []),
                { label: "Date of Birth", value: formatDate(student.dob) },
                { label: "Gender", value: student.gender },
                { label: "Place of Birth", value: student.place_of_birth },
                { label: "Joined On", value: formatDate(student.joining_date) },
                ...(seesParents
                  ? [
                      {
                        label: "Guardian Number",
                        value: formatPhone(student.guardian_phone_number),
                      },
                    ]
                  : []),
                { label: "Added By", value: student.added_by_name },
              ]}
            />
            <FieldList
              title="Address"
              fields={[
                { label: "Address", value: student.address },
                { label: "Street", value: student.street },
                { label: "City", value: student.city },
                { label: "State", value: student.state },
                { label: "Country", value: student.country },
                { label: "Postcode", value: student.postcode },
              ]}
            />
            {student.summary?.trim() ? (
              <div>
                <p className="mb-1 text-[12px] font-bold tracking-wide text-muted-foreground uppercase">
                  Summary
                </p>
                <p className="text-[14px] leading-6">{student.summary}</p>
              </div>
            ) : null}
          </div>
        </RecordSection>

        {/* Admission details */}
        <RecordSection
          label={LABELS_OF("admission")}
          open={activeTab === "admission"}
          onToggle={() => toggle("admission")}
        >
          <FieldList
            fields={[
              { label: "Matrix Score", value: student.admission_number },
              { label: "Grade Applying For", value: student.grade },
              {
                label: "Admission Date",
                value: formatDate(student.joining_date),
              },
              {
                label: "Attends on",
                value: attendDaysLabel(student.attend_days),
              },
              {
                label: "Preferred mode of education",
                value: student.education_mode,
              },
            ]}
          />
        </RecordSection>

        {/* Medical Information */}
        <RecordSection
          label={LABELS_OF("medical")}
          open={activeTab === "medical"}
          onToggle={() => toggle("medical")}
        >
          <FieldList
            fields={[
              { label: "Diagnosis", value: diseaseLabel(student.disease) },
              { label: "Known Allergies", value: student.allergies },
              { label: "Regular Medication", value: student.medication },
              { label: "Dietary Restrictions", value: student.ditary_rest },
              { label: "Specific food condition", value: student.food_cond },
              {
                label: "Food condition details",
                value: student.food_cond_desc,
              },
            ]}
          />
        </RecordSection>

        {/* Medication — Medications & physicians, its own module. */}
        {seesCare ? (
          <RecordSection
            label={LABELS_OF("medication")}
            open={activeTab === "medication"}
            onToggle={() => toggle("medication")}
          >
            <SectionHeader
              title="Medications"
              count={medications.length}
              onAdd={canEditCare ? () => setEditMedication("new") : undefined}
            />
            {medications.length === 0 ? (
              <EmptyState
                title="No medication records"
                description={
                  canEditCare
                    ? "Add one and it appears in the day's medication logs."
                    : "Nothing is on file for this student yet."
                }
              />
            ) : (
              medications.map((medication, index) => (
                <MedicationCard
                  key={medication.id}
                  medication={medication}
                  onEdit={
                    canEditCare ? () => setEditMedication(index) : undefined
                  }
                  onDelete={
                    canRemoveCare ? () => setRemoveMedication(index) : undefined
                  }
                />
              ))
            )}
          </RecordSection>
        ) : null}

        {/* Physicians */}
        {seesCare ? (
          <RecordSection
            label={LABELS_OF("physicians")}
            open={activeTab === "physicians"}
            onToggle={() => toggle("physicians")}
          >
            <SectionHeader
              title="Physicians"
              count={physicians.length}
              onAdd={canEditCare ? () => setEditPhysician("new") : undefined}
            />
            {physicians.length === 0 ? (
              <EmptyState
                title="No physicians"
                description={
                  canEditCare
                    ? "Add the doctor behind a medication so the school can reach them."
                    : "Nothing is on file for this student yet."
                }
              />
            ) : (
              physicians.map((physician, index) => (
                <PhysicianCard
                  key={physician.id}
                  physician={physician}
                  onEdit={
                    canEditCare ? () => setEditPhysician(index) : undefined
                  }
                  onDelete={
                    canRemoveCare ? () => setRemovePhysician(index) : undefined
                  }
                />
              ))
            )}
          </RecordSection>
        ) : null}

        {/* Special needs */}
        <RecordSection
          label={LABELS_OF("special-needs")}
          open={activeTab === "special-needs"}
          onToggle={() => toggle("special-needs")}
        >
          {/*
            Four blocks, as on the phone. "Special needs" is drawn only when the
            record actually holds it: `kid_dis` is a legacy column no form here
            or on the phone writes, so on almost every student it would be two
            permanent dashes under a heading.
          */}
          <div className="space-y-4">
            {student.kid_dis?.trim() || student.kid_dis_desc?.trim() ? (
              <FieldList
                title="Special needs"
                fields={[
                  { label: "Special needs", value: student.kid_dis },
                  { label: "Details", value: student.kid_dis_desc },
                ]}
              />
            ) : null}
            <FieldList
              title="Learning disabilities"
              fields={[
                { label: "Learning Disabilities", value: student.disability },
                { label: "Details", value: student.disability_desc },
              ]}
            />
            <FieldList
              title="Behaviour"
              fields={[
                { label: "Behavioral Challenges", value: student.behaviour },
                { label: "Details", value: student.behaviour_desc },
              ]}
            />
            <FieldList
              title="Accommodations"
              fields={[
                { label: "Accommodations", value: student.accomodation },
                { label: "Details", value: student.accomodation_desc },
              ]}
            />
          </div>
        </RecordSection>

        {/* Parent's */}
        {seesParents ? (
          <RecordSection
            label={LABELS_OF("parents")}
            open={activeTab === "parents"}
            onToggle={() => toggle("parents")}
          >
            {/*
              The family, then the record's own emergency block — and that one
              only when it names somebody the parents above do not. Whoever the
              school calls first is a badge on a parent; the flat `em_*` columns
              are the legacy way of writing the same person down, so on a record
              where they agree the block was four lines repeating a badge.
            */}
            <div className="space-y-4">
              <div>
                <SectionHeader
                  title="Parents"
                  count={parents.length}
                  onAdd={
                    canEditParents ? () => setEditParent("new") : undefined
                  }
                />
                {parents.length === 0 ? (
                  <EmptyState
                    title="No parents on record"
                    description="Nobody is linked to this student yet."
                  />
                ) : (
                  parents.map((g, index) => (
                    <ParentCard
                      key={g.id || `unsaved-${index}`}
                      guardian={g}
                      isPrimary={g === primaryParent}
                      isEmergency={g === emergencyParent}
                      onEdit={
                        canEditParents ? () => setEditParent(index) : undefined
                      }
                      /* The last one stays: a student with no parent has no
                         contact. */
                      onDelete={
                        canRemoveParents && parents.length > 1
                          ? () => setRemoveParent(g)
                          : undefined
                      }
                    />
                  ))
                )}
              </div>

              {strangerContact ? (
                <FieldList
                  title="Emergency contact on the record"
                  fields={[
                    { label: "Name", value: student.em_parent_name },
                    { label: "Relationship", value: student.em_relationship },
                    {
                      label: "Contact Number",
                      value: formatPhone(student.em_phone_number),
                    },
                    { label: "Email", value: student.em_email },
                  ]}
                />
              ) : null}

              {student.authorized_pickup?.trim() ? (
                <FieldList
                  fields={[
                    {
                      label: "Authorized for pickup",
                      value: student.authorized_pickup,
                    },
                  ]}
                />
              ) : null}
            </div>
          </RecordSection>
        ) : null}

        {/* Assigned staff — beside the room, who else works with this child. */}
        {isSchoolAdmin ? (
          <RecordSection
            label={LABELS_OF("assigned")}
            open={activeTab === "assigned"}
            onToggle={() => toggle("assigned")}
          >
            <AssignedPanel side="student" id={student.id} />
          </RecordSection>
        ) : null}

        {/* Incidents — the student's incident reports (legacy Incidents tab). */}
        {seesIncidents ? (
          <RecordSection
            label={LABELS_OF("incidents")}
            open={activeTab === "incidents"}
            onToggle={() => toggle("incidents")}
          >
            {activeTab === "incidents" ? (
              <StudentIncidents
                studentId={student.id}
                canAdd={canAddIncident}
              />
            ) : null}
          </RecordSection>
        ) : null}
      </div>

      {/* Mounted only while open, so each starts from the row that was
          clicked rather than from whatever was edited before. */}
      {editMedication !== null ? (
        <MedicationSheet
          initial={
            editMedication === "new"
              ? EMPTY_MEDICATION
              : (medicationDraft(medications)[editMedication] ??
                EMPTY_MEDICATION)
          }
          isEdit={editMedication !== "new"}
          isSaving={isSaving}
          onCancel={() => setEditMedication(null)}
          onSave={(medication) => {
            const list = medicationDraft(medications);
            saveLists(
              {
                medications:
                  editMedication === "new"
                    ? [...list, medication]
                    : list.map((row, i) =>
                        i === editMedication ? medication : row,
                      ),
              },
              () => setEditMedication(null),
            );
          }}
        />
      ) : null}

      <ConfirmDialog
        open={removeMedication !== null}
        onOpenChange={(open) => !open && setRemoveMedication(null)}
        title="Remove this medication?"
        description={`${
          (removeMedication !== null && medications[removeMedication]?.name) ||
          "This medication"
        } stops appearing in the day's logs. Doses already recorded are kept.`}
        confirmLabel="Remove"
        destructive
        loading={isSaving}
        onConfirm={() => {
          if (removeMedication === null) return;
          saveLists(
            {
              medications: medicationDraft(medications).filter(
                (_, i) => i !== removeMedication,
              ),
            },
            () => setRemoveMedication(null),
          );
        }}
      />

      {editPhysician !== null ? (
        <PhysicianSheet
          initial={
            editPhysician === "new"
              ? EMPTY_PHYSICIAN
              : (physicianDraft(physicians)[editPhysician] ?? EMPTY_PHYSICIAN)
          }
          isEdit={editPhysician !== "new"}
          isSaving={isSaving}
          onCancel={() => setEditPhysician(null)}
          onSave={(physician) => {
            const list = physicianDraft(physicians);
            saveLists(
              {
                physicians:
                  editPhysician === "new"
                    ? [...list, physician]
                    : list.map((row, i) =>
                        i === editPhysician ? physician : row,
                      ),
              },
              () => setEditPhysician(null),
            );
          }}
        />
      ) : null}

      <ConfirmDialog
        open={removePhysician !== null}
        onOpenChange={(open) => !open && setRemovePhysician(null)}
        title="Remove this physician?"
        description={`${
          (removePhysician !== null && physicians[removePhysician]?.name) ||
          "This physician"
        } is taken off the student's record.`}
        confirmLabel="Remove"
        destructive
        loading={isSaving}
        onConfirm={() => {
          if (removePhysician === null) return;
          saveLists(
            {
              physicians: physicianDraft(physicians).filter(
                (_, i) => i !== removePhysician,
              ),
            },
            () => setRemovePhysician(null),
          );
        }}
      />

      {editParent !== null ? (
        <ParentSheet
          initial={
            editParent === "new"
              ? EMPTY_PARENT
              : (parentDraft(parents)[editParent] ?? EMPTY_PARENT)
          }
          isEdit={editParent !== "new"}
          isSaving={isSaving}
          onCancel={() => setEditParent(null)}
          onSave={(parent) => {
            const list = parentDraft(parents);
            saveLists(
              {
                guardians:
                  editParent === "new"
                    ? [...list, parent]
                    : list.map((row, i) => (i === editParent ? parent : row)),
              },
              () => setEditParent(null),
            );
          }}
        />
      ) : null}

      {isOffice ? (
        <div className="pt-2">
          <Button
            variant="soft-danger"
            className="w-full rounded-chip"
            disabled={isDeleting}
            onClick={() => setConfirmDelete(true)}
          >
            {isDeleting ? (
              <Loader2 className="mr-2 size-4 animate-spin" />
            ) : (
              <Trash2 className="mr-2 size-4" />
            )}
            Delete student
          </Button>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete ${student.name ?? "this student"}?`}
        description="Everything on file goes with them — attendance, media, medications, assessments and goals. Their login stops working, and so does a parent's if this was their last child here."
        confirmLabel="Delete"
        destructive
        loading={isDeleting}
        onConfirm={removeStudent}
      />

      <ConfirmDialog
        open={removeParent !== null}
        onOpenChange={(open) => !open && setRemoveParent(null)}
        title="Delete parent?"
        description={
          <>
            <strong>{removeParent?.name ?? "This parent"}</strong> comes off the
            child&apos;s record and stops receiving anything about them. If this
            was their only child here, their login stops working too.
          </>
        }
        confirmLabel="Delete"
        destructive
        loading={isDeletingGuardian}
        onConfirm={confirmDeleteGuardian}
      />
    </div>
  );
}
