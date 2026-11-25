"use server";

/**
 * Server actions for Staff Groups (web UI). Session-authenticated, then delegate to the
 * service. Mirrors the legacy `StaffMessageController` (CLAUDE.md §6, Phase 7c).
 *
 * Two levels: a member of staff lists the groups they are in and may start one;
 * renaming, deleting and taking members out are the office's.
 */
import { redirect } from "next/navigation";

import {
  OFFICE_ROLES,
  ROLE,
  SCHOOL_PORTAL_ROLES,
  type Role,
} from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { getCurrentUser } from "@/server/auth/session";
/* The `teachers.id` behind a login: a role-2 member row holds a staff-row id,
   not a user id, so that is the number a teacher is recognised by. */
import { teacherIdForUser } from "@/server/repositories/incidents.repository";
import type { AuthUser, SelectOption } from "@/types";

import { isGroupMember } from "./lib/group-membership";
import {
  removeMembersSchema,
  staffGroupStoreSchema,
  staffGroupUpdateSchema,
} from "./schemas";
import {
  createGroup,
  deleteGroup,
  listGroups,
  memberOptions,
  removeMembers,
  updateGroup,
} from "./services/staff-groups.service";
import type { StaffGroupItem } from "./types";

type ActionResult = { ok: true; id?: number } | { ok: false; error: string };

async function requireSchoolUser(): Promise<AuthUser | null> {
  const user = await getCurrentUser();
  /*
   * No session is not an empty school.
   *
   * The session lasts 540 minutes, so it runs out in the middle of an ordinary
   * afternoon — and every read in this file used to answer the expired one with
   * a tidy nothing: an empty page, an empty list, a count of zero. The roster
   * emptied with the user's own name still in the header, and the office read
   * it as the data being gone. A redirect on the page would not have caught
   * this, because the action runs whether or not a cookie came with it; so the
   * action says where to go. A role that simply has no business here still
   * answers as it did — that is a refusal, not a lost session.
   */
  if (!user) redirect(ROUTES.auth.login);
  /* Staff under a written role are staff: they read the groups they are in. */
  if (
    !SCHOOL_PORTAL_ROLES.includes(user.role as Role) &&
    user.role !== ROLE.CUSTOM
  )
    return null;
  return user;
}

/**
 * A group is renamed, emptied or deleted by the office.
 *
 * Every member of staff writes in the groups they are in — that is what the
 * Group Messages tab is for — but the group itself is a record the office
 * keeps. All three of these were behind the school-portal role, so any teacher
 * could rename any group in the school, delete one along with its whole
 * thread, or strip out the School Admins that `createGroup` adds to every
 * group precisely so somebody from the office is always in it.
 */
async function requireOfficeUser(): Promise<AuthUser | null> {
  const user = await getCurrentUser();
  /* No session goes to the login page: an expired afternoon used to read as an
     empty school. Being the wrong role still answers the way it did — that is
     a refusal, not a lost session. */
  if (!user) redirect(ROUTES.auth.login);
  if (!OFFICE_ROLES.includes(user.role as Role)) return null;
  return user;
}

/** What a teacher is told when they reach for the group itself. */
const OFFICE_ONLY = "Only the office can change a staff group.";

/**
 * The groups this person is in — all of them, for the office.
 *
 * `listGroups` answers with every group in the school and its full membership,
 * which is right for the office's own screen and is how the chat list and the
 * contact picker use it (each filters afterwards). Handed straight to a
 * teacher it was the staffroom's address book: who is grouped with whom, and
 * the last thing said in each thread, for groups they were never put in.
 */
export async function listStaffGroupsAction(): Promise<StaffGroupItem[]> {
  const user = await requireSchoolUser();
  if (!user) return [];
  const groups = await listGroups(user.id);
  const viewer = {
    role: user.role,
    teacherId:
      user.role === ROLE.TEACHER || user.role === ROLE.CUSTOM
        ? await teacherIdForUser(user.id)
        : null,
  };
  return groups.filter((g) => isGroupMember(viewer, g.members));
}

export async function staffMemberOptionsAction(): Promise<SelectOption[]> {
  const user = await requireSchoolUser();
  if (!user) return [];
  return memberOptions();
}

export async function createStaffGroupAction(
  input: unknown,
): Promise<ActionResult> {
  /* A group is started by the office, as on the app. */
  const user = await requireOfficeUser();
  if (!user)
    return { ok: false, error: "Only the office can start a staff group." };
  const parsed = staffGroupStoreSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: "Please enter a group name." };
  const id = await createGroup(parsed.data, user.id);
  return { ok: true, id };
}

export async function updateStaffGroupAction(
  input: unknown,
): Promise<ActionResult> {
  const user = await requireOfficeUser();
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const parsed = staffGroupUpdateSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: "Please enter a group name." };
  const ok = await updateGroup(parsed.data, user.id);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that group. It may have been removed.",
    };
  return { ok: true, id: parsed.data.id };
}

export async function deleteStaffGroupAction(
  id: number,
): Promise<ActionResult> {
  const user = await requireOfficeUser();
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const ok = await deleteGroup(id, user.id);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that group. It may have been removed.",
    };
  return { ok: true };
}

export async function removeStaffMembersAction(
  groupId: number,
  input: unknown,
): Promise<ActionResult> {
  /* `removeMembers` was never even passed the caller — it took a group id and
     a list of ids and marked them gone, admins included. */
  const user = await requireOfficeUser();
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const parsed = removeMembersSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: "Choose the members to remove." };
  await removeMembers(groupId, parsed.data.member_ids);
  return { ok: true };
}
