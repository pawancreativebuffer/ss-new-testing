import "server-only";

/**
 * The other account the same person holds.
 *
 * A member of staff can also be a parent at the school their child attends, and
 * the two are separate rows in `users` — different roles, different ids, the
 * same phone number. Login can only ever open one of them (staff wins, see
 * `LOGIN_ROLE_PRIORITY`), which left the parent side unreachable to the very
 * people who need it.
 *
 * A phone number is what ties them together, because that is what the school
 * records for both and what the login itself is built on. Nothing else is
 * accepted: an account is only offered if it shares the caller's number, is
 * still active, and sits on the other side of the staff / parent line.
 *
 * The same pairing also answers a second question — *is the person being added
 * to this form already on the books across that line* — which is what the
 * guardian and staff forms ask before they open a twin of somebody. Both go
 * through `account-match`, so detecting a person and switching into them can
 * never disagree about who they are.
 */
import { ROLE_LABEL, type Role } from "@/config/constants";
import { toAuthUser, type DbUserRow } from "@/server/auth/user";
import { db } from "@/server/db";
import type { AuthUser } from "@/types";

import {
  accountsOnSide,
  LINKABLE_ROLES,
  otherSide,
  sideOfRole,
  type AccountCandidate,
  type AccountSide,
  type Contact,
  type ExistingAccount,
} from "../lib/account-match";

const USER_SELECT = {
  id: true,
  name: true,
  role: true,
  type: true,
  email: true,
  username: true,
  phone: true,
  image: true,
  deleted_at: true,
} as const;

export interface LinkedAccount {
  id: number;
  name: string | null;
  role: number;
  /** "Staff", "Parent" — what the switch button says. */
  role_label: string;
}

/**
 * Every account that could be one half of a pair.
 *
 * The number has to be compared digit by digit, and the rows hold it in half a
 * dozen shapes, so the match cannot be made in SQL — the roles that can pair at
 * all are read and `account-match` decides. The table is small (a school's
 * staff and families) and this runs on a login or a save, never in a list.
 */
async function linkableAccounts(): Promise<AccountCandidate[]> {
  const rows = await db.users.findMany({
    where: { deleted_at: null, role: { in: [...LINKABLE_ROLES] as number[] } },
    select: { id: true, name: true, role: true, phone: true, email: true },
    orderBy: { id: "asc" },
  });
  return rows.map((row) => ({
    id: Number(row.id),
    name: row.name,
    role: row.role,
    phone: row.phone,
    email: row.email,
  }));
}

function describeAccount(
  account: AccountCandidate,
  matchedOn: "phone" | "email",
): ExistingAccount {
  const role = Number(account.role);
  return {
    id: account.id,
    name: account.name,
    role,
    role_label: ROLE_LABEL[role as Role] ?? "Account",
    side: sideOfRole(role) ?? "parent",
    matched_on: matchedOn,
  };
}

/**
 * Every account this person could switch into.
 *
 * Read from the database rather than from the token: the token was signed at
 * login and says nothing about a parent account added since.
 */
export async function linkedAccountsFor(
  userId: number,
): Promise<LinkedAccount[]> {
  const me = await db.users.findFirst({
    where: { id: BigInt(userId), deleted_at: null },
    select: USER_SELECT,
  });
  const mySide = sideOfRole(me?.role);
  // No such account, or a role that does not take a second one — nothing to offer.
  if (!me || !mySide) return [];

  const candidates = await linkableAccounts();
  /* The number only. An address is enough to recognise a family on a form the
     office is filling in, but not to hand somebody a session: the switch asks
     for no code, and what makes that safe is that the number has already been
     proved and both accounts answer to it. */
  return accountsOnSide(
    otherSide(mySide),
    { phone: me.phone },
    candidates.filter((row) => row.id !== userId),
  ).map(({ account, matchedOn }) => {
    const { id, name, role, role_label } = describeAccount(account, matchedOn);
    return { id, name, role, role_label };
  });
}

/**
 * The account to become, or null when the switch is not allowed.
 *
 * Every rule is checked here again from the database — the caller may send any
 * id it likes, and a token is not permission to become somebody else.
 */
export async function accountToSwitchTo(
  currentUserId: number,
  targetUserId: number,
): Promise<AuthUser | null> {
  const allowed = await linkedAccountsFor(currentUserId);
  if (!allowed.some((account) => account.id === targetUserId)) return null;

  const row = await db.users.findFirst({
    where: { id: BigInt(targetUserId), deleted_at: null },
    select: USER_SELECT,
  });
  return row ? toAuthUser(row as DbUserRow) : null;
}

/**
 * The accounts this contact already holds on one side of the line.
 *
 * Both halves of the feature read this. A form asks about the far side, to say
 * "she already works here" before it opens a second record of her; enrolment
 * asks about the parent side, to hang a new child off the account she already
 * signs in with instead of a twin.
 */
export async function accountsOnSideFor(
  side: AccountSide,
  contact: Contact,
): Promise<ExistingAccount[]> {
  if (!contact.phone && !contact.email) return [];
  const candidates = await linkableAccounts();
  return accountsOnSide(side, contact, candidates).map(
    ({ account, matchedOn }) => describeAccount(account, matchedOn),
  );
}

/** The one account to use of those — the oldest, as login takes the oldest. */
export async function accountOnSideFor(
  side: AccountSide,
  contact: Contact,
): Promise<ExistingAccount | null> {
  return (await accountsOnSideFor(side, contact))[0] ?? null;
}

/**
 * Who this person already is on the *other* side of the line.
 *
 * What the forms ask. Adding a guardian, it answers with the staff record; adding
 * a member of staff, with the parent record. It is a statement, never a refusal:
 * the school is told, and then saves whatever it meant to save.
 */
export async function accountAcrossTheLineFrom(
  adding: AccountSide,
  contact: Contact,
): Promise<ExistingAccount | null> {
  return accountOnSideFor(otherSide(adding), contact);
}
