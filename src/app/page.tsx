import { redirect } from "next/navigation";

import { ROUTES } from "@/config/routes";

/**
 * Application root. The portal lives at the root, so "home" is the dashboard — visiting `/`
 * forwards there (the proxy then routes unauthenticated users on to `/login`).
 */
export default function HomePage() {
  redirect(ROUTES.schoolAdmin.dashboard);
}
