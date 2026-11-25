/**
 * JWT signing/verification (jose, HS256). One signer powers two token uses:
 * - `session` — short-lived, stored in an httpOnly cookie for the web app.
 * - `api` — longer-lived Bearer token for the mobile API (Passport-equivalent).
 *
 * jose runs on both the Node and Edge runtimes, so the same verify path is reused by
 * `proxy.ts`, server components, route handlers, and server actions.
 */
import { jwtVerify, SignJWT } from "jose";

import type { Role } from "@/config/constants";

/** Name of the httpOnly cookie holding the web session JWT. */
export const SESSION_COOKIE = "ss_session";

export type TokenUse = "session" | "api";

export interface SessionClaims {
  /** User id (stringified BigInt) — JWT `sub`. */
  sub: string;
  role: Role | null;
  type: string;
  name: string;
  email: string | null;
  username: string | null;
  tokenUse: TokenUse;
}

/** Web session lifetime — mirrors the legacy `SESSION_LIFETIME=540` minutes. */
export const SESSION_MAX_AGE_SECONDS = 540 * 60;
/** Mobile API token lifetime (30 days). */
export const API_TOKEN_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

/**
 * How long "Keep me signed in" lasts, on the app and in the browser alike.
 *
 * Sixty days means sixty days: the person is not asked for anything in that
 * time — no phone number, no code — and on the sixty-first they are signed out
 * wherever they are. It is one number for both, because a school admin who
 * ticks the box on their phone and again on the office computer has been told
 * the same thing twice and should get the same answer.
 *
 * Left unticked, a sign-in lasts a working day (`SESSION_MAX_AGE_SECONDS`),
 * which is the whole point of the box: it is the difference between being
 * remembered and not, rather than between one long time and a longer one.
 */
export const REMEMBER_ME_MAX_AGE_SECONDS = 60 * 24 * 60 * 60;

function getSecret(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    throw new Error("AUTH_SECRET is not set. Add it to .env.local.");
  }
  return new TextEncoder().encode(secret);
}

export async function signToken(
  claims: Omit<SessionClaims, "tokenUse">,
  tokenUse: TokenUse,
  /** Overrides the default lifetime — "Keep me signed in" passes sixty days. */
  maxAgeSeconds?: number,
): Promise<string> {
  const maxAge =
    maxAgeSeconds ??
    (tokenUse === "api" ? API_TOKEN_MAX_AGE_SECONDS : SESSION_MAX_AGE_SECONDS);

  return new SignJWT({ ...claims, tokenUse })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(claims.sub)
    .setIssuedAt()
    .setExpirationTime(`${maxAge}s`)
    .sign(getSecret());
}

/** Verify a token and return its claims, or null if invalid/expired. */
export async function verifyToken(
  token: string,
): Promise<SessionClaims | null> {
  try {
    const { payload } = await jwtVerify(token, getSecret());
    return payload as unknown as SessionClaims;
  } catch {
    return null;
  }
}
