/**
 * Zod schemas for the Teachers / Staff feature — shared by the web form, server actions,
 * and the `/api/staff` route handlers. Composes shared primitives from `@/lib/validations`.
 */
import { z } from "zod";

import {
  birthDateSchema,
  emailSchema,
  paginationSchema,
  phoneSchema,
  zipSchema,
} from "@/lib/validations";
import {
  formatAttendDays,
  parseAttendDays,
} from "@/features/students/lib/attend-days";

const optionalText = z.string().trim().max(255).optional().nullable();

/** Optional positive integer from a form (`""` → undefined, not 0). */
const optionalId = z.preprocess(
  (v) => (v === "" || v === null || v === undefined ? undefined : v),
  z.coerce.number().int().positive().optional(),
);

/**
 * Optional pay figure — `""` → undefined, and inside the bounds of real money.
 *
 * It was an unbounded `z.coerce.number()`, so `-5000` saved and payroll then
 * showed a day's work as `-$227.27`, and `1e9` saved just as happily. Nobody is
 * paid a negative amount; the ceiling is set high enough for a yearly figure
 * typed into a Monthly box and low enough that a stray keypress is caught.
 */
const optionalSalary = z.preprocess(
  (v) => (v === "" || v === null || v === undefined ? undefined : v),
  z.coerce
    .number()
    .min(0, "Salary cannot be negative")
    .max(1_000_000, "Salary looks too large — please check the figure")
    .optional(),
);

/** Optional password — empty allowed (kept unchanged on edit); else min length. */
const optionalPassword = z
  .union([
    z.literal(""),
    z.string().min(8, "Password must be at least 8 characters"),
  ])
  .optional();

export const teacherFormSchema = z.object({
  // Account (linked `users` row)
  /* `.max(255)`: the column is a VarChar(255), and a longer name was accepted
     here and then refused by MariaDB as an unexplained save failure. */
  name: z.string().trim().min(1, "Name is required").max(255),
  email: emailSchema,
  phone: phoneSchema,
  password: optionalPassword,

  // Personal
  teacher_id: optionalText,
  gender: optionalText,
  dob: birthDateSchema,
  disease: optionalId,

  // Employment
  qualification: optionalText,
  department: optionalText,
  designation: optionalText,
  experience: optionalText,
  assign_class: optionalText,
  joining_date: optionalText,
  /**
   * The weekdays they work — 1 Monday to 5 Friday, as a list or "1,3,5". Left
   * out, the days on file stay as they are; every weekday is stored as
   * nothing, which is also what somebody without a schedule has.
   */
  work_days: z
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
  salary: optionalSalary,
  salary_type: optionalText,
  status: z.coerce.number().int().default(1),

  // Room / shift assignment (legacy `assigned_room[]`, `assigned_shift`, `effective_from`).
  // Writes `room_teachers` (role 2) + a `teacher_shift_assignments` row on save.
  //
  // A list of one: the field is an array because the legacy form posted
  // `assigned_room[]` and old records hold several, but a member of staff is in
  // one room — part-time or full-time, one — so anything past the first is
  // dropped rather than saved and later half-believed.
  assigned_room: z
    .array(z.coerce.number().int().positive())
    .optional()
    .default([])
    .transform((rooms) => rooms.slice(0, 1)),
  assigned_shift: optionalId,
  effective_from: optionalText,

  /* The role they work under: a role written on the Roles page, or 0 for
     built-in Staff. Absent leaves it as it is. */
  access_role_id: z.coerce.number().int().min(0).optional(),

  // Address
  address: optionalText,
  city: optionalText,
  state: optionalText,
  country: optionalText,
  zipcode: zipSchema,
});
export type TeacherFormInput = z.infer<typeof teacherFormSchema>;

export const teacherListQuerySchema = paginationSchema.extend({
  disease: z.coerce.number().int().optional(),
  gender: z.string().optional(),
  status: z.coerce.number().int().optional(),
});
export type TeacherListQuery = z.infer<typeof teacherListQuerySchema>;
