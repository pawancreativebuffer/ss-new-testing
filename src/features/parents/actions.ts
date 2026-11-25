"use server";

/**
 * Server action for the Parents list (read-only). Authenticates via the session cookie
 * and enforces the school-portal roles, then delegates to the parents service.
 */
import { ROLE } from "@/config/constants";
import { kidScopeFor } from "@/server/rbac/access";
import { staffUser } from "@/server/rbac/guards";
import type { PageResult } from "@/server/repositories/_shared";
import { roomKidIdsForTeacherUser } from "@/server/repositories/attendance.repository";
import type { AuthUser } from "@/types";

import { parentListQuerySchema } from "./schemas";
import { listParents } from "./services/parents.service";
import type { ParentListItem } from "./types";

/**
 * Who may list the school's parents, and whose.
 *
 * The office reads every family; a teacher, the families of the children in
 * their own rooms; a written role, the families of the children its Parents
 * screen reaches. `kidIds` undefined is every family.
 */
async function parentReader(): Promise<{
  user: AuthUser;
  kidIds?: number[];
} | null> {
  const user = await staffUser("parents", "read");
  if (!user) return null;
  if (user.role === ROLE.CUSTOM) {
    return { user, kidIds: await kidScopeFor(user, "parents") };
  }
  if (user.role === ROLE.TEACHER) {
    return { user, kidIds: await roomKidIdsForTeacherUser(user.id) };
  }
  return { user };
}

export async function listParentsAction(
  input: unknown,
): Promise<PageResult<ParentListItem>> {
  const reader = await parentReader();
  if (!reader) {
    return { items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 };
  }
  const query = parentListQuerySchema.parse(input ?? {});
  return listParents(query, reader.kidIds);
}

/** All matching parents (no pagination) — for CSV export. */
export async function exportParentsAction(
  input: unknown,
): Promise<ParentListItem[]> {
  const reader = await parentReader();
  if (!reader) return [];
  const base = parentListQuerySchema.parse(input ?? {});
  const result = await listParents(
    { ...base, page: 1, pageSize: 5000 },
    reader.kidIds,
  );
  return result.items;
}
