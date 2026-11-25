/**
 * Goal engine DTOs — JSON-safe, and the same shapes the phone app parses.
 *
 * One engine, two kinds of goal so far: `lesson_count` counts things finished
 * (IXL lessons), `prompt_skill` scores how much help each attempt needed. A
 * third kind should be a new configuration, never a new module.
 */

export const GOAL_TYPE = {
  LESSON_COUNT: "lesson_count",
  PROMPT_SKILL: "prompt_skill",
} as const;

export const GOAL_STATUS = {
  STOPPED: 0,
  ACTIVE: 1,
  COMPLETED: 2,
} as const;

/** How a teacher records one item. */
export const INPUT_TYPE = {
  /** n attempts, each one a prompt level. */
  PROMPT_ATTEMPTS: "prompt_attempts",
  NUMBER: "number",
  TEXT: "text",
} as const;

export interface PromptLevel {
  code: string;
  label: string;
  /** Out of 100 — IND 100, GP 80, VP 60, PP 40, FP 20 by default. */
  score: number;
  /** The lowest average read as this level — over 85 is IND, and so on. */
  min_average?: number;
}

export interface GoalTemplateItem {
  id: number;
  title: string;
  input_type: string;
  /** How many attempts this item asks for — its own, not the template's. */
  attempts: number;
  /** Values recorded beside the attempts, such as a lesson name or a grade. */
  extra_fields: { key: string; label: string; type: "text" | "number" }[];
  sort_order: number;
}

export interface GoalTemplateListItem {
  id: number;
  name: string;
  goal_type: string;
  /** The sentence with its tokens — the picker previews it before assigning. */
  statement_template: string | null;
  /** Every child has it; it is never assigned by hand and always goes last. */
  is_fixed: boolean;
  version: number;
  target_default: number | null;
  unit: string | null;
  mastery_threshold: number;
  mastery_days: number;
  status: number;
  item_count: number;
  created_at: string | null;
}

export interface GoalTemplateDetail extends GoalTemplateListItem {
  frequency: string;
  items: GoalTemplateItem[];
}

/** Where a goal stands against its own dates. */
export const SCHEDULE_STATUS = {
  ON_TRACK: "on_track",
  BEHIND: "behind",
  AT_RISK: "at_risk",
  DONE: "done",
} as const;

export interface GoalProgress {
  /** Lessons finished, or days recorded for a prompt goal. */
  completed: number;
  target: number | null;
  remaining: number | null;
  /** 0–100. For a prompt goal this is the average score of every attempt. */
  score_pct: number | null;
  /** True when the average is at or above the template's mastery threshold. */
  mastered: boolean;
  /** What the pace says: on_track / behind / at_risk / done. */
  schedule_status: string;
  /** What this week's share of the target works out at. */
  weekly_target: number | null;
  /** Done this week already. */
  weekly_done: number;
  /** Weeks left before the due date, today included. */
  weeks_remaining: number | null;
}

/**
 * An assessment — one child, one title, the goals given under it.
 *
 * This is what a school's list shows: the packet, not its seven parts. The
 * parts are read by opening it.
 */
export interface GoalGroupListItem {
  id: number;
  kid_id: number;
  student_name: string | null;
  title: string;
  /** The quarter it was written for, when the office named one. */
  quarter_id: number | null;
  /** The last quarter, when it was written for more than one. */
  end_quarter_id: number | null;
  quarter_name: string | null;
  year_name: string | null;
  start_date: string | null;
  /** The last date any goal in it runs to. */
  due_date: string | null;
  goal_count: number;
  status: number;
  /** 0–100 across every goal in it, or null when nothing is recorded yet. */
  score_pct: number | null;
  /** The least happy of its goals — one behind makes the packet behind. */
  schedule_status: string;
  created_at: string | null;
}

export interface GoalGroupDetail extends GoalGroupListItem {
  goals: StudentGoalListItem[];
}

export interface StudentGoalListItem {
  id: number;
  kid_id: number;
  /** The assessment it was given under. */
  group_id: number | null;
  student_name: string | null;
  template_id: number;
  template_name: string;
  goal_type: string;
  statement: string;
  target: number | null;
  unit: string | null;
  start_date: string;
  due_date: string | null;
  status: number;
  progress: GoalProgress;
}

export interface StudentGoalDetail extends StudentGoalListItem {
  mastery_threshold: number;
  mastery_days: number;
  items: GoalTemplateItem[];
  prompt_levels: PromptLevel[];
}

/** One attempt or one extra value, as it was recorded. */
export interface GoalEntryValue {
  item_id: number | null;
  attempt_no: number;
  prompt_code: string | null;
  number_value: number | null;
  text_value: string | null;
  field_key: string | null;
}

/** One goal's week inside a student's sheet. */
export interface WeekGoalSheet {
  student_goal_id: number;
  /** The assessment this goal was given under — the sheet's own heading. */
  group_id: number | null;
  group_title: string | null;
  goal_type: string;
  /** On every child's sheet, and printed last — IXL. */
  is_fixed: boolean;
  template_name: string;
  statement: string;
  items: GoalTemplateItem[];
  days: GoalDay[];
}

/**
 * A child's week, every goal on it.
 *
 * The school keeps one sheet per child per week with each goal's grid one
 * after another, IXL last. This is that sheet.
 */
export interface StudentWeekSheet {
  kid_id: number;
  student_name: string | null;
  week_of: string;
  /** The grade on the student's profile, to fill in a grade field. */
  student_grade?: string | null;
  prompt_levels: PromptLevel[];
  /** Why a day might have no work on it — ABST, NO SCHOOL, Field trip… */
  day_statuses: { code: string; label: string }[];
  goals: WeekGoalSheet[];
  /**
   * Days up to and including this one sit in a closed quarter and cannot be
   * recorded on by this reader. Null when nothing is closed to them.
   */
  locked_through?: string | null;
}

export interface GoalDay {
  /** `YYYY-MM-DD`. */
  date: string;
  /** Monday … Friday, for the grid's column heading. */
  weekday: string;
  entries: GoalEntryValue[];
  /** 0–100 for the day, or null when nothing was recorded. */
  score_pct: number | null;
  /** Set when the day says why instead of carrying work. */
  day_status?: string | null;
  day_status_label?: string | null;
  /**
   * Every save of this day, newest first — the first is what is on the sheet,
   * the rest were replaced by it. Empty when nothing was ever recorded.
   */
  history?: { by: string | null; at: string; current: boolean }[];
}

export interface GoalWeek {
  /** The Monday of the week being read. */
  week_of: string;
  days: GoalDay[];
  /** 0–100 across the week, or null when the week is empty. */
  score_pct: number | null;
  /** Lessons finished in this week — for a counted goal. */
  completed: number;
  /** True when the week's average reached the template's threshold. */
  mastered: boolean;
}
