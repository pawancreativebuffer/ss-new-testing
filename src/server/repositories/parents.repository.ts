import "server-only";

import { db } from "@/server/db";
/**
 * Data access for Parents — a view over `kid_second_parents` joined (in code, since the
 * legacy table has no FK relations) to `kids` (student name) and `users` (profile image).
 * Mirrors the legacy `ParentController` list/show (CLAUDE.md §4, §6).
 */
import type { Prisma } from "@/generated/prisma/client";

import {
  resolveOrderBy,
  skipTake,
  type PageParams,
  type SortParams,
} from "./_shared";

export interface ParentListFilters {
  search?: string;
  /** Only the parents of these children; `undefined` is every child, `[]` none. */
  kidIds?: number[];
}

async function kidIdsByName(search: string): Promise<bigint[]> {
  const kids = await db.kids.findMany({
    where: { deleted_at: null, name: { contains: search } },
    select: { id: true },
  });
  return kids.map((k) => k.id);
}

export async function listParents(
  filters: ParentListFilters,
  page: PageParams,
  sort?: SortParams,
) {
  let where: Prisma.kid_second_parentsWhereInput = { deleted_at: null };
  if (filters.search) {
    const kidIds = await kidIdsByName(filters.search);
    where = {
      deleted_at: null,
      OR: [
        { name: { contains: filters.search } },
        ...(kidIds.length ? [{ kid_id: { in: kidIds } }] : []),
      ],
    };
  }
  if (filters.kidIds) {
    where = { AND: [where, { kid_id: { in: filters.kidIds.map(BigInt) } }] };
  }

  const orderBy =
    resolveOrderBy<Prisma.kid_second_parentsOrderByWithRelationInput>(
      sort,
      {
        name: (dir) => ({ name: dir }),
        phone_number: (dir) => ({ phone_number: dir }),
      },
      { id: "asc" },
    );

  const [rows, total] = await Promise.all([
    db.kid_second_parents.findMany({
      where,
      orderBy,
      ...skipTake(page),
    }),
    db.kid_second_parents.count({ where }),
  ]);
  return { rows, total };
}

export function findParent(id: number) {
  return db.kid_second_parents.findFirst({ where: { id, deleted_at: null } });
}

/** Map of kidId → { name, guardian_name } for hydrating the student column. */
export async function kidsInfo(
  kidIds: number[],
): Promise<Map<number, { name: string | null; guardian_name: string | null }>> {
  const unique = [...new Set(kidIds.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const rows = await db.kids.findMany({
    where: { id: { in: unique.map((i) => BigInt(i)) } },
    select: { id: true, name: true, guardian_name: true },
  });
  return new Map(
    rows.map((k) => [
      Number(k.id),
      { name: k.name, guardian_name: k.guardian_name },
    ]),
  );
}

/** Map of userId → profile image (relative path). */
export async function userImages(
  ids: number[],
): Promise<Map<number, string | null>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const rows = await db.users.findMany({
    where: { id: { in: unique.map((i) => BigInt(i)) } },
    select: { id: true, image: true },
  });
  return new Map(rows.map((u) => [Number(u.id), u.image]));
}
