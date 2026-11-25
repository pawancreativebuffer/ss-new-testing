import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { buildMetadata } from "@/lib/metadata";
import { getCurrentUser } from "@/server/auth/session";
import { RolesView } from "@/features/roles";

export const metadata: Metadata = buildMetadata({
  title: "Roles Management",
  path: ROUTES.schoolAdmin.roles,
  noIndex: true,
});

/**
 * Roles Management — who may do what, once roles are more than five numbers.
 *
 * Today a role is a column on `users` and the rules live in code. The phone app
 * carries this screen unfinished for the same reason the portal now does: the
 * shape of it has to be agreed before anything is built on top of it.
 */
export default async function RolesPage() {
  const user = await getCurrentUser();
  if (!user) redirect(ROUTES.auth.login);
  /* The office — or a written role, which the proxy has already let in on its
     level for Roles. */
  if (user.role !== ROLE.SCHOOL_ADMIN && user.role !== ROLE.CUSTOM) {
    redirect(ROUTES.schoolAdmin.dashboard);
  }

  return <RolesView />;
}
