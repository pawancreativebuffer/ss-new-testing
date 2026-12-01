"use server";

/**
 * Server actions for Roles Management. The office, or a written role with
 * Read on Roles to look and Admin to write.
 */
import { redirect } from "next/navigation";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { getCurrentUser } from "@/server/auth/session";
import { ApiError } from "@/server/http";
import { levelsFor } from "@/server/rbac/access";
import type { AuthUser } from "@/types";

import type { AccessLevel } from "./modules";
import { roleFormSchema } from "./schemas";
import {
  deleteRole,
  holdsRole,
  listRoles,
  saveRole,
} from "./services/roles.service";
import type { RoleListItem } from "./types";

type ActionResult = { ok: true; id?: number } | { ok: false; error: string };

/**
 * School Admin, and nobody else. A role decides what people may do, so only
 * the top of the school writes them — no written role reaches this page,
 * however much else it is given.
 */
async function requireOfficeUser(): Promise<AuthUser | null> {
  const user = await getCurrentUser();
  if (!user) redirect(ROUTES.auth.login);
  return user.role === ROLE.SCHOOL_ADMIN ? user : null;
}

function failed(error: unknown): { ok: false; error: string } {
  if (error instanceof ApiError) return { ok: false, error: error.message };
  console.error(error);
  return { ok: false, error: "Something went wrong. Please try again." };
}

export async function listRolesAction(): Promise<
  RoleListItem[] | { error: string }
> {
  const user = await requireOfficeUser();
  if (!user) return { error: "Only the school office can manage roles." };
  try {
    return await listRoles();
  } catch (error) {
    return { error: failed(error).error };
  }
}

export async function saveRoleAction(input: unknown): Promise<ActionResult> {
  const user = await requireOfficeUser();
  if (!user)
    return { ok: false, error: "Only the school office can manage roles." };
  const parsed = roleFormSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.message ??
        "Please check the details and try again.",
    };
  }
  if (parsed.data.id && (await holdsRole(user, parsed.data.id))) {
    return { ok: false, error: "You cannot change the role you hold." };
  }
  try {
    return { ok: true, id: await saveRole(parsed.data, user) };
  } catch (error) {
    return failed(error);
  }
}

export async function deleteRoleAction(id: number): Promise<ActionResult> {
  const user = await requireOfficeUser();
  if (!user)
    return { ok: false, error: "Only the school office can manage roles." };
  if (await holdsRole(user, id)) {
    return { ok: false, error: "You cannot remove the role you hold." };
  }
  try {
    await deleteRole(id, user);
    return { ok: true };
  } catch (error) {
    return failed(error);
  }
}

/**
 * The signed-in person's levels, read fresh.
 *
 * The root layout reads them once, on a full page load; moving between pages
 * keeps that layout, so a change on the Roles page would not reach a page that
 * was already open. The auth provider asks again on every page change, as the
 * app does. `null` for the built-in roles.
 */
export async function currentLevelsAction(): Promise<Record<
  string,
  AccessLevel
> | null> {
  const user = await getCurrentUser();
  if (user?.role !== ROLE.CUSTOM) return null;
  return levelsFor(user);
}
