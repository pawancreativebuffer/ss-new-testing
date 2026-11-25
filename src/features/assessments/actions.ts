"use server";

/**
 * Server actions for the Assessments feature (Skills/Types, Tasks/Goals, Assessments).
 * Authenticates via the session cookie + school-portal roles, then delegates to the
 * services. Mirrors the legacy Skill/Task/AssessmentController web endpoints.
 */
import { revalidatePath } from "next/cache";

import { ROUTES } from "@/config/routes";
import { canReadKid } from "@/server/auth/kid-access";
import { officeUser, staffUser } from "@/server/rbac/guards";
import type { PageResult } from "@/server/repositories/_shared";
import type { AccessLevel } from "@/features/roles/modules";
import type { AuthUser } from "@/types";

import {
  assessmentStudentsQuerySchema,
  saveAssessmentsSchema,
  skillFormSchema,
  skillListQuerySchema,
  studentAssessmentQuerySchema,
  taskFormSchema,
  taskListQuerySchema,
  updateSummarySchema,
} from "./schemas";
import * as assessments from "./services/assessments.service";
import * as skills from "./services/skills.service";
import * as tasks from "./services/tasks.service";
import type {
  AssessmentRow,
  AssessmentStudentRow,
  Option,
  SkillListItem,
  StudentAssessmentHeader,
  StudentTypeItem,
  TaskChartData,
  TaskDetail,
  TaskListItem,
  TrialDTO,
} from "./types";

/** The screens these actions belong to, for a written role. */
const ASSESSMENTS = "goal_assessments";
const GOAL_SETUP = "goal_setup";

type ActionResult =
  | { ok: true; id?: number }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

const emptyPage = { items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 };

async function requireSchoolUser(
  needed: AccessLevel = "read",
): Promise<AuthUser | null> {
  /* Staff — or a written role with `needed` on Assessments. Which children
     they reach is `canReadKid`'s, on the same screen. */
  return staffUser(ASSESSMENTS, needed);
}

/**
 * What a teacher is told about a child who is not on their roster.
 *
 * The `/api/assessments/*` routes ask `canReadKid` before every read and
 * write about one child; these actions took the kid id from the screen and
 * asked only for the portal role, so a teacher could open any child's packet,
 * push a remark to their parents, or overwrite the narrative summary on their
 * record.
 */
const NOT_YOUR_STUDENT = "This student isn't in your rooms.";

/** A session with no business recording here — not a lost one, which goes to sign in. */
const NOT_YOURS_TO_RECORD = "You can look at assessments but not record them.";

/**
 * The goal library — Types and the Goals written from them — is the office's.
 *
 * A goal names the children it is set for, so `getTaskAction(id)` and the two
 * reads built on it handed over a child's name and score to anybody who tried
 * an id, with no room scope anywhere: unlike the lists beside them, these take
 * a goal id rather than a child's, so `canReadKid` has nothing to ask about.
 * Both screens are the office's already — Goal Setup and Types are office-only
 * in the sidebar, and `/goals` and `/types` in `src/proxy.ts` — so this is the
 * actions agreeing with the doors. A teacher's own work on a child's goals is
 * the Assessments screens below, which stay theirs.
 */
async function requireOfficeUser(
  needed: AccessLevel = "read",
): Promise<AuthUser | null> {
  /* The office — or a written role with `needed` on Goal setup, the screen
     the goal library and its types sit under. */
  return officeUser(GOAL_SETUP, needed);
}

/** What a teacher is told when they reach for the goal library. */
const OFFICE_ONLY = "Only the office can change the goal library.";

function fieldErrorsFrom(
  issues: readonly { path: PropertyKey[]; message: string }[],
): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path.map(String).join(".");
    if (key && !fieldErrors[key]) fieldErrors[key] = issue.message;
  }
  return fieldErrors;
}

/* --------------------------------- Skills / Types --------------------------------- */

export async function listSkillsAction(
  input: unknown,
): Promise<PageResult<SkillListItem>> {
  const user = await requireOfficeUser();
  if (!user) return emptyPage;
  return skills.listSkills(skillListQuerySchema.parse(input ?? {}));
}

/** Types/skills assigned to one student, with their goal count (legacy student Skills tab). */
export async function getStudentSkillsAction(
  studentId: number,
): Promise<StudentTypeItem[]> {
  const user = await requireSchoolUser();
  if (!user) return [];
  if (!(await canReadKid(user, studentId))) return [];
  const query = skillListQuerySchema.parse({ page: 1, pageSize: 500 });
  const result = await skills.listTypesForStudent(studentId, query);
  return result.items;
}

export async function createSkillAction(input: unknown): Promise<ActionResult> {
  const user = await requireOfficeUser("write");
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const parsed = skillFormSchema.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  const id = await skills.createSkill(parsed.data, user.id);
  revalidatePath(ROUTES.schoolAdmin.skills);
  return { ok: true, id };
}

