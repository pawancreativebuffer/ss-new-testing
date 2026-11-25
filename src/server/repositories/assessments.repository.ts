import "server-only";

/**
 * Data access for KidsAssessment (`kids_assessments`) + trials (`kids_assesments_trials`)
 * — backs the legacy AssessmentController (CLAUDE.md §4). Period filters use a contiguous
 * date range (Jan–Jun / Jul–Dec) on `tasks.created_at`.
 */
import { db } from "@/server/db";
import type { Prisma } from "@/generated/prisma/client";

import {
  notDeleted,
  resolveOrderBy,
  skipTake,
  type PageParams,
  type SortParams,
} from "./_shared";

export interface PeriodRange {
  /** Inclusive start (e.g. year-01-01 or year-07-01). */
  start: Date;
  /** Exclusive end (e.g. year-07-01 or year+1-01-01). */
  end: Date;
}

/** Date range for a period half (1 = Jan–Jun, 2 = Jul–Dec) — UTC. */
export function periodRange(year: number, half: 1 | 2): PeriodRange {
  return half === 1
    ? {
        start: new Date(Date.UTC(year, 0, 1)),
        end: new Date(Date.UTC(year, 6, 1)),
      }
    : {
        start: new Date(Date.UTC(year, 6, 1)),
        end: new Date(Date.UTC(year + 1, 0, 1)),
      };
}

/** Non-deleted task ids created within the period range. */
async function taskIdsInPeriod(range: PeriodRange): Promise<number[]> {
  const tasks = await db.tasks.findMany({
    where: {
      deleted_at: null,
      created_at: { gte: range.start, lt: range.end },
    },
    select: { id: true },
  });
  return tasks.map((t) => Number(t.id));
}

/** Distinct kid ids that have a task assigned within the period. */
export async function kidIdsWithTasksInPeriod(
  range: PeriodRange,
): Promise<number[]> {
  const taskIds = await taskIdsInPeriod(range);
  if (taskIds.length === 0) return [];
  const links = await db.kid_task.findMany({
    where: { task_id: { in: taskIds }, deleted_at: null },
    select: { kid_id: true },
  });
  return [...new Set(links.map((l) => l.kid_id))];
}

/** Distinct kid ids that have any (non-deleted) task assigned — the "All periods" filter. */
export async function kidIdsWithAnyTasks(): Promise<number[]> {
  const tasks = await db.tasks.findMany({
    where: { deleted_at: null },
    select: { id: true },
  });
  const taskIds = tasks.map((t) => Number(t.id));
  if (taskIds.length === 0) return [];
  const links = await db.kid_task.findMany({
    where: { task_id: { in: taskIds }, deleted_at: null },
    select: { kid_id: true },
  });
  return [...new Set(links.map((l) => l.kid_id))];
}

export interface StudentListFilters {
  search?: string;
  /** Kid-id allow-list (period ∩ teacher scope). */
  kidIds: number[];
}

/** Paginated kids for the assessments index (already scoped to the period). */
export async function listAssessmentStudents(
  filters: StudentListFilters,
  page: PageParams,
  sort?: SortParams,
) {
  if (filters.kidIds.length === 0) return { rows: [], total: 0 };
  const where: Prisma.kidsWhereInput = {
    deleted_at: null,
    id: { in: filters.kidIds.map((k) => BigInt(k)) },
    ...(filters.search ? { name: { contains: filters.search } } : {}),
  };
  const orderBy = resolveOrderBy<Prisma.kidsOrderByWithRelationInput>(
    sort,
    { name: (dir) => ({ name: dir }) },
    { name: "asc" },
  );
  const [rows, total] = await Promise.all([
    db.kids.findMany({
      where,
      orderBy,
      select: { id: true, name: true, image: true },
      ...skipTake(page),
    }),
    db.kids.count({ where }),
  ]);
  return { rows, total };
}

/** Tasks for a kid within the period (legacy detail view rows). */
export async function kidTasksInPeriod(kidId: number, range: PeriodRange) {
  const links = await db.kid_task.findMany({
    where: { kid_id: kidId, deleted_at: null },
    select: { task_id: true },
  });
  const taskIds = links.map((l) => l.task_id);
  if (taskIds.length === 0) return [];
  return db.tasks.findMany({
    where: {
      id: { in: taskIds.map((t) => BigInt(t)) },
      deleted_at: null,
      created_at: { gte: range.start, lt: range.end },
    },
    orderBy: { id: "desc" },
  });
}

/* ----------------------------- KidsAssessment ----------------------------- */

export function findKidsAssessment(kidId: number, taskId: number) {
  return db.kids_assessments.findFirst({
    where: { kid_id: BigInt(kidId), task_id: BigInt(taskId), ...notDeleted },
    orderBy: { id: "desc" },
  });
}

