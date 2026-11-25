/**
 * Zod schemas for the Attendance feature — shared by the web forms/actions and the
 * `/api/attendance` route handlers. Reproduces the legacy `AttendancesController` +
 * `AttendanceQrController` validation (CLAUDE.md §4).
 */
import { z } from "zod";

import { calendarDateSchema, paginationSchema } from "@/lib/validations";

/* A real day, not just four-two-two digits: `2026-13-45` used to pass this and
   reach the database. `calendarDateSchema` says what went wrong. */
const dateString = calendarDateSchema;

/** Student-attendance list (one date at a time, optional name search). */
export const studentAttendanceQuerySchema = paginationSchema.extend({
  date: dateString,
});
export type StudentAttendanceQuery = z.infer<
  typeof studentAttendanceQuerySchema
>;

/** Monthly summary range. */
export const monthlyAttendanceQuerySchema = paginationSchema.extend({
  from: dateString,
  to: dateString,
});
export type MonthlyAttendanceQuery = z.infer<
  typeof monthlyAttendanceQuerySchema
>;

export const absentAttendanceQuerySchema = paginationSchema.extend({
  date: dateString,
});
export type AbsentAttendanceQuery = z.infer<typeof absentAttendanceQuerySchema>;

/** Present list (one date at a time, optional name search). */
export const presentAttendanceQuerySchema = paginationSchema.extend({
  date: dateString,
});
export type PresentAttendanceQuery = z.infer<
  typeof presentAttendanceQuerySchema
>;

/**
 * Staff, a day at a time — the register the office reads in the morning.
 *
 * Everyone on the books is in the answer, present or not, which is why this
 * takes a date rather than a span: a day is what can be said to be complete.
 */
export const staffDayQuerySchema = paginationSchema.extend({
  date: dateString,
});
export type StaffDayQuery = z.infer<typeof staffDayQuerySchema>;

/** One person's month, as days. */
export const staffMonthQuerySchema = z.object({
  teacher_id: z.coerce.number().int().positive(),
  from: dateString,
  to: dateString,
});
export type StaffMonthQuery = z.infer<typeof staffMonthQuerySchema>;

/** One person's day, as the sessions it actually held. */
export const staffDaySessionsQuerySchema = z.object({
  teacher_id: z.coerce.number().int().positive(),
  date: dateString,
});
export type StaffDaySessionsQuery = z.infer<typeof staffDaySessionsQuerySchema>;

export const teacherAttendanceQuerySchema = paginationSchema.extend({
  date: dateString.optional(),
  /** A span instead of one day — both ends inclusive. */
  from: dateString.optional(),
  to: dateString.optional(),
  teacher_id: z.coerce.number().int().positive().optional(),
});
export type TeacherAttendanceQuery = z.infer<
  typeof teacherAttendanceQuerySchema
>;

/** Staff attendance shaped for a chart: one entry per day in the span. */
/** A day of the chart is a day of work; a span past a year is not a chart. */
const MAX_SUMMARY_DAYS = 366;

export const teacherSummaryQuerySchema = z
  .object({
    from: dateString,
    to: dateString,
  })
  .refine((v) => v.from <= v.to, {
    message: "The end date must come after the start date.",
    path: ["to"],
  })
  .refine(
    (v) =>
      (Date.parse(`${v.to}T00:00:00Z`) - Date.parse(`${v.from}T00:00:00Z`)) /
        86_400_000 <
      MAX_SUMMARY_DAYS,
    { message: `Span must be under ${MAX_SUMMARY_DAYS} days`, path: ["to"] },
  );
export type TeacherSummaryQuery = z.infer<typeof teacherSummaryQuerySchema>;

/** Mark a student present/absent for a date (legacy `store` bulk maps boolean → 1/0). */
export const markStudentSchema = z.object({
  student_id: z.coerce.number().int().positive(),
  date: dateString,
  status: z.coerce.number().int().min(0).max(4),
  intime: z.string().trim().optional().nullable(),
  outtime: z.string().trim().optional().nullable(),
  droped_by_name: z.string().trim().max(255).optional().nullable(),
  picked_by_name: z.string().trim().max(255).optional().nullable(),
});
export type MarkStudentInput = z.infer<typeof markStudentSchema>;

/** Mark a student absent (legacy `markAbsent`/`markAsAbsent`). */
export const markAbsentSchema = z.object({
  student_id: z.coerce.number().int().positive(),
  date: dateString,
  absent_time: z.string().trim().optional().nullable(),
  absent_note: z.string().trim().max(1000).optional().nullable(),
});
export type MarkAbsentInput = z.infer<typeof markAbsentSchema>;

