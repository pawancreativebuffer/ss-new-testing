import "server-only";

/**
 * Teachers / Staff business logic — keeps the linked `users` login account in sync with
 * the `teachers` profile, enforces email/phone uniqueness, maps rows to DTOs, and writes
 * the audit log. Reproduces the legacy `TeacherController` / `StaffController`
 * (CLAUDE.md §4). Room and shift *assignment* are handled by the Rooms and Shifts modules
 * (this module only displays them read-only).
 */
import { ROLE } from "@/config/constants";
import { normalizePhone, uploadUrl } from "@/lib/format";
import { dateOnly, iso } from "@/lib/serialize";
import { formatTimeOfDay } from "@/lib/time";
import { logActivity } from "@/server/audit";
import { auditDiff, namedChange, type FieldChange } from "@/server/audit/diff";
import { hashPassword } from "@/server/auth/password";
import { ApiError } from "@/server/http";
import { pageResult, type PageResult } from "@/server/repositories/_shared";
import * as repo from "@/server/repositories/teachers.repository";
import * as usersRepo from "@/server/repositories/users.repository";
import { deleteUpload, saveUpload, type Uploadable } from "@/server/storage";
import { cleanField, dateField, onlyGiven } from "@/server/write-data";
import { accountsOnSideFor } from "@/features/auth/services/linked-accounts.service";
import {
  assignableRoles,
  checkStaffRole,
  setStaffRole,
  staffRoleOf,
} from "@/features/roles/services/roles.service";
import type { SelectOption } from "@/types";

import type { TeacherFormInput, TeacherListQuery } from "../schemas";
import type {
  StaffFormOptions,
  TeacherDetail,
  TeacherListItem,
} from "../types";

export type SaveResult =
  | { ok: true; id: number }
  | { ok: false; error: string; field?: string };

/** Room + shift options for the staff form's Assign-Room / Choose-Shift pickers. */
export async function staffFormOptions(): Promise<StaffFormOptions> {
  const [rooms, shifts, roles] = await Promise.all([
    repo.activeRoomsForSelect(),
    repo.activeShiftsForSelect(),
    assignableRoles(),
  ]);
  const roomOptions: SelectOption[] = rooms.map((r) => ({
    value: String(r.id),
    label: `${r.name} (${r.room_type === 1 ? "Full Time" : "Part Time"})`,
  }));
  const shiftOptions: SelectOption[] = shifts.map((s) => ({
    value: String(s.id),
    label: s.name ?? `Shift ${s.id}`,
  }));
  return {
    rooms: roomOptions,
    shifts: shiftOptions,
    roles: roles.map((r) => ({ value: String(r.id), label: r.name })),
  };
}

/** `effective_from` from the form (`yyyy-MM-dd`) or today (legacy `date('d-m-Y')` default). */
function effectiveFromDate(value: string | null | undefined): Date {
  const t = (value ?? "").trim();
  const d = t ? new Date(t) : new Date();
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

/** Whether two id sets differ (order-insensitive) — legacy room-sync guard. */
function idSetsDiffer(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return true;
  const set = new Set(a);
  return b.some((id) => !set.has(id));
}

const clean = cleanField;
const toDate = dateField;

type TeacherRow = NonNullable<Awaited<ReturnType<typeof repo.findTeacher>>>;

/**
 * Scalar `teachers` columns from the form (shared by create + update).
 *
 * A field the form left out stays `undefined` all the way through, rather than
 * being flattened to `null`. The phone app sends only the fields it has — it has
 * no "assign class" at all — and this wrote every column on every save, so one
 * edit from a phone quietly emptied that column for that member of staff.
 * `clean` still turns a field that was sent but left blank into `null`, because
 * clearing a box is a real instruction.
 */
function teacherWriteData(input: TeacherFormInput) {
  return {
    name: input.name.trim(),
    teacher_id: clean(input.teacher_id),
    gender: clean(input.gender),
    dob: toDate(input.dob),
    phone: normalizePhone(input.phone),
    disease: input.disease,
    qualification: clean(input.qualification),
    department: clean(input.department),
    designation: clean(input.designation),
    experience: clean(input.experience),
    assign_class: clean(input.assign_class),
    joining_date: toDate(input.joining_date),
    work_days: input.work_days,
    salary: input.salary,
    salary_type: clean(input.salary_type),
    status: input.status,
    address: clean(input.address),
    city: clean(input.city),
    state: clean(input.state),
    country: clean(input.country),
    zipcode: clean(input.zipcode),
  };
}

function mapListItem(
  row: TeacherRow,
  contact: { email: string | null; phone: string | null } | undefined,
  shiftName: string | null,
): TeacherListItem {
  return {
    id: Number(row.id),
    name: row.name,
    teacher_id: row.teacher_id,
    department: row.department,
    designation: row.designation,
    gender: row.gender,
    disease: row.disease,
    phone: row.phone,
    email: contact?.email ?? null,
    status: row.status ?? 0,
    joining_date: dateOnly(row.joining_date),
    image: row.image,
    shift_name: shiftName,
  };
}

/* ----------------------------------- reads ----------------------------------- */

export async function listTeachers(
  query: TeacherListQuery,
): Promise<PageResult<TeacherListItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const { rows, total } = await repo.listTeachers(
    {
      search: query.search,
      disease: query.disease,
      gender: query.gender,
      status: query.status,
    },
    page,
    { sortBy: query.sortBy, sortDir: query.sortDir },
  );

  /* Two lookups for the whole page, not two per row: who each person is, and
     which shift they are on. */
  const [contacts, shiftIds] = await Promise.all([
    usersRepo.userContactMap(rows.map((r) => r.user_id ?? 0).filter(Boolean)),
    repo.latestShiftIdsByTeacher(rows.map((r) => Number(r.id))),
  ]);
  const names = await repo.shiftNames([...shiftIds.values()]);

  const items = rows.map((r) => {
    const shiftId = shiftIds.get(Number(r.id));
    return mapListItem(
      r,
      r.user_id ? contacts.get(r.user_id) : undefined,
      shiftId ? (names.get(shiftId) ?? null) : null,
    );
  });
  return pageResult(items, total, page);
}

