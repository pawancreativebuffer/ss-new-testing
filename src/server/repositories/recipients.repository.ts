import "server-only";

/**
 * Who a notification about a child goes to.
 *
 * This used to ask `kids.parent_id` and `kids.user_id`, because that is what the
 * legacy controllers did. Neither is where a family actually lives: on the
 * records here `parent_id` resolves to a real account for seven children out of
 * fifty-four, and `user_id` is the **child's own** login — so a seizure, a note
 * or an approved photograph reached nobody at all for most families, and an
 * incident was reported to the child.
 *
 * Every other part of the app answers this from `kid_parents` and
 * `kid_second_parents` together, with a role check because `kid_parents` holds
 * legacy junk — children linked as their own or each other's parent. See
 * `documents.repository.parentRecipientsForKids` and
 * `attendance.repository.kidsForParent`, which both say so. This now does the
 * same, so "who are this child's parents" has one answer everywhere.
 */
import { ROLE } from "@/config/constants";
import { db } from "@/server/db";

/** School Admins (role 5) — legacy `User::where('role', SCHOOL_ADMIN)->pluck('id')`. */
export async function schoolAdminUserIds(): Promise<number[]> {
  const rows = await db.users.findMany({
    where: { role: ROLE.SCHOOL_ADMIN, deleted_at: null },
    select: { id: true },
  });
  return rows.map((r) => Number(r.id));
}

/**
 * Every member of staff who can sign in — who reads a staff document the office
 * sent without naming anybody.
 */
export async function staffUserIds(): Promise<number[]> {
  const rows = await db.users.findMany({
    where: { role: ROLE.TEACHER, deleted_at: null },
    select: { id: true },
  });
  return rows.map((r) => Number(r.id));
}

/**
 * Accounts that are allowed to stand as somebody's parent.
 *
 * `kid_parents` is a legacy table and holds rows pointing at children — their
 * own account, or a sibling's. Sending to those put one family's business in
 * another child's login. Staff are kept: a teacher can have a child here.
 */
async function parentAccounts(ids: number[]): Promise<number[]> {
  const wanted = [...new Set(ids.filter((n) => Number.isFinite(n) && n > 0))];
  if (wanted.length === 0) return [];

  const rows = await db.users.findMany({
    where: {
      id: { in: wanted.map((n) => BigInt(n)) },
      deleted_at: null,
      role: { in: [ROLE.SCHOOL_ADMIN, ROLE.TEACHER, ROLE.PARENT] },
    },
    select: { id: true },
  });
  return rows.map((r) => Number(r.id));
}

/**
 * Everybody who is a parent to this child, from both tables.
 *
 * One answer for every caller. There is no useful "primary" here — a family is
 * whoever is on the record, and a mother listed second is not told less about
 * her own child than the father listed first.
 */
export async function allParentUserIdsForKid(kidId: number): Promise<number[]> {
  const [primary, seconds] = await Promise.all([
    db.kid_parents.findMany({
      where: { kid_id: BigInt(kidId), deleted_at: null },
      select: { parent_user_id: true },
    }),
    db.kid_second_parents.findMany({
      where: {
        kid_id: BigInt(kidId),
        deleted_at: null,
        user_id: { not: null },
      },
      select: { user_id: true },
    }),
  ]);

  return parentAccounts([
    ...primary.map((r) => Number(r.parent_user_id)),
    ...seconds.map((r) => Number(r.user_id)),
  ]);
}

/** Resolve a kid id from a `note_attendee_user_id` (= `kids.user_id`, a string column). */
export async function kidIdByAttendeeUserId(
  userId: number | bigint,
): Promise<number | null> {
  const kid = await db.kids.findFirst({
    where: { user_id: String(userId) },
    select: { id: true },
  });
  return kid ? Number(kid.id) : null;
}

/** A kid's display name (for building notification bodies), or null. */
export async function kidName(kidId: number): Promise<string | null> {
  const kid = await db.kids.findFirst({
    where: { id: BigInt(kidId) },
    select: { name: true },
  });
  return kid?.name ?? null;
}

/** Map of userId → display name (for building notification bodies). */
export async function userNamesByIds(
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

/**
 * The phone numbers these people can be texted on.
 *
 * Only the ones with a number: an SMS to nothing is an error the caller would
 * have to filter out anyway, and silence is the honest answer for somebody the
 * school has no number for.
 */
export async function userPhonesByIds(
  ids: number[],
): Promise<Map<number, string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();

  const rows = await db.users.findMany({
    where: { id: { in: unique.map((id) => BigInt(id)) }, deleted_at: null },
    select: { id: true, phone: true },
  });

  const out = new Map<number, string>();
  for (const row of rows) {
    const digits = (row.phone ?? "").replace(/\D/g, "");
    if (digits.length >= 10) out.set(Number(row.id), row.phone as string);
  }
  return out;
}
