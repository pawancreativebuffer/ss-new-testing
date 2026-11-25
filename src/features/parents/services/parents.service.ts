import "server-only";

/**
 * Parents business logic — lists/maps `kid_second_parents` rows with the student name and
 * the linked user's image, reproducing the legacy `ParentController` (CLAUDE.md §4).
 * Read-only: parents are created/edited via the Student wizard.
 */
import { uploadUrl } from "@/lib/format";
import { pageResult, type PageResult } from "@/server/repositories/_shared";
import * as repo from "@/server/repositories/parents.repository";

import type { ParentListQuery } from "../schemas";
import type { ParentDetail, ParentListItem } from "../types";

/** Display name: parent's own name, falling back to the kid's `guardian_name` (legacy). */
function displayName(
  name: string | null,
  guardianName: string | null,
): string | null {
  const trimmed = (name ?? "").trim();
  return trimmed !== "" ? trimmed : guardianName;
}

/**
 * One page of the school's parents.
 *
 * `kidIds` keeps it to those children's families — a teacher's rooms — and
 * leaving it out is every family, which is the office's list.
 */
export async function listParents(
  query: ParentListQuery,
  kidIds?: number[],
): Promise<PageResult<ParentListItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const { rows, total } = await repo.listParents(
    { search: query.search, kidIds },
    page,
    { sortBy: query.sortBy, sortDir: query.sortDir },
  );

  const [kids, images] = await Promise.all([
    repo.kidsInfo(rows.map((r) => Number(r.kid_id ?? 0)).filter(Boolean)),
    repo.userImages(rows.map((r) => Number(r.user_id ?? 0)).filter(Boolean)),
  ]);

  const items: ParentListItem[] = rows.map((r) => {
    const kid = r.kid_id ? kids.get(Number(r.kid_id)) : undefined;
    return {
      id: r.id,
      name: displayName(r.name, kid?.guardian_name ?? null),
      student_id: r.kid_id ? Number(r.kid_id) : null,
      student_name: kid?.name ?? null,
      phone_number: r.phone_number,
      image: r.user_id ? (images.get(Number(r.user_id)) ?? null) : null,
    };
  });

  return pageResult(items, total, page);
}

export async function getParent(id: number): Promise<ParentDetail | null> {
  const row = await repo.findParent(id);
  if (!row) return null;

  const [kids, images] = await Promise.all([
    row.kid_id ? repo.kidsInfo([Number(row.kid_id)]) : Promise.resolve(null),
    row.user_id
      ? repo.userImages([Number(row.user_id)])
      : Promise.resolve(null),
  ]);
  const kid = row.kid_id ? kids?.get(Number(row.kid_id)) : undefined;
  const image = row.user_id ? (images?.get(Number(row.user_id)) ?? null) : null;

  return {
    id: row.id,
    name: displayName(row.name, kid?.guardian_name ?? null),
    email: row.email,
    phone_number: row.phone_number,
    relationship: row.relationship,
    address: row.address,
    is_primary: row.is_primary,
    parent_priority: row.parent_priority,
    student_id: row.kid_id ? Number(row.kid_id) : null,
    student_name: kid?.name ?? null,
    image,
    image_url: uploadUrl(image),
  };
}