export async function getTeacher(id: number): Promise<TeacherDetail | null> {
  const t = await repo.findTeacher(id);
  if (!t) return null;

  const [contacts, roomMap, assignedRoomIds, shift, account] =
    await Promise.all([
      t.user_id ? usersRepo.userContactMap([t.user_id]) : Promise.resolve(null),
      repo.roomNamesForTeachers([id]),
      repo.assignedRoomIds(id),
      repo.latestShiftAssignment(id),
      t.user_id ? usersRepo.activeUserRole(t.user_id) : Promise.resolve(null),
    ]);
  /* A written role counts only while the account is under Custom. */
  const accessRole =
    t.user_id && account?.role === ROLE.CUSTOM
      ? await staffRoleOf(t.user_id)
      : null;
  const contact = t.user_id ? contacts?.get(t.user_id) : undefined;
  // The assignment holds an id; the shift itself holds the name and the hours.
  const shiftDetail = shift?.shift_id
    ? await repo.findShift(Number(shift.shift_id))
    : null;

  return {
    id: Number(t.id),
    user_id: t.user_id,
    name: t.name,
    teacher_id: t.teacher_id,
    email: contact?.email ?? null,
    phone: t.phone,
    gender: t.gender,
    dob: dateOnly(t.dob),
    disease: t.disease,
    qualification: t.qualification,
    department: t.department,
    designation: t.designation,
    experience: t.experience,
    assign_class: t.assign_class,
    joining_date: dateOnly(t.joining_date),
    work_days: t.work_days ?? null,
    salary: t.salary,
    salary_type: t.salary_type,
    status: t.status ?? 0,
    address: t.address,
    city: t.city,
    state: t.state,
    country: t.country,
    zipcode: t.zipcode,
    image: t.image,
    image_url: uploadUrl(t.image),
    rooms: roomMap.get(id) ?? [],
    assigned_room_ids: assignedRoomIds,
    assigned_shift_id: shift ? Number(shift.shift_id) : null,
    access_role_id: accessRole?.id ?? null,
    access_role_name: accessRole?.name ?? null,
    shift_name: shiftDetail?.name ?? null,
    shift_start_time: formatTimeOfDay(shiftDetail?.start_time ?? null),
    shift_end_time: formatTimeOfDay(shiftDetail?.end_time ?? null),
    shift_effective_from: dateOnly(shift?.effective_from ?? null),
    total_hours: t.total_hours ?? null,
    created_at: iso(t.created_at),
    updated_at: iso(t.updated_at),
  };
}

/**
 * What is a real clash, and what is simply the same person twice.
 *
 * A member of staff whose own child attends the school holds a parent account
 * under the same number — and usually the same address — because `users.role` is
 * a single integer and there is no role that means both. Two rows is the design;
 * the account switch is built on exactly that pair (`features/auth/lib/account-match.ts`).
 *
 * This used to refuse the save outright, with "Phone number already in use"
 * about a number belonging to the person standing at the desk, so the office
 * could not add them at all. Only the **staff** side is checked for a duplicate
 * now. A physician is still somebody else, so their contact is still protected,
 * and a second staff account on one number is still refused.
 *
 * The two keys are asked about separately so the complaint lands on the field
 * that actually clashes.
 */
