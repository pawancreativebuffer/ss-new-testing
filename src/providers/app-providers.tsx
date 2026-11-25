"use client";

/**
 * Single composition point for all client-side providers, mounted once in the root
 * layout. Order: Query → Auth → Tooltip, with the global Toaster last.
 * The app uses a single (light) theme — no theme switching.
 */
import type { ReactNode } from "react";

import { AuthProvider } from "@/providers/auth-provider";
import { QueryProvider } from "@/providers/query-provider";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { AccessLevel } from "@/features/roles/modules";
import type { AuthUser } from "@/types";

export function AppProviders({
  children,
  initialUser = null,
  isPartTimeTeacher = false,
  levels = null,
  roleName = null,
}: {
  children: ReactNode;
  initialUser?: AuthUser | null;
  isPartTimeTeacher?: boolean;
  /** A written role's level per module; null for the built-in roles. */
  levels?: Record<string, AccessLevel> | null;
  /** The written role's name, shown under the person's name. */
  roleName?: string | null;
}) {
  return (
    <QueryProvider>
      <AuthProvider
        initialUser={initialUser}
        isPartTimeTeacher={isPartTimeTeacher}
        levels={levels}
        roleName={roleName}
      >
        <TooltipProvider delay={200}>{children}</TooltipProvider>
        {/* Bottom right, because top right is where the work is: the
            notification bell, the account menu, a page header's actions and an
            open panel's own actions all live up there, and a toast landed on
            top of them — over the very button the message was about. */}
        <Toaster richColors closeButton position="bottom-right" />
        {/* Its own corner for what arrived — see `LiveAlerts`. */}
        {/* The school's red, so an arrival stands out from the white page
            behind it — the "Saved" toasts below stay plain. */}
        <Toaster
          id="alerts"
          closeButton
          position="top-right"
          visibleToasts={3}
          toastOptions={{
            classNames: {
              toast:
                "cn-toast !bg-primary !text-primary-foreground !border-primary shadow-lg",
              description: "!text-primary-foreground/90",
              actionButton:
                "!bg-primary-foreground !text-primary !font-semibold",
              closeButton:
                "!bg-primary !text-primary-foreground !border-primary-foreground",
            },
          }}
        />
      </AuthProvider>
    </QueryProvider>
  );
}
