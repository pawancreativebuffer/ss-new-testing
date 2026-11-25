import "server-only";

import { fromAllowlist } from "@/lib/allowlist";

/**
 * Shared repository helpers — pagination and soft-delete scoping reused by every
 * data-access module (CLAUDE.md §6: soft deletes are pervasive).
 */

export interface PageParams {
  page: number;
  pageSize: number;
}

export interface PageResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** Prisma `skip`/`take` for a 1-based page. */
export function skipTake({ page, pageSize }: PageParams) {
  return { skip: (page - 1) * pageSize, take: pageSize };
}

/** Build a paginated result envelope. */
export function pageResult<T>(
  items: T[],
  total: number,
  { page, pageSize }: PageParams,
): PageResult<T> {
  return {
    items,
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

/** Soft-delete scope — exclude rows whose `deleted_at` is set (the default list view). */
export const notDeleted = { deleted_at: null } as const;

export type SortDir = "asc" | "desc";

export interface SortParams {
  sortBy?: string;
  sortDir?: SortDir;
}

/**
 * Resolve a client column sort into a Prisma `orderBy` using an allowlist that maps
 * sortable column ids → orderBy builders. Falls back to `fallback` when no (valid) sort
 * is requested. The allowlist is what makes this safe — only mapped, DB-backed columns
 * can be sorted; anything else is ignored.
 */
export function resolveOrderBy<O>(
  sort: SortParams | undefined,
  map: Record<string, (dir: SortDir) => O>,
  fallback: O,
): O {
  const dir: SortDir = sort?.sortDir === "desc" ? "desc" : "asc";
  // The map's own keys only — `fromAllowlist` says why.
  const builder = fromAllowlist(map, sort?.sortBy);
  return typeof builder === "function" ? builder(dir) : fallback;
}
