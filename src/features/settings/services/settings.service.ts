import "server-only";

/**
 * Settings / Profile service (legacy `schoolManagement\SettingsController` +
 * `ProfileUpdateRequestController`). Owns the logged-in user's own profile, password, and
 * avatar, plus the admin approval queue for email/phone changes.
 *
 * Approval rule (verbatim from the legacy `updateProfile`): for **teachers (2)** and
 * **parents (7)**, changing email or phone does NOT apply immediately — it creates a
 * `profile_update_requests` row (status 0) for an admin to approve; the name and the other
 * profile fields still save right away. For admins/school-admins, email/phone save directly.
 */
import { ROLE, ROLE_LABEL, type Role } from "@/config/constants";
import { formatPhone, normalizePhone, uploadUrl } from "@/lib/format";
import { dateOnly, iso } from "@/lib/serialize";
import { logActivity } from "@/server/audit";
import { auditDiff, namedChange } from "@/server/audit/diff";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { pageResult, type PageResult } from "@/server/repositories/_shared";
import * as repo from "@/server/repositories/settings.repository";
import * as usersRepo from "@/server/repositories/users.repository";
import { saveUpload, type Uploadable } from "@/server/storage";
import { cleanField, dateField, onlyGiven } from "@/server/write-data";
import type { AuthUser } from "@/types";

import type {
  PasswordChangeInput,
  ProfileFormInput,
  ProfileRequestQuery,
} from "../schemas";
import type { ProfileDetail, ProfileRequestRow } from "../types";

/**
 * Roles whose email/phone changes require admin approval (legacy: teacher +
 * parent). Staff under a written role are staff, and ask the same way — the
 * phone is how an account signs in.
 */
function needsApproval(role: number): boolean {
  return role === ROLE.TEACHER || role === ROLE.PARENT || role === ROLE.CUSTOM;
}

function roleLabel(role: number | null | undefined): string {
  return role != null && role in ROLE_LABEL ? ROLE_LABEL[role as Role] : "User";
}

/* --------------------------------- read ---------------------------------- */

export async function getProfile(
  user: AuthUser,
): Promise<ProfileDetail | null> {
  const row = await repo.findUserById(user.id);
  if (!row) return null;
  /* Staff under a written role have a staff record too. */
  const teacher =
    row.role === ROLE.TEACHER || row.role === ROLE.CUSTOM
      ? await repo.findTeacherByUser(user.id)
      : null;

  const image = teacher?.image ?? row.image ?? null;
  // Their own rooms — the thing a teacher's day is organised around.
  const rooms = teacher ? await repo.roomsForTeacher(Number(teacher.id)) : [];
  return {
    user_id: Number(row.id),
    role: row.role ?? 0,
    role_label: roleLabel(row.role),
    is_teacher: !!teacher,
    teacher_id: teacher ? Number(teacher.id) : null,
    staff_id: teacher?.teacher_id ?? null,
    name: row.name ?? null,
    email: row.email ?? null,
    phone: formatPhone(row.phone) || null,
    image,
    image_url: uploadUrl(image),
    gender: teacher?.gender ?? null,
    dob: dateOnly(teacher?.dob ?? null),
    joining_date: dateOnly(teacher?.joining_date ?? null),
    work_days: teacher?.work_days ?? null,
    experience: teacher?.experience ?? null,
    qualification: teacher?.qualification ?? null,
    disease: teacher?.disease ?? null,
    address: teacher?.address ?? null,
    city: teacher?.city ?? null,
    state: teacher?.state ?? null,
    country: teacher?.country ?? null,
    zipcode: teacher?.zipcode ?? null,
    designation: teacher?.designation ?? null,
    department: teacher?.department ?? null,
    rooms,
  };
}

/* -------------------------------- update --------------------------------- */

export interface UpdateProfileResult {
  ok: boolean;
  error?: string;
  field?: string;
  /** Fields routed to admin approval instead of applied (e.g. ["Email", "Phone"]). */
  pendingFields: string[];
}

