/**
 * Zod schemas for the Students (Kids) feature — shared by the web wizard, server
 * actions, and the mobile API route handlers. Composes shared primitives from
 * `@/lib/validations`.
 */
import { z } from "zod";

import {
  birthDateSchema,
  emailSchema,
  paginationSchema,
  phoneSchema,
  zipSchema,
} from "@/lib/validations";

import { formatAttendDays, parseAttendDays } from "./lib/attend-days";

/** Optional free-text field — empty string allowed (normalized to null in the service). */
const optionalText = z.string().trim().max(255).optional().nullable();
const optionalLongText = z.string().trim().max(2000).optional().nullable();

/**
 * Optional calendar date (`YYYY-MM-DD`). Empty is allowed; otherwise it must be a real
 * date with a plausible year (>= 1900) — this rejects garbage values like `0001-01-01`
 * that an HTML date input accepts. (A birth date has its own rule — see
 * `birthDateSchema` — since it may never sit in the future.)
 */
function optionalDate(message: string) {
  return z
    .string()
    .trim()
    .optional()
    .nullable()
    .refine((v) => {
      if (!v) return true;
      const d = new Date(`${v}T00:00:00`);
      if (Number.isNaN(d.getTime())) return false;
      if (d.getFullYear() < 1900) return false;
      return true;
    }, message);
}

/** Optional positive integer id from a form (`""` → undefined, not 0). */
const optionalId = z.preprocess(
  (v) => (v === "" || v === null || v === undefined ? undefined : v),
  z.coerce.number().int().positive().optional(),
);

/**
 * An id that can also be cleared.
 *
 * `optionalId` reads null as "not sent", which is right for a field that can
 * only be set. A part-time room can also be *taken away*, and the two have to
 * be told apart: absent leaves it alone, null empties it.
 */
const clearableId = z.preprocess(
  (v) => (v === "" || v === undefined ? undefined : v),
  z.coerce.number().int().positive().nullable().optional(),
);

/** Optional 10-digit phone — empty allowed; otherwise must be valid. */
const optionalPhone = z
  .string()
  .trim()
  .transform((v) => v.replace(/\D/g, ""))
  .refine(
    (v) => v === "" || v.length === 10,
    "Enter a valid 10-digit phone number",
  )
  .optional();

/** Optional email — empty allowed; otherwise must be valid. */
const optionalEmail = z
  .union([z.literal(""), emailSchema])
  .optional()
  .nullable();

/** A guardian/parent row in the wizard (legacy `kid_second_parents`). */
export const guardianSchema = z.object({
  id: z.coerce.number().int().positive().optional(),
  name: z
    .string()
    .trim()
    .min(1, "Guardian name is required")
    .max(255, "Guardian name cannot be longer than 255 characters"),
  relationship: optionalText,
  phone_number: phoneSchema,
  email: emailSchema,
  address: optionalText,
  is_primary: z.coerce.boolean().default(false),
  parent_priority: z.coerce.number().int().optional().nullable(),
});
export type GuardianInput = z.infer<typeof guardianSchema>;

/** A medication row in the wizard (legacy `kid_medications`). */
export const medicationSchema = z.object({
  id: z.coerce.number().int().positive().optional(),
  name: optionalText,
  dosage: optionalText,
  type: optionalText,
  route: optionalText,
  time: optionalText,
  administer: optionalText,
  /**
   * `teachers.id` of whoever gives this medication.
   *
   * Saving replaces every row, so anything not sent back is gone. This was not
   * carried, which meant each edit quietly unassigned the medicine admin from
   * every medication the student had — and nothing on the form said so.
   */
  medication_given_by: optionalId,
});
export type MedicationInput = z.infer<typeof medicationSchema>;

/** A physician row in the wizard (legacy `kid_physicians`). */
export const physicianSchema = z.object({
  id: z.coerce.number().int().positive().optional(),
  name: optionalText,
  email: optionalEmail,
  phone: optionalText,
  type: optionalText,
});
export type PhysicianInput = z.infer<typeof physicianSchema>;

