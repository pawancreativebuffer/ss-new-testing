import "server-only";

import { db } from "@/server/db";
/**
 * Data access for the Logs viewers (legacy `schoolManagement\LogController` for error logs;
 * the activity/auth viewers read the same audit tables the app writes — CLAUDE.md §8). All
 * read-only. The three log tables carry a bare `user_id` (no Prisma relation), so callers
 * hydrate names via `userNameMap`.
 */
import { Prisma } from "@/generated/prisma/client";

import {
  resolveOrderBy,
  skipTake,
  type PageParams,
  type SortParams,
} from "./_shared";

/** Map of userId → display name, for hydrating log rows that reference `user_id`. */
export async function userNameMap(
  ids: (number | null | undefined)[],
): Promise<Map<number, string | null>> {
  const unique = [...new Set(ids.filter((i): i is number => !!i))];
  if (unique.length === 0) return new Map();
  const rows = await db.users.findMany({
    where: { id: { in: unique.map((i) => BigInt(i)) } },
    select: { id: true, name: true },
  });
  return new Map(rows.map((u) => [Number(u.id), u.name]));
}

/** One audit-log line, from whichever table it lives in. */
export async function findAuditLine(source: "activity" | "auth", id: number) {
  if (source === "activity") {
    const row = await db.activity_logs.findUnique({
      where: { id: BigInt(id) },
    });
    return row
      ? {
          id: row.id,
          user_id: row.user_id,
          action: row.action,
          model: row.model,
          model_id: row.model_id,
          changes: row.changes,
          created_at: row.created_at,
          source,
        }
      : null;
  }
  const row = await db.auth_logs.findUnique({ where: { id: BigInt(id) } });
  return row
    ? {
        id: row.id,
        user_id: row.user_id,
        action: row.action,
        model: null,
        model_id: null,
        changes: null,
        created_at: row.created_at,
        source,
      }
    : null;
}

/** Children's names by id — for the audit lines that name a child's record. */
export async function kidNameMap(ids: number[]): Promise<Map<number, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await db.kids.findMany({
    where: { id: { in: unique.map((i) => BigInt(i)) } },
    select: { id: true, name: true },
  });
  return new Map(rows.map((k) => [Number(k.id), k.name ?? ""]));
}

/* ------------------------------ error logs ------------------------------- */

export async function listErrorLogs(
  search: string | undefined,
  page: PageParams,
  sort?: SortParams,
) {
  const where: Prisma.global_error_logsWhereInput = search
    ? {
        OR: [
          { url: { contains: search } },
          { method: { contains: search } },
          { message: { contains: search } },
          { exception: { contains: search } },
          { info: { contains: search } },
        ],
      }
    : {};
  const orderBy =
    resolveOrderBy<Prisma.global_error_logsOrderByWithRelationInput>(
      sort,
      {
        status: (dir) => ({ status_code: dir }),
        method: (dir) => ({ method: dir }),
        url: (dir) => ({ url: dir }),
        message: (dir) => ({ message: dir }),
        created_at: (dir) => ({ created_at: dir }),
      },
      { created_at: "desc" },
    );
  const [rows, total] = await Promise.all([
    db.global_error_logs.findMany({
      where,
      orderBy,
      ...skipTake(page),
    }),
    db.global_error_logs.count({ where }),
  ]);
  return { rows, total };
}

export function findErrorLog(id: number) {
  return db.global_error_logs.findFirst({ where: { id: BigInt(id) } });
}

/* ----------------------------- activity logs ----------------------------- */

export async function listActivityLogs(
  search: string | undefined,
  page: PageParams,
  sort?: SortParams,
) {
  const where: Prisma.activity_logsWhereInput = search
    ? {
        OR: [
          { model: { contains: search } },
          { action: { contains: search } },
          { changes: { contains: search } },
        ],
      }
    : {};
  const orderBy = resolveOrderBy<Prisma.activity_logsOrderByWithRelationInput>(
    sort,
    {
      action: (dir) => ({ action: dir }),
      model: (dir) => ({ model: dir }),
      created_at: (dir) => ({ created_at: dir }),
    },
    { created_at: "desc" },
  );
  const [rows, total] = await Promise.all([
    db.activity_logs.findMany({
      where,
      orderBy,
      ...skipTake(page),
    }),
    db.activity_logs.count({ where }),
  ]);
  return { rows, total };
}

/* ------------------------------- auth logs ------------------------------- */

