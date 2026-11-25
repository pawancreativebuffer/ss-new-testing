/**
 * Permission / access-control definitions.
 *
 * The legacy app gates almost entirely on the integer `role` (CLAUDE.md §5) via four
 * custom middleware. This file models those gates declaratively so both the routing
 * layer (`proxy.ts`) and UI can share one source of truth.
 *
 * NOTE: this is the foundation contract only — wire it to a real session in the auth
 * feature later. No business logic here yet.
 */
import { ROLE, SCHOOL_PORTAL_ROLES, type Role } from "@/config/constants";

/** Logical app tiers a user can be authorized for. */
export type AccessTier = "school-admin" | "user" | "public";

/** Which roles may enter each tier (ports the legacy middleware rules). */
export const TIER_ROLES: Record<
  Exclude<AccessTier, "public">,
  readonly Role[]
> = {
  "school-admin": SCHOOL_PORTAL_ROLES,
  user: [ROLE.FRONTEND_USER],
};

/** Returns true if `role` may access the given tier. */
export function canAccessTier(role: Role | null | undefined, tier: AccessTier) {
  if (tier === "public") return true;
  if (role == null) return false;
  return TIER_ROLES[tier].includes(role);
}

/**
 * Fine-grained permission slugs. Reserved for future spatie-style permissions
 * (the legacy app has the tables but does not actively use them — CLAUDE.md §5).
 */
export const PERMISSIONS = {
  STUDENTS_READ: "students.read",
  STUDENTS_WRITE: "students.write",
  ATTENDANCE_MARK: "attendance.mark",
  INCIDENTS_APPROVE: "incidents.approve",
  PAYROLL_MANAGE: "payroll.manage",
  FUNDRAISING_MANAGE: "fundraising.manage",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];