async function contactClash(
  contact: { phone: string; email: string },
  /** The account this record already hangs off, on an edit. */
  ownUserId: number | null,
): Promise<SaveResult | null> {
  const [byEmail, byPhone] = await Promise.all([
    accountsOnSideFor("staff", { email: contact.email }),
    accountsOnSideFor("staff", { phone: contact.phone }),
  ]);
  const someoneElse = (accounts: { id: number }[]) =>
    accounts.some((account) => account.id !== ownUserId);

  if (someoneElse(byEmail)) {
    return { ok: false, error: "Email already in use.", field: "email" };
  }
  if (await usersRepo.emailUsedByPhysician(contact.email)) {
    return {
      ok: false,
      error: "Email already used by a physician.",
      field: "email",
    };
  }
  if (someoneElse(byPhone)) {
    return { ok: false, error: "Phone number already in use.", field: "phone" };
  }
  if (await usersRepo.phoneUsedByPhysician(contact.phone)) {
    return {
      ok: false,
      error: "Phone number already used by a physician.",
      field: "phone",
    };
  }
  return null;
}

/* ----------------------------------- writes ---------------------------------- */

export async function createTeacher(
  input: TeacherFormInput,
  actorId: number | null,
  image?: Uploadable | null,
): Promise<SaveResult> {
  const phone = normalizePhone(input.phone);

  const clash = await contactClash({ phone, email: input.email }, null);
  if (clash) return clash;

  const teacherIdVal = clean(input.teacher_id);
  if (teacherIdVal && (await repo.teacherIdExists(teacherIdVal))) {
    return {
      ok: false,
      error: "Staff ID already in use.",
      field: "teacher_id",
    };
  }
  if (!input.password) {
    return { ok: false, error: "Password is required.", field: "password" };
  }
  const roleProblem = input.access_role_id
    ? await checkStaffRole(input.access_role_id)
    : null;
  if (roleProblem) {
    return { ok: false, error: roleProblem, field: "access_role_id" };
  }

  const now = new Date();
  let imagePath: string | null = null;
  if (image) imagePath = (await saveUpload(image, "teachers")).path;

  /**
   * A `users` row of their own, even when they are already a parent here.
   *
   * The `teachers` record is its own row either way; the only question is which
   * login it hangs off, and it has to be a staff one. Hanging it off their
   * parent account would leave `users.role` saying PARENT, which is what the
   * whole portal reads: login would open the parent side (`LOGIN_ROLE_PRIORITY`
   * has nothing else to choose), and every staff screen would turn them away.
   *
   * So the pair is kept — a staff row and a parent row on one number — which is
   * what the account switch is for. Login prefers the staff row, as it should
   * for somebody who opens the app to do their job, and the switch carries them
   * over to their own children.
   */
  const userId = await usersRepo.createUser({
    name: input.name.trim(),
    email: input.email,
    phone,
    password: await hashPassword(input.password),
    role: ROLE.TEACHER,
    type: "user",
    image: imagePath,
    created_at: now,
    updated_at: now,
  });

  const teacherId = await repo.createTeacher({
    ...teacherWriteData(input),
    user_id: userId,
    image: imagePath,
  });

  // Room + shift assignment (legacy `store()`): create role-2 room links and, when a shift
  // is chosen, a `teacher_shift_assignments` row.
  await repo.createRoomAssignments(teacherId, input.assigned_room, actorId);
  if (input.assigned_shift) {
    await repo.createShiftAssignment({
      teacherId,
      shiftId: input.assigned_shift,
      userId,
      effectiveFrom: effectiveFromDate(input.effective_from),
    });
  }

  await logActivity({
    actorId,
    model: "Teacher",
    modelId: teacherId,
    action: "created",
    changes: { name: input.name, email: input.email },
  });
  if (input.access_role_id && actorId !== null) {
    await setStaffRole({
      teacherId,
      userId,
      currentRole: ROLE.TEACHER,
      roleId: input.access_role_id,
      actorId,
    });
  }
  return { ok: true, id: teacherId };
}

