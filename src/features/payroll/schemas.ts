/**
 * Zod schemas for the Payroll feature — shared by the web table/actions and the
 * `/api/payroll` route handlers. Reproduces the legacy `PayrollController` query params
 * (CLAUDE.md §4): optional teacher filter, an optional date range, and a `timestatus` filter
 * (All / Completed / Not Completed).
 */
import { z } from "zod";

import { paginationSchema } from "@/lib/validations";

const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-06-30.");

export const payrollListQuerySchema = paginationSchema.extend({
  teacher_id: z.coerce.number().int().positive().optional(),
  from_date: dateString.optional(),
  to_date: dateString.optional(),
  timestatus: z
    .enum(["all", "completed", "not completed"])
    .optional()
    .default("all"),
});
export type PayrollListQuery = z.infer<typeof payrollListQuerySchema>;

export const payrollDetailQuerySchema = z.object({
  teacher_id: z.coerce.number().int().positive(),
  date: dateString,
});
export type PayrollDetailQuery = z.infer<typeof payrollDetailQuerySchema>;

export const deletePayrollDaySchema = z.object({
  teacher_id: z.coerce.number().int().positive(),
  date: dateString,
});
export type DeletePayrollDayInput = z.infer<typeof deletePayrollDaySchema>;

/** Removing one punch out of a day (legacy `delete-attendance-log`). */
export const deletePayrollPunchSchema = z.object({
  id: z.coerce.number().int().positive(),
});
export type DeletePayrollPunchInput = z.infer<typeof deletePayrollPunchSchema>;

/**
 * Leave / attendance types offered by the "Add Payroll" form, ported verbatim from the legacy
 * `payrolls/index.blade.php` <select name="leavetype"> (CLAUDE.md §4). Stored on
 * `attendances.leaveType` as the code (e.g. "EL").
 */
export const PAYROLL_LEAVE_TYPES = [
  { value: "Regular", label: "Regular" },
  { value: "EL", label: "Earned Leave" },
  { value: "SL", label: "Sick Leave" },
  { value: "HL", label: "Half-day Leave" },
  { value: "WFH", label: "Work From Home" },
  { value: "Un-Approved", label: "Un-Approved" },
] as const;

/**
 * Add a teacher-day attendance punch from the Payroll screen (legacy
 * `storeAtteAndPayroll`): School-Admin only, requires a signature (posted as a file
 * alongside this JSON payload). `intime` is required; `outtime` is optional. Times are
 * `HH:mm` (24h) or `h:mm A` — both accepted by `lib/time.parseTimeToMinutes`.
 */
export const storePayrollSchema = z.object({
  teacher_id: z.coerce.number().int().positive(),
  date: dateString,
  intime: z.string().trim().min(1, "In-time is required"),
  outtime: z.string().trim().optional().nullable(),
  leavetype: z.string().trim().max(50).optional().nullable(),
  remarks: z.string().trim().max(5000).optional().nullable(),
});
export type StorePayrollInput = z.infer<typeof storePayrollSchema>;

/**
 * Editing a punch that is already recorded.
 *
 * `id` names the punch; the rest is what may change. The signature travels
 * outside this shape, as a file — and it is required here as it is on create:
 * a corrected time is its own declaration, and leaving it on the signature
 * given for the time it replaces is what the school asked us to stop.
 */
export const updatePayrollSchema = storePayrollSchema.extend({
  id: z.coerce.number().int().positive(),
});
export type UpdatePayrollInput = z.infer<typeof updatePayrollSchema>;
