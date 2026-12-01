"use server";

/**
 * Server actions for Goals & Assessment on the web.
 *
 * The phone app talks to `/api/goals/*`; the web talks to the same services
 * through these actions, so both surfaces read one implementation. Scope,
 * roles and every calculation stay where they were — nothing here decides
 * anything, it only carries the session in.
 */
import { revalidatePath } from "next/cache";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { getCurrentUser } from "@/server/auth/session";
import { ApiError } from "@/server/http";
import { can } from "@/server/rbac/access";
import type { PageResult } from "@/server/repositories/_shared";
import * as repo from "@/server/repositories/goals.repository";
import type { AccessLevel } from "@/features/roles/modules";
import type { AuthUser } from "@/types";

import {
  assignGoalsSchema,
  goalTemplateSchema,
  saveDaySchema,
  studentGoalListSchema,
} from "./schemas";
import {
  goalOverview,
  type GoalOverview,
} from "./services/goal-overview.service";
import {
  buildGoalReport,
  type GoalReport,
} from "./services/goal-report.service";
import {
  assignGoals,
  createTemplate,
  deleteGoalGroup,
  deleteStudentGoal,
  deleteTemplate,
  getGoalGroup,
  getStudentGoal,
  getStudentWeek,
  getTemplate,
  listGoalGroups,
  listTemplates,
  markDayStatus,
  roomOptions,
  saveDay,
  setTemplateStatus,
  studentOptions,
  updateGoalGroup,
  updateStudentGoal,
  updateTemplate,
} from "./services/goals.service";
import { logReportAccess } from "./services/report-access.service";
import { weekRoster, type WeekRoster } from "./services/week-roster.service";
import type {
  GoalGroupDetail,
  GoalGroupListItem,
  GoalTemplateDetail,
  GoalTemplateListItem,
  StudentGoalDetail,
  StudentWeekSheet,
} from "./types";

type ActionResult<T = undefined> =
  | ({ ok: true } & (T extends undefined ? { id?: number } : { data: T }))
  | { ok: false; error: string };

/**
 * The signed-in person. The services decide what each built-in role reaches;
 * staff under a written role are let in only as far as their level on one of
 * `modules` reaches `needed`.
 */
async function requireUser(
  modules: string[],
  needed: AccessLevel = "read",
): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user)
    throw new ApiError("Your session has expired. Please sign in again.", 401);
  if (user.role === ROLE.CUSTOM) {
    for (const screen of modules) {
      if (await can(user, screen, needed)) return user;
    }
    throw new ApiError("Your role does not include this.", 403);
  }
  return user as AuthUser;
}

/** Turns a thrown error into something a screen can put in front of a person. */
function failed(error: unknown): { ok: false; error: string } {
  if (error instanceof ApiError) return { ok: false, error: error.message };
  return { ok: false, error: "Something went wrong. Please try again." };
}

/* --------------------------------- reading -------------------------------- */

