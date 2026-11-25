"use client";

/**
 * Auth context provider — foundation placeholder.
 *
 * Exposes the current user + helpers via React context, backed by the Zustand auth
 * store. During the auth migration, hydrate this from an httpOnly-cookie session /
 * `/api/(auth)/me` and replace the stubbed actions. No real auth logic yet.
 */
import { createContext, use, useMemo, type ReactNode } from "react";

import { canAccessTier, type AccessTier } from "@/config/permissions";
import { useAuthStore } from "@/stores/auth-store";
import { reaches, type AccessLevel } from "@/features/roles/modules";
import type { AuthUser } from "@/types";

interface AuthContextValue {
  user: AuthUser | null;
  isAuthenticated: boolean;
  can: (tier: AccessTier) => boolean;
  /** True when the current user is a part-time Teacher (legacy `isPartTimeTeacher()`). */
  isPartTimeTeacher: boolean;
  /**
   * A written role's level per module — set for staff under a role from the
   * Roles page, null for the built-in roles, whose menu still follows their
   * account type.
   */
  levels: Record<string, AccessLevel> | null;
  /** The written role's name, for the header; null for the built-in roles. */
  roleName: string | null;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({
  children,
  initialUser = null,
  isPartTimeTeacher = false,
  levels = null,
  roleName = null,
}: {
  children: ReactNode;
  initialUser?: AuthUser | null;
  isPartTimeTeacher?: boolean;
  levels?: Record<string, AccessLevel> | null;
  roleName?: string | null;
}) {
  const user = useAuthStore((s) => s.user) ?? initialUser;

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: !!user,
      can: (tier) => canAccessTier(user?.role, tier),
      isPartTimeTeacher,
      levels,
      roleName,
    }),
    [user, isPartTimeTeacher, levels, roleName],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}

/** Access the current auth context. Throws if used outside the provider. */
export function useAuth() {
  const ctx = use(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within <AuthProvider>");
  return ctx;
}

/**
 * Whether a written role reaches `needed` on `module` — for showing a button.
 *
 * `null` for the built-in roles: their screens keep deciding as they always
 * have, so a caller writes `useCan(...) ?? <the old rule>`.
 */
export function useCan(module: string, needed: AccessLevel): boolean | null {
  const { levels } = useAuth();
  if (!levels) return null;
  return reaches(levels[module] ?? "none", needed);
}
