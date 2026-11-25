import "server-only";

import { db } from "@/server/db";
/**
 * Data access for Settings / Profile (legacy `schoolManagement\SettingsController` +
 * `ProfileUpdateRequestController`). Covers the logged-in user's own row, their linked
 * `teachers` row (teachers edit extra fields), and the `profile_update_requests` approval
 * queue (email/phone changes by teachers/parents need admin approval — CLAUDE.md §6).
 */
import type { Prisma } from "@/generated/prisma/client";

import {
  resolveOrderBy,
  skipTake,
  type PageParams,
  type SortParams,
} from "./_shared";

/** The full `users` row (incl. password hash) — needed to verify the current password. */
export function findUserById(id: number) {
  return db.users.findFirst({ where: { id: BigInt(id), deleted_at: null } });
}

/** The teacher's linked profile row (teachers carry the extended profile fields). */
export function findTeacherByUser(userId: number) {
  return db.teachers.findFirst({
    where: { user_id: userId, deleted_at: null },
  });
}

/**
 * The rooms a member of staff is assigned to, newest link first.
 *
 * Reads the same `room_teachers` links the office writes from the staff form
 * (`role = 2`), and skips rooms that have since been retired.
 */
export async function roomsForTeacher(
  teacherId: number,
): Promise<{ id: number; name: string | null }[]> {
  const links = await db.room_teachers.findMany({
    where: { user_id: BigInt(teacherId), role: 2, deleted_at: null },
    select: { room_id: true },
    orderBy: { id: "desc" },
  });
  const roomIds = [
    ...new Set(links.map((l) => Number(l.room_id)).filter(Boolean)),
  ];
  if (roomIds.length === 0) return [];

  const rooms = await db.rooms.findMany({
    where: { id: { in: roomIds }, deleted_at: null },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return rooms.map((r) => ({ id: Number(r.id), name: r.name }));
}

export function updateTeacher(
  id: number,
  data: Prisma.teachersUncheckedUpdateInput,
) {
  return db.teachers.update({ where: { id: BigInt(id) }, data });
}

/* ----------------------------- update requests ---------------------------- */

export type ProfileRequestField = "email" | "phone" | "name";

export async function createProfileRequest(input: {
  userId: number;
  field: ProfileRequestField;
  oldValue: string | null;
  newValue: string | null;
}) {
  const now = new Date();
  const row = await db.profile_update_requests.create({
    data: {
      user_id: BigInt(input.userId),
      field: input.field,
      old_value: input.oldValue,
      new_value: input.newValue,
      status: 0,
      created_at: now,
      updated_at: now,
    },
    select: { id: true },
  });
  return Number(row.id);
}

export interface ProfileRequestFilters {
  status?: number;
}

export async function listProfileRequests(
  filters: ProfileRequestFilters,
  page: PageParams,
  sort?: SortParams,
) {
  const where: Prisma.profile_update_requestsWhereInput = {
    ...(filters.status !== undefined ? { status: filters.status } : {}),
  };
  const orderBy =
    resolveOrderBy<Prisma.profile_update_requestsOrderByWithRelationInput>(
      sort,
      {
        field: (dir) => ({ field: dir }),
        old_value: (dir) => ({ old_value: dir }),
        new_value: (dir) => ({ new_value: dir }),
        status: (dir) => ({ status: dir }),
        requested: (dir) => ({ created_at: dir }),
      },
      { created_at: "desc" },
    );
  const [rows, total] = await Promise.all([
    db.profile_update_requests.findMany({
      where,
      orderBy,
      include: { users: { select: { id: true, name: true, role: true } } },
      ...skipTake(page),
    }),
    db.profile_update_requests.count({ where }),
  ]);
  return { rows, total };
}

export function findProfileRequest(id: number) {
  return db.profile_update_requests.findFirst({
    where: { id: BigInt(id) },
  });
}

export function setProfileRequestStatus(id: number, status: number) {
  return db.profile_update_requests.update({
    where: { id: BigInt(id) },
    data: { status, updated_at: new Date() },
  });
}
