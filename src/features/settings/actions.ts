"use server";

/**
 * Server actions for Settings / Profile (web UI). Authenticates via the session cookie.
 * Profile edit and password change act on the logged-in user; the request queue
 * (list/approve/reject) is admin/school-admin only.
 */
import { revalidatePath } from "next/cache";

import { OFFICE_ROLES, type Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { getCurrentUser } from "@/server/auth/session";
import { fileOrKey } from "@/server/http";
import { staffUser } from "@/server/rbac/guards";
import type { PageResult } from "@/server/repositories/_shared";
import type { Uploadable } from "@/server/storage";
import type { AuthUser } from "@/types";

import {
  passwordChangeSchema,
  profileFormSchema,
  profileRequestQuerySchema,
} from "./schemas";
import {
  changePassword,
  handleRequest,
  listRequests,
  updateImage,
  updateProfile,
} from "./services/settings.service";
import type { ProfileRequestRow } from "./types";

type ActionResult =
  | { ok: true; message?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

/** Any member of staff — their own profile, photo and password are theirs. */
async function requireSchoolUser(): Promise<AuthUser | null> {
  return staffUser(null);
}

function fieldErrorsFrom(
  issues: readonly { path: PropertyKey[]; message: string }[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of issues) {
    const key = i.path.map(String).join(".");
    if (key && !out[key]) out[key] = i.message;
  }
  return out;
}

/**
 * A file from the form — the bytes, or a key for one already uploaded to S3.
 *
 * The browser uploads straight to the bucket now and sends `<field>_key`; a
 * form that still posts the bytes keeps working unchanged.
 */
async function fileFrom(
  formData: FormData,
  name = "image",
): Promise<Uploadable | null> {
  return fileOrKey(formData, name);
}

export async function updateProfileAction(
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireSchoolUser();
  if (!user)
    return {
      ok: false,
      error: "Your session has expired. Please sign in again.",
    };

  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("payload") ?? "{}"));
  } catch {
    return {
      ok: false,
      error: "We could not read what was sent. Please try again.",
    };
  }
  const parsed = profileFormSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }

  const result = await updateProfile(
    user,
    parsed.data,
    await fileFrom(formData),
  );
  if (!result.ok) {
    return {
      ok: false,
      error: result.error ?? "Could not update profile.",
      ...(result.field
        ? { fieldErrors: { [result.field]: result.error! } }
        : {}),
    };
  }

  revalidatePath(ROUTES.schoolAdmin.settings);
  const message = result.pendingFields.length
    ? `${result.pendingFields.join(" and ")} update request(s) sent to Admin for approval. Other details updated.`
    : "Profile updated successfully.";
  return { ok: true, message };
}

export async function changePasswordAction(
  input: unknown,
): Promise<ActionResult> {
  const user = await requireSchoolUser();
  if (!user)
    return {
      ok: false,
      error: "Your session has expired. Please sign in again.",
    };

  const parsed = passwordChangeSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }

  const result = await changePassword(user, parsed.data);
  if (!result.ok)
    return {
      ok: false,
      error: result.error ?? "Could not change password.",
      fieldErrors: { current_password: result.error ?? "" },
    };
  return { ok: true, message: "Password changed successfully." };
}

export async function updateProfileImageAction(
  formData: FormData,
): Promise<{ ok: boolean; image_url?: string | null; error?: string }> {
  const user = await requireSchoolUser();
  if (!user)
    return {
      ok: false,
      error: "Your session has expired. Please sign in again.",
    };
  const file = await fileFrom(formData);
  if (!file) return { ok: false, error: "Choose an image." };
  const result = await updateImage(user, file);
  revalidatePath(ROUTES.schoolAdmin.settings);
  return { ok: true, image_url: result.image_url };
}

/* --------------------------- admin: requests ----------------------------- */

/**
 * The office only.
 *
 * Profile change requests have no screen yet, so no written role is offered
 * them; when one is built, it brings its own module with it.
 */
async function requireAdminUser(): Promise<AuthUser | null> {
  const user = await getCurrentUser();
  return user && OFFICE_ROLES.includes(user.role as Role) ? user : null;
}

export async function listProfileRequestsAction(
  input: unknown,
): Promise<PageResult<ProfileRequestRow>> {
  const user = await requireAdminUser();
  if (!user)
    return { items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 };
  const query = profileRequestQuerySchema.parse(input ?? {});
  return listRequests(query);
}

export async function handleProfileRequestAction(
  id: number,
  status: number,
): Promise<ActionResult> {
  const user = await requireAdminUser();
  if (!user)
    return {
      ok: false,
      error: "Your session has expired. Please sign in again.",
    };
  const result = await handleRequest(id, status, user.id);
  if (!result.ok)
    return { ok: false, error: result.error ?? "Could not handle request." };
  revalidatePath(ROUTES.schoolAdmin.settings);
  return { ok: true, message: "Request handled successfully." };
}
