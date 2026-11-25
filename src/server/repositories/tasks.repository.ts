import "server-only";

/**
 * Data access for Tasks/Goals (`tasks`) + the `kid_task` pivot — backs the legacy
 * TaskController (CLAUDE.md §4). Soft-deleted tasks are excluded. Kid counts are derived
 * from `kid_task`; teacher scoping resolves the teacher's room kids.
 */
import { ROLE } from "@/config/constants";
import { db } from "@/server/db";
import type { Prisma } from "@/generated/prisma/client";

import {
  notDeleted,
  resolveOrderBy,
  skipTake,
  type PageParams,
  type SortParams,
} from "./_shared";

export interface TaskListFilters {
  search?: string;
  skillId?: number;
  /** Restrict to these creator user ids (teacher scope = self + admins). */
  userIds?: number[];
  /** "pending" = tasks with no assigned kids. */
  pendingOnly?: boolean;
}

/** Task ids that currently have at least one kid in `kid_task`. */
async function taskIdsWithKids(): Promise<bigint[]> {
  const grouped = await db.kid_task.groupBy({
    by: ["task_id"],
    where: { deleted_at: null },
  });
  return grouped.map((g) => BigInt(g.task_id));
}

export async function listTasks(
  filters: TaskListFilters,
  page: PageParams,
  sort?: SortParams,
) {
  const where: Prisma.tasksWhereInput = {
    ...notDeleted,
    ...(filters.search ? { task_name: { contains: filters.search } } : {}),
    ...(filters.skillId ? { skill_id: BigInt(filters.skillId) } : {}),
    ...(filters.userIds ? { user_id: { in: filters.userIds } } : {}),
  };
  if (filters.pendingOnly) {
    const withKids = await taskIdsWithKids();
    where.id = withKids.length ? { notIn: withKids } : undefined;
  }
  const orderBy = resolveOrderBy<Prisma.tasksOrderByWithRelationInput>(
    sort,
    { task_name: (dir) => ({ task_name: dir }) },
    { id: "desc" },
  );
  const [rows, total] = await Promise.all([
    db.tasks.findMany({ where, orderBy, ...skipTake(page) }),
    db.tasks.count({ where }),
  ]);
  return { rows, total };
}

export function findTask(id: number) {
  return db.tasks.findFirst({ where: { id: BigInt(id), ...notDeleted } });
}

/** Map of taskId → kid count (optionally restricted to a kid-id allow-set). */
export async function taskKidCounts(
  taskIds: number[],
  scopeKidIds?: Set<number>,
): Promise<Map<number, number>> {
  const counts = new Map<number, number>();
  if (taskIds.length === 0) return counts;
  const links = await db.kid_task.findMany({
    where: { task_id: { in: taskIds }, deleted_at: null },
    select: { task_id: true, kid_id: true },
  });
  for (const link of links) {
    if (scopeKidIds && !scopeKidIds.has(link.kid_id)) continue;
    counts.set(link.task_id, (counts.get(link.task_id) ?? 0) + 1);
  }
  return counts;
}

export async function taskKidIds(taskId: number): Promise<number[]> {
  const links = await db.kid_task.findMany({
    where: { task_id: taskId, deleted_at: null },
    select: { kid_id: true },
  });
  return links.map((l) => l.kid_id);
}

export async function createTask(data: Prisma.tasksUncheckedCreateInput) {
  const row = await db.tasks.create({ data, select: { id: true } });
  return Number(row.id);
}

export function updateTask(id: number, data: Prisma.tasksUncheckedUpdateInput) {
  return db.tasks.update({ where: { id: BigInt(id) }, data });
}

export async function softDeleteTask(id: number, actorId: number | null) {
  await db.tasks.update({
    where: { id: BigInt(id) },
    data: {
      deleted_at: new Date(),
      deleted_by: actorId == null ? null : BigInt(actorId),
    },
  });
}

/* ------------------------------- kid_task pivot ------------------------------- */

export async function attachKids(taskId: number, kidIds: number[]) {
  if (kidIds.length === 0) return;
  const now = new Date();
  await db.kid_task.createMany({
    data: kidIds.map((kid_id) => ({
      task_id: taskId,
      kid_id,
      created_at: now,
      updated_at: now,
    })),
  });
}

/** Marks a task's kid links deleted; every read of the pivot skips marked rows. */
export async function detachKids(taskId: number) {
  await db.kid_task.updateMany({
    where: { task_id: taskId, deleted_at: null },
    data: { deleted_at: new Date() },
  });
}

/** Replace a task's kid set (legacy `sync`). */
export async function syncKids(taskId: number, kidIds: number[]) {
  await detachKids(taskId);
  await attachKids(taskId, kidIds);
}

/* ------------------------------- scoping helpers ----------------------------- */

/** All non-deleted kid ids. */
export async function allKidIds(): Promise<number[]> {
  const kids = await db.kids.findMany({
    where: { deleted_at: null },
    select: { id: true },
  });
  return kids.map((k) => Number(k.id));
}

/** User ids of admins + school admins (for teacher list scope = self + admins). */
export async function adminUserIds(): Promise<number[]> {
  const users = await db.users.findMany({
    where: { role: { in: [ROLE.SCHOOL_ADMIN] }, deleted_at: null },
    select: { id: true },
  });
  return users.map((u) => Number(u.id));
}

/**
 * Kid ids in the rooms a teacher (by their `users.id`) is assigned to.
 * Chain: users.id → teachers.user_id → room_teachers.user_id → room_kids → kids.
 */
export async function teacherRoomKidIds(
  teacherUserId: number,
): Promise<number[]> {
  const teacher = await db.teachers.findFirst({
    where: { user_id: teacherUserId, deleted_at: null },
    select: { id: true },
  });
  if (!teacher) return [];
  const roomLinks = await db.room_teachers.findMany({
    where: { user_id: teacher.id, deleted_at: null },
    select: { room_id: true },
  });
  const roomIds = roomLinks
    .map((r) => r.room_id)
    .filter((v): v is bigint => v !== null);
  if (roomIds.length === 0) return [];
  const kidLinks = await db.room_kids.findMany({
    where: { room_id: { in: roomIds }, deleted_at: null },
    select: { user_id: true },
  });
  return [...new Set(kidLinks.map((k) => Number(k.user_id)).filter(Boolean))];
}

/** Kid `{ value, label }` options, optionally restricted to an id allow-list. */
export async function kidOptions(scopeKidIds?: number[]) {
  const where: Prisma.kidsWhereInput = { deleted_at: null };
  if (scopeKidIds) where.id = { in: scopeKidIds.map((k) => BigInt(k)) };
  const kids = await db.kids.findMany({
    where,
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return kids.map((k) => ({ value: Number(k.id), label: k.name ?? "—" }));
}

/** Names for a set of kid ids. */
export async function kidNames(
  ids: number[],
): Promise<Map<number, string | null>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const rows = await db.kids.findMany({
    where: { id: { in: unique.map((i) => BigInt(i)) } },
    select: { id: true, name: true },
  });
  return new Map(rows.map((r) => [Number(r.id), r.name]));
}

/** Skill names for a set of skill ids. */
export async function skillNames(
  ids: number[],
): Promise<Map<number, string | null>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const rows = await db.skills.findMany({
    where: { id: { in: unique.map((i) => BigInt(i)) } },
    select: { id: true, skill_name: true },
  });
  return new Map(rows.map((r) => [Number(r.id), r.skill_name]));
}
