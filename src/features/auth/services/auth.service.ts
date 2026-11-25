import "server-only";

/**
 * Credential authentication + per-surface authorization.
 *
 * Ports the legacy login controllers (CLAUDE.md §5):
 * - school-admin→ role ∈ {2,5,8}
 * - user        → role === 4 (frontend user)
 * - api (mobile)→ role ∈ {2,3,5,7}; parents (7) must use username, not email
 *
 * Expected failures return a typed {@link AuthResult} rather than throwing.
 */
import { ROLE, type Role } from "@/config/constants";
import { verifyPassword } from "@/server/auth/password";
import { toAuthUser, type DbUserRow } from "@/server/auth/user";
import { db } from "@/server/db";

import type { AuthResult, LoginSurface } from "../types";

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

/** Roles permitted to authenticate on each surface. `null` ⇒ gated by `type` instead. */
const SURFACE_ROLES: Record<LoginSurface, readonly Role[] | null> = {
  /* Custom: staff under a written role, on the web and in the app. */
  "school-admin": [ROLE.TEACHER, ROLE.SCHOOL_ADMIN, ROLE.CUSTOM],
  user: [ROLE.FRONTEND_USER],
  api: [ROLE.TEACHER, ROLE.KID, ROLE.SCHOOL_ADMIN, ROLE.PARENT, ROLE.CUSTOM],
};

function passesSurfaceGate(
  row: { role: number | null; type: string },
  surface: LoginSurface,
): boolean {
  const allowed = SURFACE_ROLES[surface];
  return (
    allowed != null && row.role != null && allowed.includes(row.role as Role)
  );
}

/** Look up an active (non-soft-deleted) user by email or username. */
async function findByIdentifier(identifier: string) {
  return db.users.findFirst({
    where: {
      deleted_at: null,
      OR: [{ email: identifier }, { username: identifier }],
    },
    select: { ...USER_SELECT, password: true },
    orderBy: { id: "asc" },
  });
}

export async function authenticate(input: {
  identifier: string;
  password: string;
  surface: LoginSurface;
}): Promise<AuthResult> {
  const { identifier, password, surface } = input;

  const row = await findByIdentifier(identifier);
  if (!row) {
    return {
      ok: false,
      code: "INVALID_CREDENTIALS",
      message: "That username or password is not right. Please try again.",
    };
  }

  // Parents must log into the mobile API with their username, not email (legacy rule).
  if (
    surface === "api" &&
    row.role === ROLE.PARENT &&
    identifier.includes("@") &&
    identifier === row.email
  ) {
    return {
      ok: false,
      code: "FORBIDDEN_ROLE",
      message: "Please log in with your username and password.",
    };
  }

  const valid = await verifyPassword(password, row.password);
  if (!valid) {
    return {
      ok: false,
      code: "INVALID_CREDENTIALS",
      message: "That username or password is not right. Please try again.",
    };
  }

  if (!passesSurfaceGate(row, surface)) {
    return {
      ok: false,
      code: "FORBIDDEN_ROLE",
      message:
        "This account does not have access to this area. Please check with the school office.",
    };
  }

  return { ok: true, user: toAuthUser(row as DbUserRow) };
}

/**
 * Which account wins when one phone number belongs to several users.
 *
 * Families share a phone: a parent's number is also stored on each of their
 * children's records. Picking the lowest id logged the parent in **as their own
 * child** — the child rows are older, so they always won. A child never logs in
 * on their own, so that role goes last; staff accounts come first because a
 * teacher who is also a parent opens the app to do their job.
 */
const LOGIN_ROLE_PRIORITY: readonly Role[] = [
  ROLE.SCHOOL_ADMIN,
  ROLE.TEACHER,
  ROLE.CUSTOM,
  ROLE.PARENT,
  ROLE.KID,
];

/** Find an active user by phone restricted to the given roles (for OTP login). */
export async function findUserByPhone(
  phone: string,
  allowedRoles: readonly Role[],
): Promise<DbUserRow | null> {
  const rows = await db.users.findMany({
    where: {
      deleted_at: null,
      phone,
      role: { in: allowedRoles as number[] },
    },
    select: USER_SELECT,
    orderBy: { id: "asc" },
  });
  if (rows.length === 0) return null;

  const rank = (role: number | null) => {
    const i = LOGIN_ROLE_PRIORITY.indexOf(role as Role);
    // An unknown role sorts last — it is never chosen deliberately.
    return i === -1 ? LOGIN_ROLE_PRIORITY.length : i;
  };
  // Two accounts with the same role: take the older one. That is the real
  // account; the newer is usually a duplicate created by mistake.
  const best = rows.reduce((a, b) => (rank(a.role) <= rank(b.role) ? a : b));
  return best as DbUserRow | null;
}