export function findKidsAssessmentById(id: number) {
  return db.kids_assessments.findFirst({
    where: { id: BigInt(id), ...notDeleted },
  });
}

export async function createKidsAssessment(
  data: Prisma.kids_assessmentsUncheckedCreateInput,
) {
  const row = await db.kids_assessments.create({ data, select: { id: true } });
  return Number(row.id);
}

export function updateKidsAssessment(
  id: number,
  data: Prisma.kids_assessmentsUncheckedUpdateInput,
) {
  return db.kids_assessments.update({ where: { id: BigInt(id) }, data });
}

/* -------------------------------- Trials ---------------------------------- */

export function trialsByAssessment(kidId: number, assessmentId: number) {
  return db.kids_assesments_trials.findMany({
    where: {
      kid_id: BigInt(kidId),
      kids_assessments_id: BigInt(assessmentId),
      ...notDeleted,
    },
    orderBy: { id: "asc" },
  });
}

export function findTrial(id: number) {
  return db.kids_assesments_trials.findFirst({
    where: { id: BigInt(id), ...notDeleted },
  });
}

/** All non-deleted KidsAssessment rows for a kid (legacy `Kid::kidsAssessments`). */
export function kidsAssessmentsForKid(kidId: number) {
  return db.kids_assessments.findMany({
    where: { kid_id: BigInt(kidId), ...notDeleted },
    orderBy: { id: "desc" },
  });
}

export async function trialCount(assessmentId: number): Promise<number> {
  return db.kids_assesments_trials.count({
    where: { kids_assessments_id: BigInt(assessmentId), ...notDeleted },
  });
}

/** Sum of `assessment_marks` for an assessment's trials. */
export async function trialMarksSum(assessmentId: number): Promise<number> {
  const agg = await db.kids_assesments_trials.aggregate({
    where: { kids_assessments_id: BigInt(assessmentId), ...notDeleted },
    _sum: { assessment_marks: true },
  });
  return Number(agg._sum.assessment_marks ?? 0);
}

export async function countTrialsByCode(
  kidId: number,
  assessmentId: number,
  code: string,
): Promise<number> {
  return db.kids_assesments_trials.count({
    where: {
      kid_id: BigInt(kidId),
      kids_assessments_id: BigInt(assessmentId),
      assessments: code,
      ...notDeleted,
    },
  });
}

export function latestTrialByCode(
  kidId: number,
  assessmentId: number,
  code: string,
) {
  return db.kids_assesments_trials.findFirst({
    where: {
      kid_id: BigInt(kidId),
      kids_assessments_id: BigInt(assessmentId),
      assessments: code,
      ...notDeleted,
    },
    orderBy: { id: "desc" },
  });
}

export async function createTrial(
  data: Prisma.kids_assesments_trialsUncheckedCreateInput,
) {
  const row = await db.kids_assesments_trials.create({
    data,
    select: { id: true },
  });
  return Number(row.id);
}

export function updateTrial(
  id: number,
  data: Prisma.kids_assesments_trialsUncheckedUpdateInput,
) {
  return db.kids_assesments_trials.update({ where: { id: BigInt(id) }, data });
}

/** Kid ids whose `assigned_teacher` matches (legacy assessments teacher filter). */
export async function kidIdsByAssignedTeacher(
  teacherId: number,
): Promise<number[]> {
  const kids = await db.kids.findMany({
    where: { assigned_teacher: teacherId, deleted_at: null },
    select: { id: true },
  });
  return kids.map((k) => Number(k.id));
}

export function updateKidSummary(kidId: number, summary: string) {
  return db.kids.update({
    where: { id: BigInt(kidId) },
    data: { summary },
  });
}

/* ------------------------------ kid header -------------------------------- */

export function findKidHeader(kidId: number) {
  return db.kids.findUnique({
    where: { id: BigInt(kidId) },
    select: {
      id: true,
      name: true,
      guardian_name: true,
      assigned_teacher: true,
      summary: true,
      image: true,
    },
  });
}

/** Teachers as `{ id, name }` for the assessments "Filter by Teacher" dropdown. */
export async function teacherOptions(): Promise<
  { id: number; name: string | null }[]
> {
  const rows = await db.teachers.findMany({
    where: { deleted_at: null },
    select: { id: true, name: true },
    orderBy: { id: "desc" },
  });
  return rows.map((r) => ({ id: Number(r.id), name: r.name }));
}

export async function teacherName(teacherId: number): Promise<string | null> {
  const t = await db.teachers.findUnique({
    where: { id: BigInt(teacherId) },
    select: { name: true },
  });
  return t?.name ?? null;
}

/** Kid date-of-birth (for the assessment PDF header). */
export async function kidDob(kidId: number): Promise<Date | null> {
  const k = await db.kids.findUnique({
    where: { id: BigInt(kidId) },
    select: { dob: true },
  });
  return k?.dob ?? null;
}
