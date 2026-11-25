import { DashboardShell } from "@/components/layout/dashboard-shell";

/**
 * School-management portal layout (roles 1,2,5 — CLAUDE.md §5).
 * Auth/role enforcement is handled in `src/proxy.ts` + server session (added during
 * the auth migration). This layout only provides the visual shell.
 *
 * `modal` is the slot intercepted routes render into: opening a record from a
 * list slides it in beside the list instead of replacing it (see `RouteDrawer`).
 */
export default function SchoolAdminLayout({
  children,
  modal,
}: LayoutProps<"/">) {
  return (
    <DashboardShell>
      {children}
      {modal}
    </DashboardShell>
  );
}
