/**
 * A member of staff's record, drawn like the student's beside it.
 *
 * The face first, centred and with nothing around it, then the same folds the
 * app opens: Account, Personal, Employment, Shift, Address — each a list of
 * label and answer, a hairline between the lines. It used to be four boxed
 * cards of three-column grids, which read as a form rather than as a person.
 */
"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

import { DISEASE_TYPE, ROLE } from "@/config/constants";
import {
  formatCurrency,
  formatDate,
  formatPhone,
  getInitials,
} from "@/lib/format";
import { formatTimeLabel } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useAuth, useCan } from "@/providers/auth-provider";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { AssignedPanel } from "@/features/assignments/components/assigned-panel";
import { attendDaysLabel } from "@/features/students/lib/attend-days";

import type { TeacherDetail } from "../types";
import { TeacherStatusBadge } from "./teacher-status-badge";

/** One fold of the record — the same row the student's record draws. */
function RecordSection({
  label,
  open,
  onToggle,
  children,
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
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

/** Label on the left, what it says on the right; a blank keeps its line. */
function FieldList({
  fields,
}: {
  fields: { label: string; value: ReactNode; hint?: ReactNode }[];
}) {
  return (
    <dl>
      {fields.map((field) => (
        <div
          key={field.label}
          className="flex items-start justify-between gap-4 border-t border-border py-2.5 first:border-t-0"
        >
          <dt className="text-xs text-muted-foreground">{field.label}</dt>
          <dd className="text-right text-[14px] font-semibold">
            {field.value || <span className="text-border">—</span>}
            {field.hint ? (
              <span className="mt-0.5 block text-[12px] font-normal text-muted-foreground">
                {field.hint}
              </span>
            ) : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function TeacherDetailView({ teacher }: { teacher: TeacherDetail }) {
  /* One fold at a time, and Account is the one you land on. */
  const [openSection, setOpenSection] = useState("account");
  /* Pay is Payroll's; a written role without it is not shown the row. */
  const seesPay = useCan("payroll", "read") ?? true;
  /* Assigning students by name is the School Admin's, like giving roles. */
  const isSchoolAdmin = useAuth().user?.role === ROLE.SCHOOL_ADMIN;
  const toggle = (value: string) =>
    setOpenSection((current) => (current === value ? "" : value));

  const speciality =
    teacher.disease != null
      ? (DISEASE_TYPE[teacher.disease] ?? String(teacher.disease))
      : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-col items-center gap-2 pt-1 pb-2 text-center">
        <Avatar className="size-20">
          {teacher.image_url ? (
            <AvatarImage src={teacher.image_url} alt={teacher.name ?? ""} />
          ) : null}
          <AvatarFallback className="text-xl">
            {getInitials(teacher.name)}
          </AvatarFallback>
        </Avatar>
        <div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <p className="text-base font-semibold">
              {teacher.name ?? "Staff member"}
            </p>
            <TeacherStatusBadge status={teacher.status} />
          </div>
          {teacher.designation ? (
            <span className="mt-1.5 inline-block rounded-chip bg-muted px-3 py-1 text-[12px] font-bold text-muted-foreground">
              {teacher.designation}
            </span>
          ) : null}
        </div>
      </div>

      <div className="space-y-2">
        <RecordSection
          label="Account"
          open={openSection === "account"}
          onToggle={() => toggle("account")}
        >
          <FieldList
            fields={[
              { label: "Email", value: teacher.email },
              { label: "Phone", value: formatPhone(teacher.phone) },
              { label: "Staff ID", value: teacher.teacher_id },
              {
                label: "Rooms",
                value: teacher.rooms.length ? teacher.rooms.join(", ") : null,
              },
            ]}
          />
        </RecordSection>

        <RecordSection
          label="Personal"
          open={openSection === "personal"}
          onToggle={() => toggle("personal")}
        >
          <FieldList
            fields={[
              { label: "Gender", value: teacher.gender },
              { label: "Date of birth", value: formatDate(teacher.dob) },
              { label: "Speciality", value: speciality },
            ]}
          />
        </RecordSection>

        <RecordSection
          label="Employment"
          open={openSection === "employment"}
          onToggle={() => toggle("employment")}
        >
          <FieldList
            fields={[
              { label: "Designation", value: teacher.designation },
              { label: "Department", value: teacher.department },
              { label: "Qualification", value: teacher.qualification },
              { label: "Experience", value: teacher.experience },
              { label: "Assigned class", value: teacher.assign_class },
              { label: "Joined on", value: formatDate(teacher.joining_date) },
              { label: "Works on", value: attendDaysLabel(teacher.work_days) },
              {
                label: "Role",
                value: teacher.access_role_name ?? "Staff (built in)",
              },
              ...(seesPay
                ? [
                    {
                      /* The type says how the number is meant to be read, so the two
                   belong on one line rather than in two rows. */
                      label: "Salary",
                      value:
                        teacher.salary != null
                          ? `${formatCurrency(teacher.salary)}${
                              teacher.salary_type
                                ? ` · ${teacher.salary_type}`
                                : ""
                            }`
                          : null,
                    },
                  ]
                : []),
            ]}
          />
        </RecordSection>

        <RecordSection
          label="Shift"
          open={openSection === "shift"}
          onToggle={() => toggle("shift")}
        >
          <FieldList
            fields={[
              {
                /* The name on its own line, the hours under it — joined with a
                   dot they wrapped in the middle of a time. */
                label: "Shift",
                value: teacher.shift_name,
                hint: teacher.shift_start_time
                  ? `${formatTimeLabel(teacher.shift_start_time)}–${formatTimeLabel(teacher.shift_end_time) ?? ""}`
                  : null,
              },
              {
                label: "Contracted hours",
                value: teacher.total_hours != null ? teacher.total_hours : null,
              },
              {
                label: "Effective from",
                value: formatDate(teacher.shift_effective_from),
              },
            ]}
          />
        </RecordSection>

        <RecordSection
          label="Address"
          open={openSection === "address"}
          onToggle={() => toggle("address")}
        >
          <FieldList
            fields={[
              { label: "Address", value: teacher.address },
              { label: "City", value: teacher.city },
              { label: "State", value: teacher.state },
              { label: "Country", value: teacher.country },
              { label: "Zip code", value: teacher.zipcode },
            ]}
          />
        </RecordSection>

        {isSchoolAdmin ? (
          <RecordSection
            label="Assigned students"
            open={openSection === "assigned"}
            onToggle={() => toggle("assigned")}
          >
            <AssignedPanel side="staff" id={teacher.id} />
          </RecordSection>
        ) : null}
      </div>
    </div>
  );
}
