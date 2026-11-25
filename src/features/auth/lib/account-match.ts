/**
 * One person, two accounts — the rule that recognises them.
 *
 * A member of staff whose own child attends the school holds two rows in
 * `users`: one with a staff role and one with `ROLE.PARENT`. `users.role` is a
 * single integer, so there is no third "both" role to give them — two rows is
 * the design, and the switcher (`linked-accounts.service`) is what carries a
 * person between them.
 *
 * Which means two questions have to be answered the same way: *what is this
 * person's other account* (the switch) and *does this person already have one*
 * (the office, filling in a form). They were being answered differently — the
 * switch matched on the phone number while enrolment reused a parent account by
 * email — so a guardian typed in with a different address got a second account
 * nobody could switch into, and often one they could not sign into either.
 * The rule therefore lives here, once, and every caller asks it.
 *
 * The number comes first because it is the only key the school actually signs in
 * with: `send-otp` finds the account by phone, and an account whose number
 * nobody holds can never be opened. The email is a fallback for the family whose
 * number has changed since the first child was enrolled — it still finds their
 * one account instead of opening a second.
 *
 * Deliberately not `server-only`: this is the rule, not the lookup, so a test
 * can read it.
 */
import { ROLE, type Role } from "@/config/constants";

/** Which side of the staff / parent line an account sits on. */
export type AccountSide = "staff" | "parent";

/** Roles that may hold a second account — a child never signs in on their own. */
export const STAFF_ROLES: readonly Role[] = [
  ROLE.TEACHER,
  ROLE.SCHOOL_ADMIN,
  ROLE.CUSTOM,
];

/** Both sides, for the one query every caller makes. */
export const LINKABLE_ROLES: readonly Role[] = [...STAFF_ROLES, ROLE.PARENT];

export function sideOfRole(
  role: number | null | undefined,
): AccountSide | null {
  if (role != null && STAFF_ROLES.includes(role as Role)) return "staff";
  if (role === ROLE.PARENT) return "parent";
  return null;
}

export function otherSide(side: AccountSide): AccountSide {
  return side === "staff" ? "parent" : "staff";
}

/**
 * Digits only, without the country code.
 *
 * The school types numbers in whatever shape it likes and the legacy rows hold
 * every one of those shapes, so `(305) 915-1525`, `3059151525` and
 * `1-305-915-1525` all have to come out as the same key.
 */
export function phoneKey(phone: string | null | undefined): string {
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.length === 11 && digits.startsWith("1")
    ? digits.slice(1)
    : digits;
}

/** Addresses are compared the way addresses are written: case does not count. */
function emailKey(email: string | null | undefined): string {
  return (email ?? "").trim().toLowerCase();
}

/** Anything short of a whole US number cannot identify a person. */
function usable(key: string): boolean {
  return key.length >= 10;
}

/** The little of a `users` row this rule needs. */
export interface AccountCandidate {
  id: number;
  name: string | null;
  role: number | null;
  phone: string | null;
  email: string | null;
}

/** What the school knows about the person in front of it. */
export interface Contact {
  phone?: string | null;
  email?: string | null;
}

/**
 * An account the school already holds for this person, said plainly enough for
 * a form to repeat it: a name and what they are here, and nothing else. No
 * number and no address — a form must not be able to read back contact details
 * it was not already given.
 */
export interface ExistingAccount {
  id: number;
  name: string | null;
  role: number;
  /** "Staff", "Parent" — what the sentence under the field calls them. */
  role_label: string;
  side: AccountSide;
  /** Which key recognised them. */
  matched_on: "phone" | "email";
}

export interface AccountMatch<T extends AccountCandidate = AccountCandidate> {
  account: T;
  /** Which key recognised them — the number, or only the address. */
  matchedOn: "phone" | "email";
}

/**
 * The accounts on one side of the line that belong to this same person.
 *
 * Candidates must already be the active rows; a closed account is nobody's
 * other half. The order is the order a caller should trust: everyone found by
 * their number first, then by their address, and the oldest id within each —
 * which is the account login itself picks when a number carries two.
 */
export function accountsOnSide<T extends AccountCandidate>(
  side: AccountSide,
  contact: Contact,
  candidates: readonly T[],
): AccountMatch<T>[] {
  const wantedPhone = phoneKey(contact.phone);
  const wantedEmail = emailKey(contact.email);
  const byPhone = usable(wantedPhone);

  const matches: AccountMatch<T>[] = [];
  for (const account of candidates) {
    if (sideOfRole(account.role) !== side) continue;
    if (byPhone && phoneKey(account.phone) === wantedPhone) {
      matches.push({ account, matchedOn: "phone" });
      continue;
    }
    if (wantedEmail && emailKey(account.email) === wantedEmail) {
      matches.push({ account, matchedOn: "email" });
    }
  }

  return matches.sort((a, b) => {
    if (a.matchedOn !== b.matchedOn) return a.matchedOn === "phone" ? -1 : 1;
    return a.account.id - b.account.id;
  });
}

/**
 * The sentence shown under the field.
 *
 * A statement of fact about somebody the school already has, in the same words
 * the phone app uses — one record, read the same way on either screen. It never
 * says anything the office did not already type: a name and what they are here,
 * never a number and never an address. And it says what will *not* happen,
 * because the form saves either way and nobody should wonder whether the record
 * they already have has just been rewritten.
 */
export function existingAccountNote(
  account: ExistingAccount | null | undefined,
): string | null {
  if (!account) return null;
  const who = account.name?.trim() || "This person";
  return account.side === "staff"
    ? `${who} already works at the school as ${account.role_label}. Saving this will not change their staff record.`
    : `${who} is already a parent at the school. Saving this will not change their family record.`;
}