/** Create/update payload for a student (the legacy wizard steps). */
const studentFormBaseSchema = z.object({
  // Tab 1 — Basic information
  /* Capped to the column. Without it a long name reached MariaDB, which
     refuses it — and by then the child's row and login had been written, so a
     500 left a student with no guardians and no rooms behind. */
  name: z
    .string()
    .trim()
    .min(1, "Student name is required")
    .max(255, "Student name cannot be longer than 255 characters"),
  admission_number: optionalText,
  dob: birthDateSchema,
  gender: optionalText,
  place_of_birth: optionalText,
  joining_date: optionalDate("Enter a valid admission date"),
  status: z.coerce.number().int().default(1),
  disease: optionalText,
  assigned_teacher: optionalId,
  /** Their own room — a full-time one. */
  room_id: optionalId,
  /**
   * A part-time room as well, if they attend one.
   *
   * Left out entirely, the child's part-time room is untouched; sent as null,
   * they are taken out of it. The two rooms are replaced independently, which
   * is what the legacy portal does.
   */
  part_time_room_id: clearableId,
  grade: optionalText,
  education_mode: optionalText,
  /**
   * The weekdays they attend — 1 Monday to 5 Friday, as a list or "1,2,3,4".
   * Left out, the days on file stay as they are; every weekday is stored as
   * nothing, which is also what a student without a schedule has.
   */
  attend_days: z
    .union([z.array(z.coerce.number().int().min(1).max(5)), z.string().trim()])
    .optional()
    .transform((value) =>
      value === undefined
        ? undefined
        : formatAttendDays(
            Array.isArray(value)
              ? value
              : parseAttendDays(value === "" ? "1,2,3,4,5" : value),
          ),
    ),

  // Tab 2 — Address, guardians & emergency contact
  address: optionalText,
  street: optionalText,
  city: optionalText,
  state: optionalText,
  country: optionalText,
  postcode: zipSchema,
  /*
   * Left out means "do not touch these", not "the child has none".
   *
   * The three lists below are written by replacing what is on file, so an
   * absent list used to arrive as `[]` — and a save that simply did not mention
   * a student's parents deleted every one of them, took their contact off the
   * record with it, and cut the family's link to the child in the app. A save
   * says what it means to change; silence is not an instruction.
   */
  guardians: z.array(guardianSchema).optional(),
  em_parent_name: optionalText,
  em_relationship: optionalText,
  em_phone_number: optionalPhone,
  em_email: optionalEmail,
  authorized_pickup: optionalText,

  // Tab 3 — Medical
  allergies: optionalText,
  food_cond: optionalText,
  food_cond_desc: optionalText,
  medication: optionalText,
  ditary_rest: optionalText,

  // Tab 4 — Health & disability
  kid_dis: optionalText,
  kid_dis_desc: optionalText,
  disability: optionalText,
  disability_desc: optionalText,

  // Special needs (Additional Information step)
  behaviour: optionalText,
  behaviour_desc: optionalText,
  accomodation: optionalText,
  accomodation_desc: optionalText,
  summary: optionalLongText,

  // Medication step
  /** Absent means "leave them as they are" — see `guardians` above. */
  medications: z.array(medicationSchema).optional(),
  physicians: z.array(physicianSchema).optional(),
});

/**
 * Contacts must be distinct across the whole record: no two parents/guardians AND no
 * physician may share a phone number or an email with each other (legacy `KidsController`:
 * "Multiple parents could not have same phone number." / "…same email address.", extended
 * to also cover physician contacts). Enforced here so it runs on both the web wizard and
 * the server action; the issue attaches to the offending field so the form highlights it.
 */
export const studentFormSchema = studentFormBaseSchema.superRefine(
  (data, ctx) => {
    // First-seen owner of each phone / email across guardians + physicians.
    const seenPhones = new Map<string, string>();
    const seenEmails = new Map<string, string>();

    const checkPhone = (
      raw: string | null | undefined,
      path: (string | number)[],
    ) => {
      const phone = (raw ?? "").replace(/\D/g, "");
      if (!phone) return;
      if (seenPhones.has(phone)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "This phone number is already used by another contact.",
          path,
        });
      } else {
        seenPhones.set(phone, path.join("."));
      }
    };
    const checkEmail = (
      raw: string | null | undefined,
      path: (string | number)[],
    ) => {
      const email = (raw ?? "").trim().toLowerCase();
      if (!email) return;
      if (seenEmails.has(email)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "This email address is already used by another contact.",
          path,
        });
      } else {
        seenEmails.set(email, path.join("."));
      }
    };

    (data.guardians ?? []).forEach((g, index) => {
      checkPhone(g.phone_number, ["guardians", index, "phone_number"]);
      checkEmail(g.email, ["guardians", index, "email"]);
    });
    (data.physicians ?? []).forEach((p, index) => {
      checkPhone(p.phone, ["physicians", index, "phone"]);
      checkEmail(p.email, ["physicians", index, "email"]);
    });
  },
);
export type StudentFormInput = z.infer<typeof studentFormSchema>;

/**
 * Turning a student on or off — the body of `POST /api/students/status/{id}`.
 *
 * The portal has always had this as a switch on the roster (legacy
 * `kids/status-change`, and the dashboard's own row toggle); the API never
 * carried it, so the phone could filter by status but never set it. The student
 * form deliberately does not write `status` on an update, which is why this is
 * its own call rather than a field in the payload.
 */
export const studentStatusSchema = z.object({
  status: z.coerce
    .number()
    .int()
    .refine((v) => v === 0 || v === 1, {
      message: "Choose either active or inactive.",
    }),
});
export type StudentStatusInput = z.infer<typeof studentStatusSchema>;

/** List/index query (pagination + filters), mirroring the legacy DataTable filters. */
export const studentListQuerySchema = paginationSchema.extend({
  disease: z.string().optional(),
  gender: z.string().optional(),
  status: z.coerce.number().int().optional(),
  /** Today's attendance filter (legacy `attendance_status`): present | absent. */
  attendance_status: z.enum(["present", "absent"]).optional(),
  /**
   * Where the next page starts, as the previous answer's `next_cursor` gave
   * it. For a list that grows on scroll; numbered pages leave it out.
   */
  cursor: z.string().max(500).optional(),
});
export type StudentListQuery = z.infer<typeof studentListQuerySchema>;
