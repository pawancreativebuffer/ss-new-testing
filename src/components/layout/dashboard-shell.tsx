import type { ReactNode } from "react";

import { AppBreadcrumbs } from "@/components/layout/app-breadcrumbs";
import { AppHeader } from "@/components/layout/app-header";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { LiveAlerts } from "@/features/notifications/components/live-alerts";

/**
 * Portal layout shell: a fixed full-height sidebar on the left with its own scroll,
 * plus a header and an independently scrollable content region (each module scrolls
 * within `main`, sidebar + header stay put). Scrollbars are hidden via `scrollbar-hide`.
 * A page runs the full width of the window.
 *
 * The section's tabs are part of the page's own heading band (`PageHeader`) —
 * the title on the left, the section's other pages on the right.
 */
export function DashboardShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-svh overflow-hidden">
      {/* New notifications and messages, raised top-right as they arrive. */}
      <LiveAlerts />
      <AppSidebar />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <AppHeader breadcrumbs={<AppBreadcrumbs />} />
        {/*
          A quiet page.

          The canvas was cream with four coloured orbs bleeding in from the
          corners — warmth borrowed from the phone, where a screen is a hand's
          width. Across 1600px it turned every white card grey-pink and left the
          screen looking stained. Plain light grey, and the cards are what the
          eye sees.
        */}
        {/*
          The page fills the window.

          Content used to be held to 1600px and centred, which on a wide screen
          left a band of empty canvas down both sides — and the heading band,
          the white strip carrying the page's title and its tabs, stopped short
          of the edges with it while the header above ran the whole way. Every
          page runs edge to edge now; the padding here is the only margin.
        */}
        <main className="scrollbar-hide flex-1 overflow-y-auto bg-canvas p-4 sm:p-5">
          {children}
        </main>
      </div>
    </div>
  );
}
