import "server-only";

/**
 * Session management — custom JWT in an httpOnly cookie (web) + Bearer token (mobile API).
 *
 * Next.js 16 request APIs (`cookies`) are async-only. The web session stores the signed
 * JWT in an httpOnly cookie; the mobile API passes the same kind of token as a Bearer
 * header (minted with `tokenUse: "api"` and a longer lifetime).
 */
import { cache } from "react";
import { cookies } from "next/headers";

import { ROLE } from "@/config/constants";
import { activeUserRole } from "@/server/repositories/users.repository";
import type { AuthUser } from "@/types";

import {
  REMEMBER_ME_MAX_AGE_SECONDS,
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  signToken,
  verifyToken,
} from "./jwt";
import { claimsFromUser, userFromClaims } from "./user";

export { SESSION_COOKIE };

/** Create a web session: sign a session token and set the httpOnly cookie. */
export async function createSession(
  user: AuthUser,
  /** "Keep me signed in" — sixty days instead of a working day. */
  remember = false,
): Promise<void> {
  const maxAge = remember
    ? REMEMBER_ME_MAX_AGE_SECONDS
    : SESSION_MAX_AGE_SECONDS;
  const token = await signToken(claimsFromUser(user), "session", maxAge);
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    // The cookie and the token inside it expire together; a cookie that
    // outlived its token would leave somebody looking signed in and refused.
    maxAge,
  });
}

/** Mint a long-lived Bearer access token for the mobile API. */
export async function mintApiToken(
  user: AuthUser,
  /** "Keep me signed in" — sixty days, the same as the browser gets. */
  remember = false,
): Promise<string> {
  return signToken(
    claimsFromUser(user),
    "api",
    remember ? REMEMBER_ME_MAX_AGE_SECONDS : SESSION_MAX_AGE_SECONDS,
  );
}

/** Clear the web session cookie (logout). */
export async function destroySession(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE);
}

/*
 * Whether a signed token still describes the account.
 *
 * A token carries the role it was signed with, and lasts a working day on the
 * web and up to sixty days in the app. Changing somebody's role on the Roles
 * or Staff page must reach them now, not when the token runs out, so the role
 * on file is read on every request and a token that no longer matches it — or
 * whose account is gone — is not honoured. They sign in again and get a token
 * that says what they are. One primary-key read, once per request.
 */
const roleOnFile = cache(async (id: number) => activeUserRole(id));

async function stillMatches(user: AuthUser): Promise<boolean> {
  const row = await roleOnFile(user.id);
  return row !== null && row.role === user.role;
}

/** Current user from the session cookie, or null. */
export async function getCurrentUser(): Promise<AuthUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const claims = await verifyToken(token);
  if (!claims || claims.tokenUse !== "session") return null;
  const user = userFromClaims(claims);
  return (await stillMatches(user)) ? user : null;
}

/** Guard for server components / route handlers — throws if unauthenticated. */
export async function requireUser(): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) throw new Error("UNAUTHENTICATED");
  return user;
}

/**
 * Resolve a user from an API request's `Authorization: Bearer <token>` header.
 *
 * The token alone is not enough. It is valid for thirty days and carries the
 * user's identity inside it, so a member of staff deleted this morning would go
 * on using the app until the token expired. The account is checked against the
 * database on every call for that reason.
 */
export async function getBearerUser(
  request: Request,
  /** Let staff under a written role through — for a route that asks their level. */
  options: { writtenRole?: boolean } = {},
): Promise<AuthUser | null> {
  const header = request.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) return null;
  const token = header.slice("Bearer ".length).trim();
  if (!token) return null;
  const claims = await verifyToken(token);
  if (!claims || claims.tokenUse !== "api") return null;
  const user = userFromClaims(claims);
  /*
   * Staff under a written role are let in only where a route asks for them.
   *
   * The app's API was written for the built-in roles, and many routes read
   * "not a teacher, not a parent" as the office. So a written role's token is
   * refused here, at the one door every API route passes, unless the route has
   * been taught the role and checks its level itself (`authorizeSchoolApi`
   * with a module, or `writtenRole` here). A route not yet taught stays shut.
   */
  if (user.role === ROLE.CUSTOM && !options.writtenRole) return null;
  return (await stillMatches(user)) ? user : null;
}
