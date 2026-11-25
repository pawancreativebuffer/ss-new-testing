import type { AuthUser } from "@/types";

/**
 * Which login surface a credential check is for. Each enforces a different role/type
 * gate, mirroring the legacy login controllers (CLAUDE.md §5).
 */
export type LoginSurface = "school-admin" | "user" | "api";

export type AuthErrorCode =
  | "INVALID_CREDENTIALS"
  | "FORBIDDEN_ROLE"
  | "ACCOUNT_DISABLED"
  | "USER_NOT_FOUND"
  | "OTP_COOLDOWN"
  | "OTP_INVALID"
  | "OTP_SEND_FAILED"
  | "NOT_CONFIGURED";

/** Discriminated result returned by auth services (never throws for expected failures). */
export type AuthResult =
  | { ok: true; user: AuthUser }
  | { ok: false; code: AuthErrorCode; message: string };

export const roleName = (role: number | null): string => {
  const names: Record<number, string> = {
    1: "Admin",
    2: "Staff",
    3: "Kid",
    4: "Frontend User",
    5: "School Admin",
    6: "Fundraising",
    7: "Parent",
    /* Staff under a role written on the Roles page — the same word the
       portal uses. */
    8: "Custom role",
  };
  return role != null ? (names[role] ?? "Unknown") : "Unknown";
};