export async function listAssessmentsAction(input: {
  page?: number;
  pageSize?: number;
  kid_id?: number;
  status?: number;
}): Promise<PageResult<GoalGroupListItem> | { error: string }> {
  try {
    const user = await requireUser(["goal_assessments"]);
    const query = studentGoalListSchema.parse({
      page: input.page ?? 1,
      pageSize: input.pageSize ?? 20,
      ...(input.kid_id ? { kid_id: input.kid_id } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
    });
    return await listGoalGroups(query, user);
  } catch (error) {
    return { error: failed(error).error };
  }
}

export async function getAssessmentAction(
  id: number,
): Promise<GoalGroupDetail | { error: string }> {
  try {
    const user = await requireUser(["goal_assessments"]);
    const group = await getGoalGroup(id, user);
    if (!group)
      return {
        error: "We could not find that assessment. It may have been removed.",
      };
    return group;
  } catch (error) {
    return { error: failed(error).error };
  }
}

export async function getStudentWeekAction(
  kidId: number,
  week?: string,
): Promise<StudentWeekSheet | { error: string }> {
  try {
    const user = await requireUser(["goal_week"]);
    return await getStudentWeek(kidId, week, user);
  } catch (error) {
    return { error: failed(error).error };
  }
}

export async function getGoalAction(
  id: number,
): Promise<StudentGoalDetail | { error: string }> {
  try {
    const user = await requireUser(["goal_assessments"]);
    const goal = await getStudentGoal(id, user);
    if (!goal)
      return {
        error: "We could not find that goal. It may have been removed.",
      };
    return goal;
  } catch (error) {
    return { error: failed(error).error };
  }
}

export async function getReportAction(
  id: number,
): Promise<GoalReport | { error: string }> {
  try {
    const user = await requireUser(["goal_assessments"]);
    const report = await buildGoalReport(id, user);
    if (!report)
      return {
        error: "We could not find that goal. It may have been removed.",
      };
    await logReportAccess(user, "viewed", [report.kid_id], "Goal report", {
      student_goal_ids: [report.student_goal_id],
    });
    return report;
  } catch (error) {
    return { error: failed(error).error };
  }
}

/** Every child's goals for a year, quarter by quarter. */
export async function goalOverviewAction(
  yearId: number | null,
  /** One student only — their whole year, from an assessment. */
  kidId?: number,
): Promise<GoalOverview | { error: string }> {
  try {
    const user = await requireUser(["goal_assessments"]);
    return await goalOverview(yearId, user, kidId);
  } catch (error) {
    return { error: failed(error).error };
  }
}

/** Every student's week: who is filled in, who is waiting. */
export async function weekRosterAction(
  date: string,
): Promise<WeekRoster | { error: string }> {
  try {
    const user = await requireUser(["goal_week"]);
    return await weekRoster(date, user);
  } catch (error) {
    return { error: failed(error).error };
  }
}

export async function listTemplatesAction(input: {
  page?: number;
  search?: string;
}): Promise<PageResult<GoalTemplateListItem> | { error: string }> {
  try {
    await requireUser(["goal_setup", "goal_assessments"]);
    return await listTemplates({
      page: input.page ?? 1,
      pageSize: 20,
      search: input.search,
      sortBy: "created_at",
      sortDir: "desc",
    });
  } catch (error) {
    return { error: failed(error).error };
  }
}

export async function getTemplateAction(
  id: number,
): Promise<GoalTemplateDetail | { error: string }> {
  try {
    await requireUser(["goal_setup", "goal_assessments"]);
    const template = await getTemplate(id);
    if (!template)
      return {
        error: "We could not find that goal. It may have been removed.",
      };
    return template;
  } catch (error) {
    return { error: failed(error).error };
  }
}

/** The lists a form needs: students, prompt levels, days off, the school year. */
export async function goalOptionsAction(): Promise<
  | {
      students: { id: number; name: string }[];
      /** Rooms and the children in each, for giving one assessment to a class. */
      rooms: { id: number; name: string; kid_ids: number[] }[];
      prompt_levels: {
        code: string;
        label: string;
        score: number;
        min_average: number;
      }[];
      day_statuses: { code: string; label: string }[];
      years: {
        id: number;
        name: string;
        is_default: boolean;
        quarters: {
          id: number;
          name: string;
          start_date: string;
          end_date: string;
        }[];
      }[];
    }
  | { error: string }
> {
  try {
    const user = await requireUser(["goal_week", "goal_assessments"]);
    const [students, rooms, levels, statuses, years, quarters] =
      await Promise.all([
        studentOptions(user),
        roomOptions(user),
        repo.promptLevels(),
        repo.dayStatuses(),
        repo.years(),
        repo.quarters(null),
      ]);

    return {
      students,
      rooms,
      prompt_levels: levels.map((level) => ({
        code: level.code,
        label: level.label,
        score: level.score,
        min_average: level.min_average,
      })),
      day_statuses: statuses.map((status) => ({
        code: status.code,
        label: status.label,
      })),
      years: years.map((year) => ({
        id: Number(year.id),
        name: year.name,
        is_default: year.is_default === 1,
        quarters: quarters
          .filter((quarter) => Number(quarter.year_id) === Number(year.id))
          .map((quarter) => ({
            id: Number(quarter.id),
            name: quarter.name,
            start_date: quarter.start_date.toISOString().slice(0, 10),
            end_date: quarter.end_date.toISOString().slice(0, 10),
          })),
      })),
    };
  } catch (error) {
    return { error: failed(error).error };
  }
}

/* --------------------------------- writing -------------------------------- */

export async function createAssessmentAction(input: {
  kid_id: number;
  title: string;
  year_id?: number;
  quarter_id?: number | null;
  goals: { template_id: number; target?: number | null; due_date?: string }[];
}): Promise<ActionResult> {
  try {
    const user = await requireUser(["goal_assessments"], "admin");
    const parsed = assignGoalsSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error:
          parsed.error.issues[0]?.message ??
          "Please check the details and try again.",
      };
    }
    const created = await assignGoals(parsed.data, user);
    revalidatePath(ROUTES.schoolAdmin.goalAssessment);
    return { ok: true, id: created.group_id };
  } catch (error) {
    return failed(error);
  }
}

