"use client";

/**
 * The pages of a section, beside the page's own title.
 *
 * The sidebar names a section — Student Management, Records & Storage — and the
 * pages inside it are these tabs. It is the shape the phone app uses, and it
 * carries the same property that matters most: each tab is its own route, so
 * only the tab being looked at fetches anything. Opening Students does not also
 * load the families, the attendance and the assessments.
 *
 * A tab stays lit for everything underneath it, so a student's own page still
 * shows Students as the tab you are in.
 */
import { useMemo } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import {
  filterNavForAccess,
  SCHOOL_ADMIN_NAV,
  type NavChild,
} from "@/components/layout/nav-config";

/** True when `pathname` is the tab's page or something inside it. */
function isUnder(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SectionTabs() {
  const pathname = usePathname();
  const { user, isPartTimeTeacher, levels } = useAuth();

  const section = useMemo(() => {
    const items = filterNavForAccess(SCHOOL_ADMIN_NAV, {
      role: user?.role ?? null,
      isPartTimeTeacher,
      levels,
    }).flatMap((group) => group.items);

    /*
     * The section is found from the page, not the other way round.
     *
     * Longest match wins: `/rooms/history` belongs to Rooms, and a bare prefix
     * check would otherwise hand it to whichever tab happened to come first.
     */
    let best: { label: string; tabs: NavChild[]; length: number } | null = null;
    for (const item of items) {
      for (const tab of item.tabs ?? []) {
        if (!tab.href || !isUnder(pathname, tab.href)) continue;
        if (!best || tab.href.length > best.length) {
          best = {
            label: item.label,
            tabs: item.tabs ?? [],
            length: tab.href.length,
          };
        }
      }
    }
    return best;
  }, [pathname, user?.role, isPartTimeTeacher, levels]);

  // A page that belongs to no section — the dashboard, Jobs, Fundraising — has
  // nothing to show here.
  if (!section || section.tabs.length < 2) return null;

  /* The tab the page actually belongs to: the longest href it sits under. */
  const activeHref = section.tabs.reduce<string | null>((best, tab) => {
    if (!tab.href || !isUnder(pathname, tab.href)) return best;
    return best && best.length >= tab.href.length ? best : tab.href;
  }, null);

  return (
    <nav
      aria-label={`${section.label} pages`}
      /* The pages of this section, on the right of the page's own heading —
         one band across the top holding what the page is and where else you can
         go inside it. */
      className="flex flex-wrap items-center gap-1.5"
    >
      {section.tabs.map((tab) => {
        if (!tab.href) return null;
        /* Only the most specific tab lights up. `/goal-assessment/week` is
           under `/goal-assessment` too, so a plain prefix check lit Weekly
           Sheet and Assessments at the same time. */
        const active = tab.href === activeHref;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            prefetch={false}
            aria-current={active ? "page" : undefined}
            className={cn(
              /* The product's one corner, and every tab the same size whether
                 it is the one you are on or not, so the row does not shift as
                 you move along it. */
              "rounded-control border px-3.5 py-1.5 text-sm font-semibold transition-colors",
              active
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