export async function updateTeacher(
  id: number,
  input: TeacherFormInput,
  actorId: number | null,
  image?: Uploadable | null,
): Promise<SaveResult> {
  const existing = await repo.findTeacher(id);
  if (!existing)
    return {
      ok: false,
      error: "We could not find that staff member. It may have been removed.",
    };

  const phone = normalizePhone(input.phone);

  const clash = await contactClash(
    { phone, email: input.email },
    existing.user_id ?? null,
  );
  if (clash) return clash;

  const teacherIdVal = clean(input.teacher_id);
  if (teacherIdVal && (await repo.teacherIdExists(teacherIdVal, id))) {
    return {
      ok: false,
      error: "Staff ID already in use.",
      field: "teacher_id",
    };
  }

  const roleProblem = input.access_role_id
    ? await checkStaffRole(input.access_role_id)
    : null;
  if (roleProblem) {
    return { ok: false, error: roleProblem, field: "access_role_id" };
  }

  let imagePath: string | null | undefined;
  if (image) {
    imagePath = (await saveUpload(image, "teachers")).path;
    if (existing.image) await deleteUpload(existing.image);
  }

  // Keep the linked login account in sync (create one if a legacy row lacks it).
  const userData = {
    name: input.name.trim(),
    email: input.email,
    phone,
    ...(imagePath !== undefined ? { image: imagePath } : {}),
    ...(input.password ? { password: await hashPassword(input.password) } : {}),
    updated_at: new Date(),
  };
  let userId = existing.user_id;
  if (userId) {
    await usersRepo.updateUser(userId, userData);
  } else {
    userId = await usersRepo.createUser({
      ...userData,
      password: input.password
        ? await hashPassword(input.password)
        : await hashPassword(crypto.randomUUID()),
      role: ROLE.TEACHER,
      type: "user",
      created_at: new Date(),
    });
  }

  const written = onlyGiven(teacherWriteData(input));
  await repo.updateTeacher(id, {
    ...written,
    user_id: userId,
    ...(imagePath !== undefined ? { image: imagePath } : {}),
  });
  const fields: FieldChange[] = auditDiff(
    existing as unknown as Record<string, unknown>,
    written as Record<string, unknown>,
  );
  if (imagePath !== undefined) fields.push(namedChange("image", "Photo"));

  // Shift: legacy always appends a new assignment when one is chosen.
  if (input.assigned_shift) {
    fields.push({
      field: "shift",
      label: "Shift",
      from: null,
      to: "Reassigned",
    });
    await repo.createShiftAssignment({
      teacherId: id,
      shiftId: input.assigned_shift,
      userId,
      effectiveFrom: effectiveFromDate(input.effective_from),
    });
  }
  // Rooms: legacy only syncs when `assigned_room` is present + non-empty, and only when the
  // set actually changed (soft-delete current role-2 links, then recreate).
  if (input.assigned_room.length > 0) {
    const current = await repo.assignedRoomIds(id);
    if (idSetsDiffer(current, input.assigned_room)) {
      await repo.replaceRoomAssignments(id, input.assigned_room, actorId);
      fields.push({
        field: "rooms",
        label: "Rooms",
        from: String(current.length),
        to: String(input.assigned_room.length),
      });
    }
  }

  await logActivity({
    actorId,
    model: "Teacher",
    modelId: id,
    action: "updated",
    changes: { fields },
  });
  if (input.access_role_id !== undefined && actorId !== null) {
    const account = await usersRepo.activeUserRole(userId);
    try {
      await setStaffRole({
        teacherId: id,
        userId,
        currentRole: account?.role ?? null,
        roleId: input.access_role_id,
        actorId,
      });
    } catch (error) {
      /* The rest is saved; say why the role is not. */
      if (error instanceof ApiError) {
        return { ok: false, error: error.message, field: "access_role_id" };
      }
      throw error;
    }
  }
  return { ok: true, id };
}

export async function setTeacherStatus(
  id: number,
  status: number,
  actorId: number | null,
): Promise<boolean> {
  const existing = await repo.findTeacher(id);
  if (!existing) return false;
  await repo.updateTeacher(id, { status });
  await logActivity({
    actorId,
    model: "Teacher",
    modelId: id,
    action: "updated",
    changes: { fields: auditDiff({ status: existing.status }, { status }) },
  });
  return true;
}

/**
 * Removes a member of staff, their record, and their way back in.
 *
 * Everything recorded against them is marked rather than erased — see
 * `softDeleteTeacher` — and their account is closed with it, so the phone they
 * signed in with no longer finds anything to sign in to.
 */
export async function deleteTeacher(
  id: number,
  actorId: number | null,
): Promise<boolean> {
  const existing = await repo.findTeacher(id);
  if (!existing) return false;
  await repo.softDeleteTeacher(
    id,
    existing.user_id == null ? null : Number(existing.user_id),
    actorId,
  );
  await logActivity({
    actorId,
    model: "Teacher",
    modelId: id,
    action: "deleted",
  });
  return true;
}
