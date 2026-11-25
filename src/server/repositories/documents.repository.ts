import { ROLE } from "@/config/constants";
import { likeTerm } from "@/lib/like-term";

import "server-only";

import { db } from "@/server/db";
/**
 * Data access for Documents — `documents` + `document_users` (recipients) +
 * `user_sign_documents` (signers) (CLAUDE.md §6). `type`: 0 = Document (audience in
 * `assign_to`), 1 = Form & Request (audience in `send_to`). Documents are soft-deleted.
 */
import { Prisma } from "@/generated/prisma/client";

import {
  resolveOrderBy,
  skipTake,
  type PageParams,
  type SortParams,
} from "./_shared";

/**
 * Parses the stored `attachment_size` string ("X.XX MB") back to bytes for numeric sorting —
 * a faithful port of the legacy `size_in_bytes` raw `CASE` expression (DocumentsController).
 * (We additionally handle plain `B`/`TB`, which the legacy CASE omitted, so size sort is exact.)
 */
const SIZE_IN_BYTES = Prisma.sql`CASE
  WHEN attachment_size LIKE '% KB' THEN CAST(SUBSTRING_INDEX(attachment_size, ' ', 1) AS DECIMAL(20,2)) * 1024
  WHEN attachment_size LIKE '% MB' THEN CAST(SUBSTRING_INDEX(attachment_size, ' ', 1) AS DECIMAL(20,2)) * 1024 * 1024
  WHEN attachment_size LIKE '% GB' THEN CAST(SUBSTRING_INDEX(attachment_size, ' ', 1) AS DECIMAL(20,2)) * 1024 * 1024 * 1024
  WHEN attachment_size LIKE '% TB' THEN CAST(SUBSTRING_INDEX(attachment_size, ' ', 1) AS DECIMAL(20,2)) * 1024 * 1024 * 1024 * 1024
  WHEN attachment_size LIKE '% B' THEN CAST(SUBSTRING_INDEX(attachment_size, ' ', 1) AS DECIMAL(20,2))
  ELSE 0 END`;

export interface DocumentListFilters {
  type: number;
  /** Restrict to these document ids (teacher recipient scope). */
  ids?: number[];
  /** Filter by audience role (parent/kid see `send_to = role`). */
  sendTo?: number;
  orderBy?: number;
  search?: string;
  /** Uploaded on or after this day, `YYYY-MM-DD`. */
  startDate?: string;
  /** Uploaded on or before this day — the whole day, not its first second. */
  endDate?: string;
  /**
   * Whether anybody has signed it yet.
   *
   * `true` keeps the ones with at least one signature on file, `false` the ones
   * with none. Nothing here says how many were *asked* — the school records who
   * signed, not who was sent it.
   */
  signed?: boolean;
}

export type DocumentRow = NonNullable<Awaited<ReturnType<typeof findDocument>>>;

export async function listDocuments(
  filters: DocumentListFilters,
  page: PageParams,
  sort?: SortParams,
) {
  /*
   * Signed, or not signed at all.
   *
   * The ids that carry a signature are read first and the page is narrowed by
   * them, so the count and the paging are the database's — filtering a page
   * after it is fetched would leave short pages and a total that lies.
   */
  const signedIds = await signedDocumentIds(filters.signed);

  const where: Prisma.documentsWhereInput = {
    deleted_at: null,
    type: filters.type,
    ...(filters.ids ? { id: { in: filters.ids.map((n) => BigInt(n)) } } : {}),
    ...(signedIds
      ? filters.signed
        ? { id: { in: signedIds } }
        : { id: { notIn: signedIds } }
      : {}),
    ...(filters.sendTo != null ? { send_to: BigInt(filters.sendTo) } : {}),
    ...(filters.search ? { attachment: { contains: filters.search } } : {}),
    ...(filters.startDate || filters.endDate
      ? {
          created_at: {
            ...(filters.startDate
              ? { gte: new Date(`${filters.startDate}T00:00:00`) }
              : {}),
            // Up to the last moment of the day asked for: a file uploaded at
            // 3pm on the end date is inside the range a person means.
            ...(filters.endDate
              ? { lte: new Date(`${filters.endDate}T23:59:59.999`) }
              : {}),
          },
        }
      : {}),
  };

  // Legacy `orderBy`: 1 = date asc, 2 = date desc, 3 = size asc, 4 = size desc (default: date desc).
  if (filters.orderBy === 3 || filters.orderBy === 4) {
    return listDocumentsBySize(where, filters.orderBy, page);
  }
  // Column-header sort (created_at) overrides; otherwise honor the legacy date dropdown.
  const orderBy = resolveOrderBy<Prisma.documentsOrderByWithRelationInput>(
    sort,
    { created: (dir) => ({ created_at: dir }) },
    filters.orderBy === 1 ? { created_at: "asc" } : { created_at: "desc" },
  );

  const [rows, total] = await Promise.all([
    db.documents.findMany({ where, orderBy, ...skipTake(page) }),
    db.documents.count({ where }),
  ]);
  return { rows, total };
}

