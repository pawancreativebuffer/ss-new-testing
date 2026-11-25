import type { ReactNode } from "react";

import { RouteDrawer } from "@/shared/ui/route-drawer";

/**
 * This route is a panel, however it is reached.
 *
 * Opened from inside the app it is intercepted into the `@modal` slot and
 * slides in over the list. Typed into the address bar, refreshed or opened in a
 * new tab there is no interception — and the same record used to take the whole
 * window instead, which is a different screen for the same thing. This layout
 * puts the page in the same panel for that case; closing it goes back, or to
 * the list when there is nothing to go back to.
 */
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <RouteDrawer fallbackHref="/fundraising/live-events">
      {children}
    </RouteDrawer>
  );
}