/** Students given one assessment in one go — a class, or a hand-picked few. */
const MAX_STUDENTS_AT_ONCE = 200;

/**
 * The same assessment, written for several students.
 *
 * Each student gets their own — their own goals and their own records, exactly
 * as if it had been written for them alone — so a class can share a set of
 * goals while every child is still scored on their own. One student's failure
 * (a goal they already have, a child out of scope) does not stop the rest; the
 * ones that failed come back by name.
 */
export async function createAssessmentsAction(input: {
  kid_ids: number[];
  title: string;
  year_id?: number;
  quarter_id?: number | null;
  goals: { template_id: number; target?: number | null; due_date?: string }[];
}): Promise<
  | { ok: true; created: number; failed: { kid_id: number; error: string }[] }
  | { ok: false; error: string }
> {
  try {
    const user = await requireUser(["goal_assessments"], "admin");
    const kidIds = [...new Set(input.kid_ids)];
    if (kidIds.length === 0)
      return { ok: false, error: "Choose at least one student." };
    if (kidIds.length > MAX_STUDENTS_AT_ONCE)
      return {
        ok: false,
        error: `Choose ${MAX_STUDENTS_AT_ONCE} students or fewer at a time.`,
      };

    const { kid_ids: _ignored, ...rest } = input;
    const inputs = [];
    for (const kidId of kidIds) {
      const parsed = assignGoalsSchema.safeParse({ ...rest, kid_id: kidId });
      if (!parsed.success) {
        return {
          ok: false,
          error:
            parsed.error.issues[0]?.message ??
            "Please check the details and try again.",
        };
      }
      inputs.push(parsed.data);
    }

    // One after another: each writes its own group, goals and fixed goals.
    let created = 0;
    const failedRows: { kid_id: number; error: string }[] = [];
    for (const data of inputs) {
      try {
        await assignGoals(data, user);
        created += 1;
      } catch (error) {
        failedRows.push({ kid_id: data.kid_id, error: failed(error).error });
      }
    }
    if (created > 0) revalidatePath(ROUTES.schoolAdmin.goalAssessment);
    return { ok: true, created, failed: failedRows };
  } catch (error) {
    return failed(error);
  }
}

export async function deleteAssessmentAction(
  id: number,
): Promise<ActionResult> {
  try {
    const user = await requireUser(["goal_assessments"], "admin");
    await deleteGoalGroup(id, user);
    revalidatePath(ROUTES.schoolAdmin.goalAssessment);
    return { ok: true, id };
  } catch (error) {
    return failed(error);
  }
}

export async function saveDayAction(input: unknown): Promise<ActionResult> {
  try {
    const user = await requireUser(["goal_week"], "write");
    const parsed = saveDaySchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error:
          parsed.error.issues[0]?.message ??
          "Please check the details and try again.",
      };
    }
    await saveDay(parsed.data, user);
    revalidatePath(ROUTES.schoolAdmin.goalWeek);
    return { ok: true };
  } catch (error) {
    return failed(error);
  }
}

/**
 * A whole day of a child's sheet, every goal at once.
 *
 * The web fills a day in one dialog; one request for it rather than one per
 * item, which on a ten-goal day was forty round trips. Each item is still
 * checked and saved exactly as `saveDayAction` does it.
 */
export async function saveDaysAction(inputs: unknown[]): Promise<ActionResult> {
  try {
    const user = await requireUser(["goal_week"], "write");
    const parsed = [];
    for (const input of inputs) {
      const result = saveDaySchema.safeParse(input);
      if (!result.success) {
        return {
          ok: false,
          error:
            result.error.issues[0]?.message ??
            "Please check the details and try again.",
        };
      }
      parsed.push(result.data);
    }
    for (const input of parsed) await saveDay(input, user);
    revalidatePath(ROUTES.schoolAdmin.goalWeek);
    return { ok: true };
  } catch (error) {
    return failed(error);
  }
}

/** A day status (ABST, NO SCHOOL…) for many students' assessments at once. */
export async function markDayStatusAction(input: {
  group_ids: number[];
  date: string;
  day_status: string;
  overwrite: boolean;
}): Promise<
  | { ok: true; marked: number; skipped: number; students: number }
  | { ok: false; error: string }