/**
 * Size-sorted page (legacy orderBy 3/4). Prisma can't order by the derived `size_in_bytes`,
 * so we select the ordered page of ids via raw SQL, then hydrate full rows (preserving order).
 * The WHERE mirrors the structured filter above; `count` reuses the Prisma query.
 */
async function listDocumentsBySize(
  where: Prisma.documentsWhereInput,
  orderBy: 3 | 4,
  page: PageParams,
) {
  const conditions: Prisma.Sql[] = [
    Prisma.sql`deleted_at IS NULL`,
    Prisma.sql`type = ${where.type as number}`,
  ];
  const idIn = (where.id as { in?: bigint[] } | undefined)?.in;
  if (idIn) {
    // `where.id = { in: [] }` (teacher with no docs) is handled upstream, but guard anyway.
    if (idIn.length === 0) return { rows: [], total: 0 };
    conditions.push(Prisma.sql`id IN (${Prisma.join(idIn)})`);
  }
  if (where.send_to != null) {
    conditions.push(Prisma.sql`send_to = ${where.send_to as bigint}`);
  }
  const contains = (where.attachment as { contains?: string } | undefined)
    ?.contains;
  if (contains) {
    conditions.push(Prisma.sql`attachment LIKE ${`%${likeTerm(contains)}%`}`);
  }

  const whereSql = Prisma.join(conditions, " AND ");
  const dir = orderBy === 3 ? Prisma.sql`ASC` : Prisma.sql`DESC`;
  const { skip, take } = skipTake(page);

  const ordered = await db.$queryRaw<{ id: bigint }[]>(Prisma.sql`
    SELECT id FROM documents
    WHERE ${whereSql}
    ORDER BY (${SIZE_IN_BYTES}) ${dir}, id ${dir}
    LIMIT ${take} OFFSET ${skip}`);

  const total = await db.documents.count({ where });
  if (ordered.length === 0) return { rows: [], total };

  const ids = ordered.map((r) => r.id);
  const rows = await db.documents.findMany({ where: { id: { in: ids } } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return {
    rows: ids.map((id) => byId.get(id)).filter((r) => r != null),
    total,
  };
}

export function findDocument(id: number) {
  return db.documents.findFirst({
    where: { id: BigInt(id), deleted_at: null },
  });
}

/* ------------------------------- recipients -------------------------------- */

/**
 * Document ids a user is an explicit recipient of (legacy `document_users`).
 *
 * `kidId` narrows a family's to one child: rows written for that child, and
 * the ones written before the child was recorded at all, which belong to no
 * child in particular and are shown whichever one is being looked at.
 */
export async function documentIdsForRecipient(
  userId: number,
  kidId?: number,
): Promise<number[]> {
  const rows = await db.document_users.findMany({
    where: {
      send_user_id: BigInt(userId),
      deleted_at: null,
      ...(kidId ? { OR: [{ kid_id: BigInt(kidId) }, { kid_id: null }] } : {}),
    },
    select: { document_id: true },
  });
  return [
    ...new Set(
      rows.map((r) => Number(r.document_id)).filter((n) => Number.isFinite(n)),
    ),
  ];
}

/**
 * Document ids this user uploaded.
 *
 * A teacher sending to students is not one of the recipients — the families
 * are — so without this their own upload never reached their own list.
 */
export async function documentIdsUploadedBy(userId: number): Promise<number[]> {
  const rows = await db.documents.findMany({
    where: { user_id: userId, deleted_at: null },
    select: { id: true },
  });
  return rows.map((r) => Number(r.id));
}

/** Which child each of these documents was sent about, for one reader. */
export async function kidIdsByDocumentForRecipient(
  userId: number,
  documentIds: number[],
): Promise<Map<number, number[]>> {
  const map = new Map<number, number[]>();
  if (documentIds.length === 0) return map;
  const rows = await db.document_users.findMany({
    where: {
      send_user_id: BigInt(userId),
      deleted_at: null,
      document_id: { in: documentIds.map((n) => BigInt(n)) },
      kid_id: { not: null },
    },
    select: { document_id: true, kid_id: true },
  });
  for (const row of rows) {
    const docId = Number(row.document_id);
    const kid = Number(row.kid_id);
    map.set(docId, [...(map.get(docId) ?? []), kid]);
  }
  return map;
}

/**
 * Documents nobody was explicitly sent — the school's noticeboard.
 *
 * Everything the old system imported arrived without recipient rows: it filed
 * the audience ("sent to parents") and no names. Those are shown to whoever the
 * audience is, or a family would open the app one day to find years of the
 * school's papers gone. Anything sent since carries its recipients and is
 * private to them.
 */
export async function documentIdsWithoutRecipients(
  audiences: number[],
): Promise<number[]> {
  const rows = await db.documents.findMany({
    where: {
      deleted_at: null,
      OR: [{ send_to: { in: audiences } }, { assign_to: { in: audiences } }],
      // Prisma has no "has no related rows" for an unmodelled table, so the
      // recipients are read once and subtracted below.
    },
    select: { id: true },
  });
  const ids = rows.map((r) => Number(r.id));
  if (ids.length === 0) return [];

  const taken = await db.document_users.findMany({
    where: {
      document_id: { in: ids.map((n) => BigInt(n)) },
      deleted_at: null,
    },
    select: { document_id: true },
  });
  const sent = new Set(taken.map((r) => Number(r.document_id)));
  return ids.filter((id) => !sent.has(id));
}

/** Was this document addressed to anybody, or is it the school's noticeboard? */
export async function hasRecipients(documentId: number): Promise<boolean> {
  const row = await db.document_users.findFirst({
    where: { document_id: BigInt(documentId), deleted_at: null },
    select: { id: true },
  });
  return row != null;
}

/** Is this user one of the people this document was sent to? */
export async function isRecipient(
  documentId: number,
  userId: number,
): Promise<boolean> {
  const row = await db.document_users.findFirst({
    where: {
      document_id: BigInt(documentId),
      send_user_id: BigInt(userId),
      deleted_at: null,
    },
    select: { id: true },
  });
  return row != null;
}

/** Recipient user id → the children this document was sent to them about. */
export async function kidIdsByRecipientForDocument(
  documentId: number,
): Promise<Map<number, number[]>> {
  const map = new Map<number, number[]>();
  const rows = await db.document_users.findMany({
    where: {
      document_id: BigInt(documentId),
      deleted_at: null,
      kid_id: { not: null },
    },
    select: { send_user_id: true, kid_id: true },
  });
  for (const row of rows) {
    const userId = Number(row.send_user_id);
    const kid = Number(row.kid_id);
    map.set(userId, [...(map.get(userId) ?? []), kid]);
  }
  return map;
}

/** Kid id → name, for putting the child on a family's document rows. */
export async function kidNames(ids: number[]): Promise<Map<number, string>> {
  const map = new Map<number, string>();
  if (ids.length === 0) return map;
  const rows = await db.kids.findMany({
    where: { id: { in: ids.map((n) => BigInt(n)) } },
    select: { id: true, name: true },
  });
  for (const row of rows) {
    if (row.name) map.set(Number(row.id), row.name);
  }
  return map;
}

/** One person this document was sent to, and the child it is about (if any). */
export interface Recipient {
  userId: number;
  kidId: number | null;
}

export async function addRecipients(
  documentId: number,
  recipients: Recipient[],
) {
  if (recipients.length === 0) return;
  const now = new Date();
  /* A parent of two children gets a row per child, not one row for both — the
     child is what the family's own screens filter on. */
  const seen = new Set<string>();
  const rows = recipients.filter((r) => {
    const key = `${r.userId}:${r.kidId ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  await db.document_users.createMany({
    data: rows.map((r) => ({
      document_id: BigInt(documentId),
      send_user_id: BigInt(r.userId),
      kid_id: r.kidId == null ? null : BigInt(r.kidId),
      created_at: now,
      updated_at: now,
    })),
  });
}

/** Resolve teacher ids → their linked user ids (recipients). */
export async function teacherUserIds(teacherIds: number[]): Promise<number[]> {
  if (teacherIds.length === 0) return [];
  const rows = await db.teachers.findMany({
    where: { id: { in: teacherIds.map((n) => BigInt(n)) }, deleted_at: null },
    select: { user_id: true },
  });
  return rows
    .map((r) => r.user_id)
    .filter((n): n is number => n != null && n > 0);
}

/**
 * Resolve kid ids → the parents to send to, each paired with their child.
 *
 * Both parent tables are read: the first parent is in `kid_parents` and the
 * second in `kid_second_parents`, and reading only the second left the parent
 * who enrolled the child off every recipient list.
 */
export async function parentRecipientsForKids(
  kidIds: number[],
): Promise<Recipient[]> {
  if (kidIds.length === 0) return [];
  const ids = kidIds.map((n) => BigInt(n));
  const [primary, secondary] = await Promise.all([
    db.kid_parents.findMany({
      where: { kid_id: { in: ids }, deleted_at: null },
      select: { kid_id: true, parent_user_id: true },
    }),
    db.kid_second_parents.findMany({
      where: { kid_id: { in: ids }, deleted_at: null },
      select: { kid_id: true, user_id: true },
    }),
  ]);

  const pairs: Recipient[] = [
    ...primary.map((r) => ({
      userId: Number(r.parent_user_id),
      kidId: Number(r.kid_id),
    })),
    ...secondary.map((r) => ({
      userId: Number(r.user_id),
      kidId: Number(r.kid_id),
    })),
  ];
  const valid = pairs.filter(
    (r) => Number.isFinite(r.userId) && r.userId > 0 && (r.kidId ?? 0) > 0,
  );
  if (valid.length === 0) return [];

  /*
   * Only accounts that can actually be a parent.
   *
   * `kid_parents` carries legacy junk — children linked as their own or each
   * other's parent — and sending to those rows put a family's form in another
   * child's login. Staff are kept: a teacher can have a child in the school.
   */
  const users = await db.users.findMany({
    where: {
      id: { in: [...new Set(valid.map((r) => BigInt(r.userId)))] },
      deleted_at: null,
      role: { in: [ROLE.SCHOOL_ADMIN, ROLE.TEACHER, ROLE.PARENT] },
    },
    select: { id: true },
  });
  const allowed = new Set(users.map((u) => Number(u.id)));
  return valid.filter((r) => allowed.has(r.userId));
}

/* --------------------------------- signers --------------------------------- */

/** Count of signers per document id (for the list "signed" column). */
/**
 * Every document that has at least one signature on file, or null when the
 * question is not being asked.
 */
async function signedDocumentIds(
  signed: boolean | undefined,
): Promise<bigint[] | null> {
  if (signed === undefined) return null;
  const rows = await db.user_sign_documents.groupBy({
    by: ["document_id"],
    where: { deleted_at: null, document_id: { not: null } },
  });
  return rows
    .map((r) => r.document_id)
    .filter((id): id is bigint => id != null);
}

export async function signedCountByDocIds(
  docIds: number[],
): Promise<Map<number, number>> {
  const map = new Map<number, number>();
  if (docIds.length === 0) return map;
  const grouped = await db.user_sign_documents.groupBy({
    by: ["document_id"],
    where: {
      document_id: { in: docIds.map((n) => BigInt(n)) },
      deleted_at: null,
    },
    _count: { _all: true },
  });
  for (const g of grouped) {
    if (g.document_id != null) map.set(Number(g.document_id), g._count._all);
  }
  return map;
}

/** Signers of a document with the linked kid (legacy `documentDetail`: kids.parent_id = signer). */
export async function signersForDocument(docId: number) {
  const signs = await db.user_sign_documents.findMany({
    where: { document_id: BigInt(docId), deleted_at: null },
    orderBy: { id: "desc" },
  });
  const signerIds = [
    ...new Set(
      signs.map((s) => s.user_id).filter((u): u is bigint => u != null),
    ),
  ];
  const kids =
    signerIds.length > 0
      ? await db.kids.findMany({
          where: { parent_id: { in: signerIds } },
          select: {
            parent_id: true,
            name: true,
            guardian_name: true,
            guardian_email: true,
            image: true,
          },
        })
      : [];
  const kidByParent = new Map(kids.map((k) => [Number(k.parent_id), k]));

  /*
   * Whoever signed, even when they are nobody's parent.
   *
   * The name used to be looked up only through `kids.parent_id`, because a form
   * is usually signed by a family. Forms go to staff as well, and a teacher is
   * not a parent — so their signature came back with the name, the email and
   * the photograph all empty, and the approval list said only "Signed".
   */
  const signerById =
    signerIds.length > 0
      ? new Map(
          (
            await db.users.findMany({
              where: { id: { in: signerIds } },
              select: { id: true, name: true, email: true, image: true },
            })
          ).map((u) => [Number(u.id), u]),
        )
      : new Map<
          number,
          { name: string | null; email: string | null; image: string | null }
        >();

  return { signs, kidByParent, signerById };
}

/** The user's stored signature image path (`users.sign`), or null. */
export async function userSignPath(userId: number): Promise<string | null> {
  const row = await db.users.findFirst({
    where: { id: BigInt(userId) },
    select: { sign: true },
  });
  return row?.sign ?? null;
}

export function findUserSignDocument(documentId: number, userId: number) {
  return db.user_sign_documents.findFirst({
    where: {
      document_id: BigInt(documentId),
      user_id: BigInt(userId),
      deleted_at: null,
    },
  });
}

export function updateUserSignDocument(
  id: bigint,
  signedFileName: string,
  size: string,
) {
  return db.user_sign_documents.update({
    where: { id },
    data: { signed_file_name: signedFileName, size, updated_at: new Date() },
  });
}

export async function createUserSignDocument(
  documentId: number,
  userId: number,
  signedFileName: string,
  size: string,
) {
  const now = new Date();
  const row = await db.user_sign_documents.create({
    data: {
      document_id: BigInt(documentId),
      user_id: BigInt(userId),
      signed_file_name: signedFileName,
      size,
      created_at: now,
      updated_at: now,
    },
    select: { id: true },
  });
  return Number(row.id);
}

/* --------------------------------- writes ---------------------------------- */

export async function createDocument(
  data: Prisma.documentsUncheckedCreateInput,
) {
  const row = await db.documents.create({ data, select: { id: true } });
  return Number(row.id);
}

export function softDeleteDocument(id: number) {
  return db.documents.update({
    where: { id: BigInt(id) },
    data: { deleted_at: new Date() },
  });
}

/* --------------------------------- options --------------------------------- */

/** Active teachers as `{ value, label }` for the recipient picker. */
export async function teacherOptions(): Promise<
  { value: string; label: string }[]
> {
  const rows = await db.teachers.findMany({
    where: { deleted_at: null, status: 1 },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return rows.map((r) => ({ value: String(r.id), label: r.name ?? "—" }));
}

/** Active kids as `{ value, label }` for the recipient picker. */
/**
 * The children a document may be addressed to.
 *
 * `scope` is a teacher's own rooms; `undefined` is the office, who may send to
 * anybody. A teacher offered the whole school could pick a child they cannot
 * otherwise see, and the server would refuse it after they had chosen.
 */
export async function kidOptions(
  scope?: number[],
): Promise<{ value: string; label: string }[]> {
  if (scope !== undefined && scope.length === 0) return [];
  const rows = await db.kids.findMany({
    where: {
      deleted_at: null,
      ...(scope !== undefined
        ? { id: { in: scope.map((n) => BigInt(n)) } }
        : {}),
    },
    select: { id: true, name: true },
    orderBy: { id: "desc" },
  });
  return rows.map((r) => ({ value: String(r.id), label: r.name ?? "—" }));
}