export async function updateProfile(
  user: AuthUser,
  input: ProfileFormInput,
  image: Uploadable | null,
): Promise<UpdateProfileResult> {
  const row = await repo.findUserById(user.id);
  if (!row)
    return {
      ok: false,
      error: "We could not find that account. It may have been removed.",
      pendingFields: [],
    };

  const role = row.role ?? 0;
  /* Absent is not blank. A save that never mentions the phone leaves the one
     on file alone; a save that sends an empty one is clearing it. */
  const newPhone =
    input.phone === undefined
      ? undefined
      : input.phone
        ? normalizePhone(input.phone)
        : null;
  const oldEmail = row.email ?? "";
  const oldPhone = normalizePhone(row.phone);

  // Email uniqueness (except self) — legacy `unique:users,email,{id}`.
  if (input.email !== oldEmail) {
    const existing = await usersRepo.findActiveUserByEmail(input.email);
    if (existing && Number(existing.id) !== user.id) {
      return {
        ok: false,
        error: "That email is already in use.",
        field: "email",
        pendingFields: [],
      };
    }
  }

  // Optional avatar — saved to both `users` and the linked `teachers` row.
  let imagePath: string | undefined;
  if (image) imagePath = (await saveUpload(image, "profiles")).path;

  const pendingFields: string[] = [];
  if (needsApproval(role)) {
    if (input.email !== oldEmail) {
      await repo.createProfileRequest({
        userId: user.id,
        field: "email",
        oldValue: oldEmail || null,
        newValue: input.email,
      });
      pendingFields.push("Email");
    }
    if (newPhone !== oldPhone) {
      await repo.createProfileRequest({
        userId: user.id,
        field: "phone",
        oldValue: oldPhone || null,
        newValue: newPhone || null,
      });
      pendingFields.push("Phone");
    }
  }

  // Linked teacher row — name + extended fields always save; phone only if not pending.
  const teacher = await repo.findTeacherByUser(user.id);
  if (teacher) {
    /*
     * Only what this save carried.
     *
     * "Change my name" from the phone sends a name and an email, and this used
     * to write every other column as null with it — a member of staff's whole
     * profile block gone because they corrected their own spelling.
     */
    await repo.updateTeacher(
      Number(teacher.id),
      onlyGiven({
        name: input.name,
        gender: cleanField(input.gender),
        dob: dateField(input.dob),
        joining_date: dateField(input.joining_date),
        experience: cleanField(input.experience),
        qualification: cleanField(input.qualification),
        address: cleanField(input.address),
        city: cleanField(input.city),
        state: cleanField(input.state),
        country: cleanField(input.country),
        zipcode: cleanField(input.zipcode),
        phone: pendingFields.includes("Phone") ? undefined : newPhone,
        image: imagePath ? imagePath : undefined,
      }),
    );
  }

  // `users` row — name always; email/phone only when not approval-gated.
  const userData: Record<string, unknown> = {
    name: input.name,
    updated_at: new Date(),
  };
  if (!needsApproval(role)) {
    userData.email = input.email;
    if (newPhone !== undefined) userData.phone = newPhone;
  } else {
    if (!pendingFields.includes("Email")) userData.email = input.email;
    if (!pendingFields.includes("Phone") && newPhone !== undefined) {
      userData.phone = newPhone;
    }
  }
  if (imagePath) userData.image = imagePath;
  await usersRepo.updateUser(user.id, userData);

  const fields = auditDiff(
    row as unknown as Record<string, unknown>,
    userData as Record<string, unknown>,
  ).filter((change) => change.field !== "image");
  if (imagePath) fields.push(namedChange("image", "Photo"));
  for (const pending of pendingFields)
    fields.push({
      field: "request",
      label: `${pending} change`,
      from: null,
      to: "Sent for approval",
    });
  await logActivity({
    actorId: user.id,
    model: "User",
    modelId: user.id,
    action: "updated",
    changes: { fields },
  });

  return { ok: true, pendingFields };
}

