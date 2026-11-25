"use server";

/**
 * Staff assigned to students by name, from the portal's own pages.
 *
 * The School Admin's alone, as on the app: an assignment decides what a role
 * with "Students assigned to them" reaches, and giving roles is theirs.
 */
import { revalidatePath } from "next/cache";

import { ROLE } from "@/config/constants";
import { getCurrentUser } from "@/server/auth/session";

import { kidStaffSchema, staffKidsSchema } from "./schemas";
import {
  getKidStaff,
  getStaffKids,
  kidChoices,
  setKidStaff,
  setStaffKids,
  staffChoices,
} from "./services/assignments.service";
import type { AssignedStaff, AssignedStudent } from "./types";

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

const ADMIN_ONLY = "Only the School Admin can assign staff to students.";

async function requireSchoolAdmin() {
  const user = await getCurrentUser();
  return user?.role === ROLE.SCHOOL_ADMIN ? user : null;
}

/** A student's assigned staff, and everybody who could be. */
export async function kidStaffAction(kidId: number): Promise<
  Result<{
    assigned: AssignedStaff[];
    choices: { id: number; name: string | null }[];
  }>
> {
  if (!(await requireSchoolAdmin())) return { ok: false, error: ADMIN_ONLY };
  const [assigned, choices] = await Promise.all([
    getKidStaff(kidId),
    staffChoices(),
  ]);
  return { ok: true, data: { assigned, choices } };
}

/** Set a student's assigned staff — the whole list. */
export async function setKidStaffAction(
  kidId: number,
  input: unknown,
): Promise<Result<AssignedStaff[]>> {
  const user = await requireSchoolAdmin();
  if (!user) return { ok: false, error: ADMIN_ONLY };
  const parsed = kidStaffSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: "Please check the details and try again." };
  const staff = await setKidStaff(kidId, parsed.data.teacher_ids, user.id);
  if (!staff)
    return {
      ok: false,
      error: "We could not find that student. It may have been removed.",
    };
  revalidatePath(`/students/${kidId}`);
  return { ok: true, data: staff };
}

/** A member of staff's assigned students, and every child who could be. */
export async function staffKidsAction(teacherId: number): Promise<
  Result<{
    assigned: AssignedStudent[];
    choices: { id: number; name: string | null }[];
  }>
> {
  if (!(await requireSchoolAdmin())) return { ok: false, error: ADMIN_ONLY };
  const [assigned, choices] = await Promise.all([
    getStaffKids(teacherId),
    kidChoices(),
  ]);
  if (!assigned)
    return {
      ok: false,
      error: "We could not find that staff member. It may have been removed.",
    };
  return { ok: true, data: { assigned, choices } };
}

/** Set a member of staff's assigned students — the whole list. */
export async function setStaffKidsAction(
  teacherId: number,
  input: unknown,
): Promise<Result<AssignedStudent[]>> {
  const user = await requireSchoolAdmin();
  if (!user) return { ok: false, error: ADMIN_ONLY };
  const parsed = staffKidsSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: "Please check the details and try again." };
  const kids = await setStaffKids(teacherId, parsed.data.kid_ids, user.id);
  if (!kids)
    return {
      ok: false,
      error: "We could not find that staff member. It may have been removed.",
    };
  if (kids === "no-login")
    return {
      ok: false,
      error:
        "This staff member has no login yet, so nobody can be assigned to them.",
    };
  revalidatePath(`/staff/${teacherId}`);
  return { ok: true, data: kids };
}