> {
  try {
    const user = await requireUser(["goal_week"], "write");
    const ids = [...new Set(input.group_ids)].filter(
      (id) => Number.isInteger(id) && id > 0,
    );
    if (ids.length === 0)
      return { ok: false, error: "Choose at least one student." };
    if (ids.length > 200)
      return { ok: false, error: "Choose 200 students or fewer at a time." };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date))
      return { ok: false, error: "Choose the day." };
    const result = await markDayStatus(
      {
        group_ids: ids,
        date: input.date,
        day_status: input.day_status,
        overwrite: Boolean(input.overwrite),
      },
      user,
    );
    revalidatePath(ROUTES.schoolAdmin.goalWeek);
    return { ok: true, ...result };
  } catch (error) {
    return failed(error);
  }
}

/** Renames an assessment, moves its due date, completes or deactivates it. */
export async function updateAssessmentAction(
  id: number,
  input: { title?: string; status?: number; due_date?: string | null },
): Promise<ActionResult> {
  try {
    const user = await requireUser(["goal_assessments"], "write");
    if (input.title !== undefined && !input.title.trim()) {
      return { ok: false, error: "Name this assessment." };
    }
    const done = await updateGoalGroup(
      id,
      { ...input, title: input.title?.trim() },
      user,
    );
    if (!done)
      return { ok: false, error: "That assessment is not there any more." };
    revalidatePath(ROUTES.schoolAdmin.goalAssessment);
    return { ok: true, id };
  } catch (error) {
    return failed(error);
  }
}

export async function updateGoalAction(
  id: number,
  input: { status?: number; target?: number | null; due_date?: string | null },
): Promise<ActionResult> {
  try {
    const user = await requireUser(["goal_assessments"], "write");
    await updateStudentGoal(id, input, user);
    revalidatePath(ROUTES.schoolAdmin.goalAssessment);
    return { ok: true, id };
  } catch (error) {
    return failed(error);
  }
}

export async function deleteGoalAction(id: number): Promise<ActionResult> {
  try {
    const user = await requireUser(["goal_assessments"], "admin");
    await deleteStudentGoal(id, user);
    revalidatePath(ROUTES.schoolAdmin.goalAssessment);
    return { ok: true, id };
  } catch (error) {
    return failed(error);
  }
}

export async function saveTemplateAction(
  id: number | null,
  input: unknown,
): Promise<ActionResult> {
  try {
    const user = await requireUser(["goal_setup"], "write");
    const parsed = goalTemplateSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error:
          parsed.error.issues[0]?.message ??
          "Please check the details and try again.",
      };
    }
    const savedId = id
      ? (await updateTemplate(id, parsed.data, user))
        ? id
        : 0
      : await createTemplate(parsed.data, user);
    if (!savedId)
      return {
        ok: false,
        error: "We could not find that goal. It may have been removed.",
      };
    revalidatePath(ROUTES.schoolAdmin.goalSetup);
    return { ok: true, id: savedId };
  } catch (error) {
    return failed(error);
  }
}

export async function setTemplateStatusAction(
  id: number,
  status: number,
): Promise<ActionResult> {
  try {
    const user = await requireUser(["goal_setup"], "write");
    await setTemplateStatus(id, status, user);
    revalidatePath(ROUTES.schoolAdmin.goalSetup);
    return { ok: true, id };
  } catch (error) {
    return failed(error);
  }
}

export async function deleteTemplateAction(id: number): Promise<ActionResult> {
  try {
    const user = await requireUser(["goal_setup"], "admin");
    await deleteTemplate(id, user);
    revalidatePath(ROUTES.schoolAdmin.goalSetup);
    return { ok: true, id };
  } catch (error) {
    return failed(error);
  }
}

/** Writes one school year and its quarters, and the words for days off. */
export async function saveSchoolYearAction(input: {
  id?: number | null;
  name: string;
  is_default: boolean;
  quarters: { name: string; start_date: string; end_date: string }[];
  day_statuses?: { code: string; label: string }[];
}): Promise<ActionResult> {
  try {
    const user = await requireUser(["goal_setup"], "admin");
    /* The office — or a written role with Admin on Goal setup, let in above. */
    if (user.role !== ROLE.SCHOOL_ADMIN && user.role !== ROLE.CUSTOM) {
      return { ok: false, error: "Only the office can change the year." };
    }

    const id = await repo.saveYear(
      {
        id: input.id ?? null,
        name: input.name,
        is_default: input.is_default,
        quarters: input.quarters.map((quarter) => ({
          name: quarter.name,
          start_date: new Date(`${quarter.start_date}T00:00:00.000Z`),
          end_date: new Date(`${quarter.end_date}T00:00:00.000Z`),
        })),
      },
      user.id,
    );

    if (input.day_statuses) await repo.saveDayStatuses(input.day_statuses);
    revalidatePath(ROUTES.schoolAdmin.goalSetup);
    return { ok: true, id };
  } catch (error) {
    return failed(error);
  }
}