export async function changePassword(
  user: AuthUser,
  input: PasswordChangeInput,
): Promise<{ ok: boolean; error?: string }> {
  const row = await repo.findUserById(user.id);
  if (!row)
    return {
      ok: false,
      error: "We could not find that account. It may have been removed.",
    };

  const matches = await verifyPassword(input.current_password, row.password);
  if (!matches) return { ok: false, error: "Current password does not match!" };

  await usersRepo.updateUser(user.id, {
    password: await hashPassword(input.password),
    updated_at: new Date(),
  });
  await logActivity({
    actorId: user.id,
    model: "User",
    modelId: user.id,
    action: "updated",
    // That it changed — never anything about it.
    changes: {
      fields: [
        { field: "credentials", label: "Password", from: null, to: "Changed" },
      ],
    },
  });
  return { ok: true };
}

export async function updateImage(
  user: AuthUser,
  file: Uploadable,
): Promise<{ ok: boolean; image_url: string | null }> {
  const { path } = await saveUpload(file, "profiles");
  const teacher = await repo.findTeacherByUser(user.id);
  if (teacher) await repo.updateTeacher(Number(teacher.id), { image: path });
  await usersRepo.updateUser(user.id, { image: path, updated_at: new Date() });
  return { ok: true, image_url: uploadUrl(path) };
}

/* --------------------------- admin: requests ----------------------------- */

const REQUEST_STATUS_LABEL: Record<number, string> = {
  0: "Pending",
  1: "Approved",
  2: "Rejected",
};

export async function listRequests(
  query: ProfileRequestQuery,
): Promise<PageResult<ProfileRequestRow>> {
  const { rows, total } = await repo.listProfileRequests(
    { status: query.status },
    { page: query.page, pageSize: query.pageSize },
    { sortBy: query.sortBy, sortDir: query.sortDir },
  );
  const items: ProfileRequestRow[] = rows.map((r) => ({
    id: Number(r.id),
    user_id: Number(r.user_id),
    user_name: r.users?.name ?? null,
    role_label: roleLabel(r.users?.role),
    field: r.field,
    old_value: r.old_value,
    new_value: r.new_value,
    status: r.status,
    status_label: REQUEST_STATUS_LABEL[r.status] ?? "Pending",
    created_at: iso(r.created_at),
  }));
  return pageResult(items, total, {
    page: query.page,
    pageSize: query.pageSize,
  });
}

/** Approve (status 1) → apply the change to `users` (+ teacher); reject (status 2). */
export async function handleRequest(
  id: number,
  status: number,
  actorId: number,
): Promise<{ ok: boolean; error?: string }> {
  const req = await repo.findProfileRequest(id);
  if (!req)
    return {
      ok: false,
      error: "We could not find that request. It may have been removed.",
    };
  if (req.status !== 0) return { ok: false, error: "Request already handled." };

  if (status === 1) {
    const userId = Number(req.user_id);
    const value = req.new_value;
    await usersRepo.updateUser(userId, {
      [req.field]: value,
      updated_at: new Date(),
    });
    // Mirror name/email/phone onto the linked teacher row.
    if (["name", "email", "phone"].includes(req.field)) {
      const teacher = await repo.findTeacherByUser(userId);
      if (teacher) {
        await repo.updateTeacher(Number(teacher.id), { [req.field]: value });
      }
    }
    await repo.setProfileRequestStatus(id, 1);
  } else {
    await repo.setProfileRequestStatus(id, 2);
  }

  await logActivity({
    actorId,
    model: "ProfileUpdateRequest",
    modelId: id,
    action: "updated",
    changes: {
      fields: [
        {
          field: "status",
          label: `${req.field.charAt(0).toUpperCase()}${req.field.slice(1)} change`,
          from: "Pending",
          to: status === 1 ? "Approved" : "Rejected",
        },
      ],
    },
  });
  return { ok: true };
}
