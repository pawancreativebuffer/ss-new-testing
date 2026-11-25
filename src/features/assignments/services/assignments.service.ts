import "server-only";

/**
 * Staff assigned to students by name.
 *
 * A room says which class a child sits in; this says who else works with them
 * — a speech or occupational therapist, say. It is what a role's "Students
 * assigned to them" scope reads, so a change here changes what that person
 * reaches at once. Only the School Admin changes it.
 */
import { uploadUrl } from "@/lib/format";
import { logActivity } from "@/server/audit";
import { namedChange } from "@/server/audit/diff";
import * as repo from "@/server/repositories/assignments.repository";
import { findTeacher } from "@/server/repositories/teachers.repository";

import type { AssignedStaff, AssignedStudent } from "../types";

/** The staff assigned to a child, by name. */
export async function getKidStaff(kidId: number): Promise<AssignedStaff[]> {
  const rows = await repo.staffByUserIds(await repo.assignedUserIds(kidId));
  return rows.map((t) => ({
    user_id: Number(t.user_id),
    teacher_id: Number(t.id),
    name: t.name,
    designation: t.designation,
    image_url: uploadUrl(t.image),
  }));
}

/** The children assigned to a member of staff, by name. Null: no such record. */
export async function getStaffKids(
  teacherId: number,
): Promise<AssignedStudent[] | null> {
  const teacher = await findTeacher(teacherId);
  if (!teacher) return null;
  if (teacher.user_id == null) return [];
  const rows = await repo.kidsByIds(
    await repo.assignedKidIds(Number(teacher.user_id)),
  );
  return rows.map((k) => ({
    id: Number(k.id),
    name: k.name,
    image_url: uploadUrl(k.image),
    status: k.status ?? 1,
  }));
}

/**
 * Set the staff assigned to a child — the whole list of staff records, which
 * replaces the last. Records that are gone, or have no login, are dropped.
 */
export async function setKidStaff(
  kidId: number,
  teacherIds: number[],
  actorId: number,
): Promise<AssignedStaff[] | null> {
  if ((await repo.existingKidIds([kidId])).length === 0) return null;
  const wanted = await repo.userIdsOfTeachers(teacherIds);
  const { added, removed } = await repo.setKidStaff(kidId, wanted, actorId);
  if (added.length > 0 || removed.length > 0) {
    await logActivity({
      actorId,
      model: "Kid",
      modelId: kidId,
      action: "updated",
      changes: { fields: [namedChange("assigned_staff", "Assigned staff")] },
    });
  }
  return getKidStaff(kidId);
}

/**
 * Set the children assigned to a member of staff — the whole list, as above.
 * Null: no such record. A record without a login cannot hold any.
 */
export async function setStaffKids(
  teacherId: number,
  kidIds: number[],
  actorId: number,
): Promise<AssignedStudent[] | null | "no-login"> {
  const teacher = await findTeacher(teacherId);
  if (!teacher) return null;
  if (teacher.user_id == null) return "no-login";
  const userId = Number(teacher.user_id);
  const wanted = await repo.existingKidIds(kidIds);
  const { added, removed } = await repo.setStaffKids(userId, wanted, actorId);
  if (added.length > 0 || removed.length > 0) {
    await logActivity({
      actorId,
      model: "Teacher",
      modelId: teacherId,
      action: "updated",
      changes: {
        fields: [namedChange("assigned_students", "Assigned students")],
      },
    });
  }
  return getStaffKids(teacherId);
}

/** Every member of staff who can be assigned, by their record's id. */
export function staffChoices() {
  return repo.staffOptions();
}

/** Every child who can be assigned. */
export function kidChoices() {
  return repo.kidOptions();
}
