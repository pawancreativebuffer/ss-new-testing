import "server-only";

/**
 * Data access for Skills/Types (`skills`) — backs the legacy SkillController
 * (CLAUDE.md §4). Soft-deleted rows are excluded. `associated_task` is a denormalized
 * counter kept in sync by the service; the live count is derived from `tasks` here.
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

export interface SkillListFilters {
  search?: string;
  /** Restrict to these skill ids (e.g. the types assigned to one student). */
  ids?: number[];
}

export async function listSkills(
  filters: SkillListFilters,
  page: PageParams,
  sort?: SortParams,
) {
  const where: Prisma.skillsWhereInput = {
    ...notDeleted,
    ...(filters.search ? { skill_name: { contains: filters.search } } : {}),
    ...(filters.ids ? { id: { in: filters.ids.map((i) => BigInt(i)) } } : {}),
  };
  const orderBy = resolveOrderBy<Prisma.skillsOrderByWithRelationInput>(
    sort,
    { skill_name: (dir) => ({ skill_name: dir }) },
    { id: "desc" },
  );
  const [rows, total] = await Promise.all([
    db.skills.findMany({ where, orderBy, ...skipTake(page) }),
    db.skills.count({ where }),
  ]);
  return { rows, total };
}

export function findSkill(id: number) {
  return db.skills.findFirst({ where: { id: BigInt(id), ...notDeleted } });
}

/** Map of skillId → count of non-deleted tasks (legacy `associated_task`). */
export async function taskCounts(
  skillIds: number[],
): Promise<Map<number, number>> {
  const counts = new Map<number, number>();
  if (skillIds.length === 0) return counts;
  const grouped = await db.tasks.groupBy({
    by: ["skill_id"],
    where: {
      skill_id: { in: skillIds.map((s) => BigInt(s)) },
      deleted_at: null,
    },
    _count: { _all: true },
  });
  for (const g of grouped) {
    if (g.skill_id == null) continue;
    counts.set(Number(g.skill_id), g._count._all);
  }
  return counts;
}

export async function countSkillTasks(skillId: number): Promise<number> {
  return db.tasks.count({
    where: { skill_id: BigInt(skillId), deleted_at: null },
  });
}

export async function createSkill(data: Prisma.skillsUncheckedCreateInput) {
  const row = await db.skills.create({ data, select: { id: true } });
  return Number(row.id);
}

export function updateSkill(
  id: number,
  data: Prisma.skillsUncheckedUpdateInput,
) {
  return db.skills.update({ where: { id: BigInt(id) }, data });
}

/** Soft-delete (legacy web hard-deletes; we keep the row — table supports `deleted_at`). */
export function softDeleteSkill(id: number) {
  return db.skills.update({
    where: { id: BigInt(id) },
    data: { deleted_at: new Date() },
  });
}

/** Recompute + persist the denormalized `associated_task` string counter. */
export async function syncAssociatedTask(skillId: number) {
  const count = await countSkillTasks(skillId);
  await db.skills.update({
    where: { id: BigInt(skillId) },
    data: { associated_task: String(count) },
  });
}

/** Skills as `{ value, label }` options (for the Goal form's Type select). */
export async function skillOptions() {
  const rows = await db.skills.findMany({
    where: notDeleted,
    select: { id: true, skill_name: true },
    orderBy: { skill_name: "asc" },
  });
  return rows.map((r) => ({ value: Number(r.id), label: r.skill_name ?? "—" }));
}

/**
 * Distinct skill ids that have at least one (non-deleted) task assigned to a given
 * student (legacy `getTypeAsPerStudent` → `whereHas('tasksWithKids.kids', id)`).
 */
export async function skillIdsForStudent(studentId: number): Promise<number[]> {
  const links = await db.kid_task.findMany({
    where: { kid_id: studentId, deleted_at: null },
    select: { task_id: true },
  });
  const taskIds = links.map((l) => l.task_id);
  if (taskIds.length === 0) return [];
  const tasks = await db.tasks.findMany({
    where: {
      id: { in: taskIds.map((t) => BigInt(t)) },
      deleted_at: null,
      skill_id: { not: null },
    },
    select: { skill_id: true },
  });
  return [...new Set(tasks.map((t) => Number(t.skill_id)))];
}

export interface SkillTaskItem {
  id: number;
  skill_id: number | null;
  task_name: string | null;
  teacher_name: string | null;
}

/**
 * All non-deleted tasks for the given skills, each with the creating teacher's name
 * (legacy `with('tasks.user')` → `teacher_name`), grouped by skill id.
 */
export async function tasksForSkills(
  skillIds: number[],
): Promise<Map<number, SkillTaskItem[]>> {
  const map = new Map<number, SkillTaskItem[]>();
  if (skillIds.length === 0) return map;
  const tasks = await db.tasks.findMany({
    where: {
      skill_id: { in: skillIds.map((s) => BigInt(s)) },
      deleted_at: null,
    },
    select: { id: true, skill_id: true, task_name: true, user_id: true },
    orderBy: { id: "desc" },
  });
  const userIds = [
    ...new Set(
      tasks.map((t) => t.user_id).filter((v): v is number => v != null),
    ),
  ];
  const users = userIds.length
    ? await db.users.findMany({
        where: { id: { in: userIds.map((u) => BigInt(u)) } },
        select: { id: true, name: true },
      })
    : [];
  const nameById = new Map(users.map((u) => [Number(u.id), u.name]));
  for (const t of tasks) {
    const skillId = Number(t.skill_id);
    const item: SkillTaskItem = {
      id: Number(t.id),
      skill_id: t.skill_id == null ? null : Number(t.skill_id),
      task_name: t.task_name,
      teacher_name:
        t.user_id == null ? null : (nameById.get(t.user_id) ?? null),
    };
    const list = map.get(skillId);
    if (list) list.push(item);
    else map.set(skillId, [item]);
  }
  return map;
}
