"use client";

/**
 * Auth context provider — foundation placeholder.
 *
 * Exposes the current user + helpers via React context, backed by the Zustand auth
 * store. During the auth migration, hydrate this from an httpOnly-cookie session /
 * `/api/(auth)/me` and replace the stubbed actions. No real auth logic yet.
 */
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";

import { canAccessTier, type AccessTier } from "@/config/permissions";
import { useAuthStore } from "@/stores/auth-store";
import { currentLevelsAction } from "@/features/roles/actions";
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
  levels: initialLevels = null,
  roleName = null,
}: {
  children: ReactNode;
  initialUser?: AuthUser | null;
  isPartTimeTeacher?: boolean;
  levels?: Record<string, AccessLevel> | null;
  roleName?: string | null;
}) {
  const user = useAuthStore((s) => s.user) ?? initialUser;
  /* The layout's levels are from the last full page load; a role changed
     since then is asked for again on each page change, and whenever the
     server turns something down. */
  const [levels, setLevels] = useState(initialLevels);
  const router = useRouter();
  const pathname = usePathname();
  const isWritten = initialLevels !== null;

  /* A fresh page from the server brings its own levels. */
  const [seed, setSeed] = useState(initialLevels);
  if (seed !== initialLevels) {
    setSeed(initialLevels);
    setLevels(initialLevels);
  }

  const levelsRef = useRef(levels);
  useEffect(() => {
    levelsRef.current = levels;
  }, [levels]);

  const refreshLevels = useCallback(() => {
    if (!isWritten) return;
    currentLevelsAction()
      .then((fresh) => {
        if (!fresh) return;
        if (JSON.stringify(fresh) === JSON.stringify(levelsRef.current)) return;
        levelsRef.current = fresh;
        setLevels(fresh);
        /* The page itself was drawn for the old levels — what the server
           sends and the guards on the page — so it is drawn again. */
        router.refresh();
      })
      .catch(() => {});
  }, [isWritten, router]);

  useEffect(() => {
    refreshLevels();
  }, [pathname, refreshLevels]);

  /* Every refusal on the web reaches the person as an error toast, so an
     error is the moment to ask whether the role changed. One small read per
     error, and only for a written role. */
  useEffect(() => {
    if (!isWritten) return;
    const original = toast.error;
    toast.error = ((...args: Parameters<typeof original>) => {
      refreshLevels();
      return original(...args);
    }) as typeof original;
    return () => {
      toast.error = original;
    };
  }, [isWritten, refreshLevels]);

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