export async function listAuthLogs(
  search: string | undefined,
  page: PageParams,
  sort?: SortParams,
) {
  const where: Prisma.auth_logsWhereInput = search
    ? {
        OR: [
          { action: { contains: search } },
          { ip_address: { contains: search } },
          { user_agent: { contains: search } },
        ],
      }
    : {};
  const orderBy = resolveOrderBy<Prisma.auth_logsOrderByWithRelationInput>(
    sort,
    {
      action: (dir) => ({ action: dir }),
      ip: (dir) => ({ ip_address: dir }),
      agent: (dir) => ({ user_agent: dir }),
      created_at: (dir) => ({ created_at: dir }),
    },
    { created_at: "desc" },
  );
  const [rows, total] = await Promise.all([
    db.auth_logs.findMany({
      where,
      orderBy,
      ...skipTake(page),
    }),
    db.auth_logs.count({ where }),
  ]);
  return { rows, total };
}

/* --------------------------------- audit log -------------------------------- */

/** One line of the audit log, whichever table it came from. */
export interface AuditRow {
  id: bigint;
  user_id: bigint | null;
  action: string;
  model: string | null;
  model_id: bigint | null;
  /** What the line recorded alongside the verb (JSON), activity lines only. */
  changes: string | null;
  created_at: Date | null;
  source: string;
}

/**
 * Everything that happened, in one list.
 *
 * The two audit tables answer the same question — who did what, and when — so
 * the reader should not have to ask it twice. They are joined here rather than
 * in the page: merging two paged lists in memory gives a page that is neither
 * complete nor in order.
 *
 * `model` is left raw; the service turns `App\Models\Kid` into "Student".
 */
export async function listAuditLog(
  filters: { search?: string; action?: string; module?: string },
  page: PageParams,
): Promise<{ rows: AuditRow[]; total: number }> {
  const term = filters.search?.trim();
  const like = term ? `%${term}%` : null;

  /* Auth lines have no model, so a module filter excludes them outright. */
  const wantsModule = Boolean(filters.module);

  const activityWhere = Prisma.sql`
    ${like ? Prisma.sql`AND (a.action LIKE ${like} OR a.model LIKE ${like} OR u.name LIKE ${like})` : Prisma.empty}
    ${filters.action ? Prisma.sql`AND a.action = ${filters.action}` : Prisma.empty}
    ${filters.module ? Prisma.sql`AND a.model LIKE ${`%${filters.module}`}` : Prisma.empty}
  `;
  const authWhere = Prisma.sql`
    ${like ? Prisma.sql`AND (b.action LIKE ${like} OR v.name LIKE ${like})` : Prisma.empty}
    ${filters.action ? Prisma.sql`AND b.action = ${filters.action}` : Prisma.empty}
  `;

  const union = Prisma.sql`
    SELECT a.id, a.user_id, a.action, a.model, a.model_id, a.changes, a.created_at, 'activity' AS source
      FROM activity_logs a
      LEFT JOIN users u ON u.id = a.user_id
     WHERE 1 = 1 ${activityWhere}
    ${
      wantsModule
        ? Prisma.empty
        : Prisma.sql`
    UNION ALL
    SELECT b.id, b.user_id, b.action, NULL AS model, NULL AS model_id, NULL AS changes, b.created_at, 'auth' AS source
      FROM auth_logs b
      LEFT JOIN users v ON v.id = b.user_id
     WHERE 1 = 1 ${authWhere}`
    }
  `;

  const { skip, take } = skipTake(page);
  const [rows, counted] = await Promise.all([
    db.$queryRaw<AuditRow[]>(
      Prisma.sql`SELECT * FROM (${union}) AS log ORDER BY log.created_at DESC, log.id DESC LIMIT ${take} OFFSET ${skip}`,
    ),
    db.$queryRaw<{ total: bigint }[]>(
      Prisma.sql`SELECT COUNT(*) AS total FROM (${union}) AS log`,
    ),
  ]);
  return { rows, total: Number(counted[0]?.total ?? 0) };
}

/** The modules and actions actually present — the filter's own options. */
export async function auditFacets(): Promise<{
  models: string[];
  actions: string[];
}> {
  const [models, activityActions, authActions] = await Promise.all([
    db.activity_logs.groupBy({ by: ["model"] }),
    db.activity_logs.groupBy({ by: ["action"] }),
    db.auth_logs.groupBy({ by: ["action"] }),
  ]);
  return {
    models: models
      .map((m) => m.model)
      .filter((m): m is string => Boolean(m))
      .map((m) => m.split("\\").pop() as string),
    actions: [
      ...new Set([
        ...activityActions.map((a) => a.action),
        ...authActions.map((a) => a.action),
      ]),
    ],
  };
}
