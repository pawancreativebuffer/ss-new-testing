/**
 * Assessments feature DTOs — JSON-safe (no BigInt/Date). Mirrors the legacy
 * skills / tasks / kids_assessments / kids_assesments_trials tables (CLAUDE.md §6).
 */

/* --------------------------------- Skills / Types --------------------------------- */

export interface SkillListItem {
  id: number;
  skill_name: string | null;
  /** Live count of non-deleted tasks (legacy `associated_task`). */
  associated_task: number;
}

/** A goal under a type, with its creating teacher (legacy `getTypeAsPerStudent`). */
export interface StudentTypeTask {
  id: number;
  skill_id: number | null;
  task_name: string | null;
  teacher_name: string | null;
}

/** A type assigned to one student, with its goals (legacy `getTypeAsPerStudent`). */
export interface StudentTypeItem extends SkillListItem {
  tasks: StudentTypeTask[];
}

/* ---------------------------------- Tasks / Goals --------------------------------- */

export interface TaskListItem {
  id: number;
  task_name: string | null;
  skill_id: number | null;
  skill_name: string | null;
  total_students: number;
}

/** A simple option for selects (types, kids, teachers). */
export interface Option {
  value: number;
  label: string;
}

export interface TaskDetail {
  id: number;
  task_name: string | null;
  skill_id: number | null;
  skill_name: string | null;
  kid_ids: number[];
  total_students: number;
  created_at: string | null;
  created_by_name: string | null;
}

/** One kid row on the Goal-detail / assessment-detail table. */
export interface AssessmentRow {
  kid_id: number;
  kid_name: string | null;
  kidAssessment_id: number | null;
  task_id: number;
  task_name: string | null;
  skill_name: string | null;
  /** Latest selected code on the KidsAssessment (mapped), or null. */
  assessments: string | null;
  remarks: string | null;
  /** Number of trials recorded. */
  assessments_trial: number;
  /** Score percentage string, e.g. "60%". */
  score: string;
}

export interface TaskChartData {
  chartDataName: string[];
  chartDataScore: number[];
}

/* ------------------------------------ Assessments --------------------------------- */

export interface AssessmentStudentRow {
  kid_id: number;
  name: string | null;
  image_url: string | null;
  period: string;
}

export interface TrialDTO {
  id: number;
  kid_id: number | null;
  kids_assessments_id: number | null;
  assessments: string | null;
  remarks: string | null;
  assessment_marks: number | null;
}

/** A KidsAssessment header with its trials (legacy eager-loaded shape). */
export interface AssessmentWithTrials {
  id: number;
  kid_id: number | null;
  task_id: number | null;
  assessments: string | null;
  remarks: string | null;
  kids_assessments_trials: TrialDTO[];
}

/** One kid + their assessments for the bulk-trials view. */
export interface MultiTrialKid {
  id: number;
  name: string | null;
  kidsAssessments: AssessmentWithTrials[];
}

/** Task + the requested kids' assessments/trials (legacy `getMultipleKidsAssesmentsTrials`). */
export interface MultiTrialTask {
  id: number;
  task_name: string | null;
  skill_id: number | null;
  kids: MultiTrialKid[];
}

export interface StudentAssessmentHeader {
  kid_id: number;
  name: string | null;
  guardian_name: string | null;
  assigned_teacher: number | null;
  teacher_name: string | null;
  image_url: string | null;
  summary: string | null;
  period: string;
}
