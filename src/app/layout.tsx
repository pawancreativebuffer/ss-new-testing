import type { Metadata, Viewport } from "next";

import { ROLE } from "@/config/constants";
import { fontHeading, fontMono, fontSans } from "@/config/fonts";
import { siteConfig } from "@/config/site";
import { baseMetadata } from "@/lib/metadata";
import { cn } from "@/lib/utils";
import { resolveIsPartTimeTeacher } from "@/server/auth/access";
import { getCurrentUser } from "@/server/auth/session";
import { levelsFor } from "@/server/rbac/access";
import { AppProviders } from "@/providers/app-providers";
import { staffRoleOf } from "@/features/roles/services/roles.service";

import "./globals.css";

export const metadata: Metadata = baseMetadata;

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: siteConfig.themeColor },
  ],
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // Seed the client auth context from the session cookie.
  const user = await getCurrentUser();
  const isPartTimeTeacher = await resolveIsPartTimeTeacher(user);
  /* Staff under a written role see the menu their role opens. */
  const levels = user?.role === ROLE.CUSTOM ? await levelsFor(user) : null;
  const roleName =
    user?.role === ROLE.CUSTOM
      ? ((await staffRoleOf(user.id))?.name ?? null)
      : null;

  return (
    <html lang="en">
      <body
        className={cn(
          fontSans.variable,
          fontHeading.variable,
          fontMono.variable,
          "min-h-svh bg-background font-sans text-foreground antialiased",
        )}
      >
        <AppProviders
          initialUser={user}
          isPartTimeTeacher={isPartTimeTeacher}
          levels={levels}
          roleName={roleName}
        >
          {children}
        </AppProviders>
      </body>
    </html>
  );
}