export async function updateSkillAction(
  id: number,
  input: unknown,
): Promise<ActionResult> {
  const user = await requireOfficeUser("write");
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const parsed = skillFormSchema.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  const ok = await skills.updateSkill(id, parsed.data, user.id);
  if (!ok)
    return {
      ok: false,
      error:
        "We could not find that assessment type. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.skills);
  return { ok: true, id };
}

export async function deleteSkillAction(id: number): Promise<ActionResult> {
  const user = await requireOfficeUser("write");
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const ok = await skills.deleteSkill(id, user.id);
  if (!ok)
    return {
      ok: false,
      error:
        "We could not find that assessment type. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.skills);
  return { ok: true };
}

export async function skillOptionsAction(): Promise<Option[]> {
  const user = await requireOfficeUser();
  if (!user) return [];
  return skills.skillOptions();
}

/* ---------------------------------- Tasks / Goals --------------------------------- */

export async function listTasksAction(
  input: unknown,
): Promise<PageResult<TaskListItem>> {
  const user = await requireOfficeUser();
  if (!user) return emptyPage;
  return tasks.listTasks(taskListQuerySchema.parse(input ?? {}), user);
}

export async function getTaskAction(id: number): Promise<TaskDetail | null> {
  const user = await requireOfficeUser();
  if (!user) return null;
  return tasks.getTask(id);
}

export async function goalDetailRowsAction(
  taskId: number,
): Promise<AssessmentRow[]> {
  const user = await requireOfficeUser();
  if (!user) return [];
  return tasks.getGoalDetailRows(taskId);
}

export async function taskChartDataAction(
  taskId: number,
): Promise<TaskChartData> {
  const user = await requireOfficeUser();
  if (!user) return { chartDataName: [], chartDataScore: [] };
  return tasks.getTaskChartData(taskId);
}

export async function kidOptionsAction(): Promise<Option[]> {
  const user = await requireOfficeUser();
  if (!user) return [];
  return tasks.kidOptionsFor(user);
}

export async function createTaskAction(input: unknown): Promise<ActionResult> {
  const user = await requireOfficeUser("write");
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const parsed = taskFormSchema.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  const id = await tasks.createTask(parsed.data, user);
  revalidatePath(ROUTES.schoolAdmin.goals);
  return { ok: true, id };
}

export async function updateTaskAction(
  id: number,
  input: unknown,
): Promise<ActionResult> {
  const user = await requireOfficeUser("write");
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const parsed = taskFormSchema.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  const ok = await tasks.updateTask(id, parsed.data, user);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that goal. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.goals);
  revalidatePath(ROUTES.schoolAdmin.goalDetail(id));
  return { ok: true, id };
}

export async function deleteTaskAction(id: number): Promise<ActionResult> {
  const user = await requireOfficeUser("write");
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const ok = await tasks.deleteTask(id, user.id);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that goal. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.goals);
  return { ok: true };
}

/* ------------------------------------ Assessments --------------------------------- */

export async function listAssessmentStudentsAction(
  input: unknown,
): Promise<PageResult<AssessmentStudentRow>> {
  const user = await requireSchoolUser();
  if (!user) return emptyPage;
  return assessments.listAssessmentStudents(
    assessmentStudentsQuerySchema.parse(input ?? {}),
    user,
  );
}

export async function getStudentAssessmentAction(
  kidId: number,
  input: unknown,
): Promise<{ header: StudentAssessmentHeader; rows: AssessmentRow[] } | null> {
  const user = await requireSchoolUser();
  if (!user) return null;
  if (!(await canReadKid(user, kidId, ASSESSMENTS))) return null;
  return assessments.getStudentAssessment(
    kidId,
    studentAssessmentQuerySchema.parse(input ?? {}),
  );
}

export async function saveAssessmentsAction(
  input: unknown,
): Promise<ActionResult> {
  const user = await requireSchoolUser("write");
  if (!user)
    return {
      ok: false,
      error: NOT_YOURS_TO_RECORD,
    };
  const parsed = saveAssessmentsSchema.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  /* Every child named in the payload, not just the one whose screen this was
     opened from — one block per task × kid, and each one sends a remark to
     that child's parents. */
  for (const kidId of new Set(parsed.data.assessments.map((a) => a.kid_id))) {
    if (!(await canReadKid(user, kidId, ASSESSMENTS))) {
      return { ok: false, error: NOT_YOUR_STUDENT };
    }
  }
  await assessments.saveAssessments(parsed.data, user.id);
  return { ok: true };
}

export async function updateSummaryAction(
  input: unknown,
): Promise<ActionResult> {
  const user = await requireSchoolUser("write");
  if (!user)
    return {
      ok: false,
      error: NOT_YOURS_TO_RECORD,
    };
  const parsed = updateSummarySchema.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  /* `id` here is the child, not an assessment: this overwrites the narrative
     profile on their record. */
  if (!(await canReadKid(user, parsed.data.id, ASSESSMENTS))) {
    return { ok: false, error: NOT_YOUR_STUDENT };
  }
  const ok = await assessments.updateSummary(parsed.data, user.id);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that student. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.assessmentDetail(parsed.data.id));
  return { ok: true };
}

export async function getTrialsAction(
  kidId: number,
  assessmentId: number,
): Promise<TrialDTO[]> {
  const user = await requireSchoolUser();
  if (!user) return [];
  if (!(await canReadKid(user, kidId, ASSESSMENTS))) return [];
  return assessments.getTrials(kidId, assessmentId);
}

/**
 * The periods the pickers offer.
 *
 * Nothing about a child, but it was the one action in this file with no
 * `getCurrentUser()` at all — a server action is a POST endpoint, so "it only
 * returns years" is the reason it is harmless, not a reason to leave it open.
 */
export async function listPeriodsAction() {
  const user = await requireSchoolUser();
  if (!user) return [];
  return assessments.listPeriods();
}

export async function teacherOptionsAction(): Promise<
  { id: number; name: string | null }[]
> {
  const user = await requireSchoolUser();
  if (!user) return [];
  return assessments.teacherOptions();
}
