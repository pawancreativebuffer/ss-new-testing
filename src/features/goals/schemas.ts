/**
 * Zod schemas for the goal engine — shared by the API routes and the web
 * actions. Everything the phone app can send is checked here first.
 */
import { z } from "zod";

import { calendarDateSchema, paginationSchema } from "@/lib/validations";

import { GOAL_TYPE, INPUT_TYPE } from "./types";

/* A real day — the regex alone let `2026-02-30` through, which the database
   then read as the 1st of March. */
const isoDate = calendarDateSchema;

/** One skill, question or task a teacher records under a template. */
export const templateItemSchema = z.object({
  /**
   * The item being edited, when there is one.
   *
   * Sent back as it came so the row survives the edit: everything already
   * recorded against this item points at this id, and a new row would orphan
   * it. Left out for an item being added.
   */
  id: z.coerce.number().int().positive().optional().nullable(),
  title: z.string().trim().min(1, "Give the item a name").max(255),
  input_type: z
    .enum([INPUT_TYPE.PROMPT_ATTEMPTS, INPUT_TYPE.NUMBER, INPUT_TYPE.TEXT])
    .default(INPUT_TYPE.PROMPT_ATTEMPTS),
  /**
   * How many attempts this item asks for.
   *
   * Per item, because a school does not run every skill the same number of
   * times — three tries at matching notes, one at a lesson's grade.
   */
  attempts: z.coerce.number().int().min(1).max(20).default(3),
  extra_fields: z
    .array(
      z.object({
        key: z.string().trim().min(1).max(64),
        label: z.string().trim().min(1).max(64),
        type: z.enum(["text", "number"]).default("text"),
      }),
    )
    .default([]),
  sort_order: z.coerce.number().int().min(0).default(0),
});

export const goalTemplateSchema = z.object({
  name: z.string().trim().min(1, "Name the goal").max(255),
  /* No default: on an edit, silence about the type is not a request to change
     it — the service falls back to what the row already says. */
  goal_type: z
    .enum([GOAL_TYPE.LESSON_COUNT, GOAL_TYPE.PROMPT_SKILL])
    .optional(),
  /**
   * The sentence, with the parts that change left as tokens.
   *
   * `{student}`, `{target}`, `{unit}`, `{due}` and `{room}` are filled in when
   * the goal is given to a child — which is why a template holds neither a
   * name nor a date.
   */
  statement_template: z.string().trim().max(1000).optional().nullable(),
  target_default: z.coerce
    .number()
    .int()
    .min(1)
    .max(100000)
    .optional()
    .nullable(),
  unit: z.string().trim().max(64).optional().nullable(),
  frequency: z.enum(["weekly", "daily"]).default("weekly"),
  mastery_threshold: z.coerce.number().int().min(1).max(100).default(80),
  /** 0: the average decides. N: the latest N recorded days must each reach it. */
  mastery_days: z.coerce.number().int().min(0).max(20).optional(),
  status: z.coerce.number().int().min(0).max(1).default(1),
  items: z.array(templateItemSchema).default([]),
});
export type GoalTemplateInput = z.infer<typeof goalTemplateSchema>;

export const templateListQuerySchema = paginationSchema.extend({
  search: z.string().trim().optional(),
  status: z.coerce.number().int().min(0).max(1).optional(),
});
export type TemplateListQuery = z.infer<typeof templateListQuerySchema>;

/**
 * Giving one or more goals to one child.
 *
 * The due date rides on each goal, not on the template: the same template goes
 * to two children with two different dates.
 */
export const assignGoalsSchema = z.object({
  kid_id: z.coerce.number().int().positive(),
  /**
   * What this set of goals is called — "Quarter 1 assessment", "Annual review".
   *
   * The goals a child is given together are one piece of work, and the school
   * refers to it by name afterwards, so the name is asked for up front.
   */
  title: z.string().trim().min(1, "Name this assessment").max(255),
  /** The year and quarter it is written for; the dates come from the quarter. */
  year_id: z.coerce.number().int().positive().optional().nullable(),
  quarter_id: z.coerce.number().int().positive().optional().nullable(),
  /**
   * Several quarters — the assessment runs from the first one's start to the
   * last one's end (a semester, a half year). Overrides `quarter_id`.
   */
  quarter_ids: z
    .array(z.coerce.number().int().positive())
    .max(12)
    .optional()
    .nullable(),
  goals: z
    .array(
      z.object({
        template_id: z.coerce.number().int().positive(),
        target: z.coerce
          .number()
          .int()
          .min(1)
          .max(100000)
          .optional()
          .nullable(),
        start_date: isoDate.optional(),
        due_date: isoDate.optional().nullable(),
        statement_override: z.string().trim().max(1000).optional().nullable(),
      }),
    )
    .min(1, "Choose at least one goal"),
});
export type AssignGoalsInput = z.infer<typeof assignGoalsSchema>;

export const studentGoalListSchema = paginationSchema.extend({
  kid_id: z.coerce.number().int().positive().optional(),
  status: z.coerce.number().int().min(0).max(2).optional(),
  /** Only the goals under one assessment. */
  group_id: z.coerce.number().int().positive().optional(),
});
export type StudentGoalListQuery = z.infer<typeof studentGoalListSchema>;

export const updateStudentGoalSchema = z.object({
  target: z.coerce.number().int().min(1).max(100000).optional().nullable(),
  due_date: isoDate.optional().nullable(),
  statement_override: z.string().trim().max(1000).optional().nullable(),
  status: z.coerce.number().int().min(0).max(2).optional(),
});
export type UpdateStudentGoalInput = z.infer<typeof updateStudentGoalSchema>;

/**
 * One day of one item, saved whole.
 *
 * The form holds every attempt and every extra value at once, so it sends them
 * at once: what is on screen becomes what is stored, with nothing half-written
 * left behind from a previous save.
 */
export const saveDaySchema = z.object({
  student_goal_id: z.coerce.number().int().positive(),
  item_id: z.coerce.number().int().positive().optional().nullable(),
  date: isoDate,
  /**
   * Why there is nothing to record — `absent`, `no_school`, `field_trip`…
   *
   * The school's workbook never leaves a day blank; it writes what happened
   * instead. Such a day is kept, printed on the report, and left out of every
   * average.
   */
  day_status: z.string().trim().max(32).optional().nullable(),
  attempts: z
    .array(
      z.object({
        attempt_no: z.coerce.number().int().min(1).max(20),
        prompt_code: z.string().trim().max(8).optional().nullable(),
        number_value: z.coerce.number().optional().nullable(),
        text_value: z.string().trim().max(255).optional().nullable(),
      }),
    )
    .default([]),
  /** Lesson names, grades — whatever the item's `extra_fields` asked for. */
  fields: z
    .array(
      z.object({
        key: z.string().trim().min(1).max(64),
        number_value: z.coerce.number().optional().nullable(),
        text_value: z.string().trim().max(255).optional().nullable(),
      }),
    )
    .default([]),
});
export type SaveDayInput = z.infer<typeof saveDaySchema>;

export const weekQuerySchema = z.object({
  /** Any date inside the week being read; the Monday is worked out from it. */
  date: isoDate.optional(),
});
export type WeekQuery = z.infer<typeof weekQuerySchema>;