/** Update an absent note (legacy `updateAbsentNote`). */
export const updateAbsentNoteSchema = z.object({
  id: z.coerce.number().int().positive(),
  absent_note: z.string().trim().max(1000).optional().nullable(),
});

/** Mark a teacher present for a date (legacy `storeTeacherAttandance`). */
export const markTeacherSchema = z.object({
  teacher_id: z.coerce.number().int().positive(),
  date: dateString,
  status: z.coerce.number().int().min(0).max(4).default(1),
  intime: z.string().trim().optional().nullable(),
  outtime: z.string().trim().optional().nullable(),
});
export type MarkTeacherInput = z.infer<typeof markTeacherSchema>;

/**
 * A member of staff checking in or out by location, with a signature — the
 * way a parent drops off and picks up. No code is scanned.
 */
export const staffCheckInSchema = z
  .object({
    /* Bounded the way the parent's drop-off below is. Unbounded, a latitude of
       1000 went into a `Decimal(10,8)` column on the refusal path — the place
       that writes down a failed press — and came back as a 500 instead. */
    latitude: z.coerce.number().min(-90).max(90),
    longitude: z.coerce.number().min(-180).max(180),
    accuracy: z.coerce.number(),
    /** The drawing itself, as a `data:image/png;base64,…`. */
    signature: z.string().min(1).optional(),
    /**
     * Or the key of a signature the phone already uploaded to S3.
     *
     * One of the two has to be there. A signature is small, but it travels the
     * same road as every other upload now: straight to the bucket, and only the
     * key comes here.
     */
    signature_key: z.string().min(1).optional(),
    /** What the phone calls this press — see `studentCheckInSchema`. */
    request_id: z.string().trim().min(8).max(64).optional(),
  })
  .refine((input) => Boolean(input.signature || input.signature_key), {
    path: ["signature"],
    message: "A signature is required.",
  });
export type StaffCheckInInput = z.infer<typeof staffCheckInSchema>;

/**
 * A parent's drop-off / pick-up.
 *
 * Time and date are deliberately not taken from the client — the server writes
 * them from its own clock, as the legacy app does. Changing a device's clock
 * cannot forge a time. Whether it counts as a drop or a pick is also the
 * server's decision.
 */
export const studentCheckInSchema = z
  .object({
    student_id: z.coerce.number().int().positive(),
    latitude: z.coerce.number().min(-90).max(90),
    longitude: z.coerce.number().min(-180).max(180),
    /** How trustworthy the GPS fix is, in metres. */
    accuracy: z.coerce.number().nonnegative(),
    /** Who dropped off or picked up — defaults to the parent's own name. */
    by_name: z.string().trim().max(255).optional(),
    /**
     * The parent's signature, as a `data:image/png;base64,…` capture.
     *
     * Required, at both ends of the day. This is the record of who handed a child
     * over and who took them away, and a row without one cannot answer that. It
     * was optional so a failed signature pad would not stop a child being
     * dropped off; the school would rather the parent tried again than have a
     * drop-off nobody signed for.
     */
    signature: z.string().min(1).optional(),
    /** Or the key of one the phone uploaded to S3 itself. */
    signature_key: z.string().min(1).optional(),
    /**
     * The morning's questions, answered as the child is handed over.
     *
     * They travel with the drop-off so the school can keep them where they
     * belong: against this child, on this day. Sent on their own they were
     * written against the parent alone — a family with two children had one
     * pile of answers between them, and no day could be read back.
     */
    answers: z
      .array(
        z.object({
          question_id: z.coerce.number().int().positive(),
          options_ids: z.array(z.string()).optional(),
          answer: z.string().nullish(),
        }),
      )
      .optional(),
    /**
     * What the phone calls this press.
     *
     * One name per press of Drop or Pick, kept until the server answers. The
     * same name arriving again is the same press — a retry, or a tap the phone
     * never heard the answer to — and is answered with what it was answered
     * before. A different name is a different press, even a few seconds later,
     * which is how a pick-up straight after a drop-off stays a pick-up.
     */
    request_id: z.string().trim().min(8).max(64).optional(),
  })
  .refine((input) => Boolean(input.signature || input.signature_key), {
    path: ["signature"],
    message: "A signature is required.",
  });

export type StudentCheckInInput = z.infer<typeof studentCheckInSchema>;
