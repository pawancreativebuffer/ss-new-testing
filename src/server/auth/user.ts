import "server-only";

/**
 * Mappers between the legacy `users` row, the public `AuthUser`, and JWT claims.
 * Centralizes the BigInt→number conversion (legacy `users.id` is UnsignedBigInt).
 */
import type { Role } from "@/config/constants";
import type { AuthUser } from "@/types";

import type { SessionClaims } from "./jwt";

/** Subset of the `users` row needed for auth (structural — avoids generated-type coupling). */
export interface DbUserRow {
  id: bigint;
  name: string;
  role: number | null;
  type: string;
  email: string | null;
  username: string | null;
  phone: string | null;
  image: string | null;
  deleted_at: Date | null;
}

export function toAuthUser(row: DbUserRow): AuthUser {
  return {
    id: Number(row.id),
    name: row.name,
    email: row.email,
    username: row.username,
    phone: row.phone,
    role: (row.role ?? null) as Role | null,
    type: row.type,
    image: row.image,
  };
}

/** Build the JWT claim set from a user (excludes `tokenUse`, set by the signer). */
export function claimsFromUser(
  user: AuthUser,
): Omit<SessionClaims, "tokenUse"> {
  return {
    sub: String(user.id),
    role: user.role,
    type: user.type ?? "user",
    name: user.name,
    email: user.email,
    username: user.username,
  };
}

/** Reconstruct a lightweight AuthUser from verified claims (no DB round-trip). */
export function userFromClaims(claims: SessionClaims): AuthUser {
  return {
    id: Number(claims.sub),
    name: claims.name,
    email: claims.email,
    username: claims.username,
    phone: null,
    role: claims.role,
    type: claims.type,
    image: null,
  };
}
