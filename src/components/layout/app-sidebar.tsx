"use client";

/**
 * Portal sidebar — grouped navigation from `nav-config`, with three render modes:
 *  • expanded desktop rail (w-64),
 *  • collapsed icon rail (w-14, tooltips via title),
 *  • mobile drawer body (via <SidebarNav/> embedded in the header Sheet).
 * Highlights the active route; collapsible parents (e.g. Messages → Parent/Staff).
 * Collapse state is driven by the UI store.
 *
 * Nav items are filtered by the current user's role (and part-time-teacher status)
 * so each role sees exactly the legacy sidebar (CLAUDE.md §5) — see `filterNavForAccess`.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";

import { ROUTES } from "@/config/routes";
import { cn } from "@/lib/utils";
import { useHydrated } from "@/hooks/use-hydrated";
import { useUiStore } from "@/stores/ui-store";
import { useAuth } from "@/providers/auth-provider";
import { Logo } from "@/components/layout/logo";
import {
  filterNavForAccess,
  SCHOOL_ADMIN_NAV,
  type NavChild,
  type NavItem,
} from "@/components/layout/nav-config";

/*
 * One colour in the sidebar: the row you are on.
 *
 * Thirteen sections in thirteen colours turned the rail into a paint chart —
 * every row shouted equally, which is the same as none of them shouting. Grey
 * tiles, near-black icons and labels; the brand red is spent on the single row
 * that says where you are.
 */

export function AppSidebar() {
  const hydrated = useHydrated();
  const collapsed = useUiStore((s) => s.sidebarCollapsed);
  const setCollapsed = useUiStore((s) => s.setSidebarCollapsed);
  const applyViewportDefault = useUiStore((s) => s.applyViewportDefault);

  /*
   * A tablet opens on the rail; a laptop opens on the full sidebar.
   *
   * The rail is 256px wide and from 768px it was simply pinned open: on a
   * portrait iPad that left ~500px for the page itself, and nothing ever
   * collapsed it, so the state a new device started in was the unusable one.
   * Only a default — the moment somebody sets it themselves, their answer is
   * kept at every width.
   */
  useEffect(() => {
    const tablet = window.matchMedia(
      "(min-width: 768px) and (max-width: 1023px)",
    );
    const sync = () => applyViewportDefault(tablet.matches);
    sync();
    tablet.addEventListener("change", sync);
    return () => tablet.removeEventListener("change", sync);
  }, [applyViewportDefault]);

  // Match the server render (expanded) until hydration to avoid layout fl/jump.
  const isRail = hydrated && collapsed;

  return (
    <aside
      className={cn(
        "hidden shrink-0 border-r bg-sidebar text-sidebar-foreground transition-[width] duration-200 md:flex md:flex-col",
        isRail ? "w-14" : "w-64",
      )}
    >
      {/* The mark, centred and given room — it is the first thing on the
          screen and was sitting small in the corner. */}
      <div
        className={cn(
          "flex h-16 items-center justify-center border-b",
          isRail ? "px-2" : "px-4",
        )}
      >
        <Link href={ROUTES.schoolAdmin.dashboard} aria-label="Go to dashboard">
          <Logo size={isRail ? "sm" : "lg"} showText={!isRail} />
        </Link>
      </div>

      <SidebarNav collapsed={isRail} onExpand={() => setCollapsed(false)} />
      <SidebarFooter collapsed={isRail} />
    </aside>
  );
}

/**
 * The grouped nav body — reused by the desktop rail and the mobile drawer.
 * `collapsed` renders an icon-only rail; `onNavigate` fires after a leaf click
 * (used to close the mobile drawer).
 */
export function SidebarNav({
  collapsed = false,
  onNavigate,
  onExpand,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
  onExpand?: () => void;
}) {
  const pathname = usePathname();
  const { user, isPartTimeTeacher, levels } = useAuth();

  // Filter the nav to the legacy per-role sidebar (CLAUDE.md §5).
  const nav = useMemo(
    () =>
      filterNavForAccess(SCHOOL_ADMIN_NAV, {
        role: user?.role ?? null,
        isPartTimeTeacher,
        levels,
      }),
    [user?.role, isPartTimeTeacher, levels],
  );

  /*
   * The school's work first, the web's own work under a heading of its own.
   *
   * Seven captions over thirteen links was more words than links, so the first
   * group carries no caption at all — it is simply the app's order. Fundraising,
   * hiring and the log are opened a few times a term and sit below, named, so
   * they are reachable without standing between the daily screens.
   */
  return (
    <nav
      className={cn(
        "scrollbar-hide flex-1 space-y-0.5 overflow-y-auto py-3",
        collapsed ? "px-2" : "px-3",
      )}
    >
      {nav.map((group, index) => (
        <div key={group.label} className={index === 0 ? "" : "pt-4"}>
          {index > 0 && !collapsed ? (
            <p className="px-2 pb-1.5 text-[12px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
              {group.label}
            </p>
          ) : null}
          {index > 0 && collapsed ? (
            <div className="mx-2 mb-2 border-t border-sidebar-border" />
          ) : null}
          <div className="space-y-0.5">
            {group.items.map((item) => (
              <SidebarItem
                key={item.href ?? item.label}
                item={item}
                pathname={pathname}
                collapsed={collapsed}
                onNavigate={onNavigate}
                onExpand={onExpand}
              />
            ))}
          </div>
        </div>
      ))}
    </nav>
  );
}

/*
 * One row, one shape.
 *
 * A section is an icon tile in its own colour with the name beside it — the
 * shape the phone's drawer uses. The active row is a tint of the brand behind
 * the whole row rather than a solid pill: with thirteen rows a solid one
 * shouted over everything else on the screen.
 */
const linkClass = (active: boolean) =>
  cn(
    /* Thirteen rows have to fit above the fold, so a row is 40px: a 26px tile
       with 7px of air on every side of it. The same air at the sides as above,
       which is plainly visible once a row is filled in red. */
    "group flex items-center gap-2.5 rounded-control p-[7px] text-[14px] transition-colors",
    active
      ? "bg-primary font-semibold text-primary-foreground"
      : "font-medium text-sidebar-foreground hover:bg-muted/40",
  );

/** A sub-row: a tab of the section above it, indented under its icon. */
const childClass = (active: boolean) =>
  cn(
    "flex items-center rounded-control py-1 pr-2.5 pl-3 text-[12px] transition-colors",
    active
      ? "font-semibold text-primary-muted-foreground"
      : "text-sidebar-foreground hover:text-sidebar-foreground",
  );

/*
 * The collapsed rail: one square per section, all the same square.
 *
 * The active one used to be a filled button while the rest were bare icons, so
 * the rail read as one big red block among a column of small marks. Every item
 * is the same tile now — grey, or red where you are.
 */
const railClass = () =>
  "flex items-center justify-center rounded-control p-[7px] transition-colors";

/** The section's own colour, as a tile behind its icon. */
function IconTile({
  icon: Icon,
  active,
  onRedRow = false,
}: {
  icon: NavItem["icon"];
  active: boolean;
  /**
   * True when the tile sits on the filled red row of the open sidebar.
   *
   * There the row is already red, so the tile turns white and the icon takes
   * the red. On the collapsed rail there is no row behind it — the tile itself
   * has to carry the colour, or the active item reads as an empty square.
   */
  onRedRow?: boolean;
}) {
  return (
    <span
      className={cn(
        "flex size-[26px] shrink-0 items-center justify-center rounded-chip transition-colors",
        active
          ? onRedRow
            ? "bg-white text-primary"
            : "bg-primary text-primary-foreground"
          : "bg-muted text-foreground group-hover:text-foreground",
      )}
    >
      <Icon className="size-3.5" />
    </span>
  );
}

const isActive = (pathname: string, href: string) =>
  pathname === href || pathname.startsWith(`${href}/`);

/**
 * Which of a group's pages the reader is actually on.
 *
 * `/goal-assessment/week` sits under `/goal-assessment` as well, and
 * `/media/rejected` sits under `/media` — so lighting every entry the path
 * starts with lit two rows at once: All and Rejected, Weekly Sheet and Student
 * Goals. The longest match is the page; the rest are only its ancestors.
 */
function activeTabHref(pathname: string, tabs: NavChild[]): string | null {
  return tabs.reduce<string | null>((best, tab) => {
    if (!tab.href || !isActive(pathname, tab.href)) return best;
    return best && best.length >= tab.href.length ? best : tab.href;
  }, null);
}

/** True when this node or any of its descendants matches the current route. */
function nodeActive(pathname: string, node: NavItem | NavChild): boolean {
  if (node.href && isActive(pathname, node.href)) return true;
  // A section stays lit for any of its tabs — the sidebar names the section,
  // and the tabs on the page name the page within it.
  const tabs = "tabs" in node ? (node.tabs ?? []) : [];
  if (tabs.some((t) => t.href && isActive(pathname, t.href))) return true;
  return (node.children ?? []).some((c) => nodeActive(pathname, c));
}

/** First leaf href under a node (for icon-rail parents without their own href). */
function firstLeafHref(node: NavItem | NavChild): string | undefined {
  if (node.href) return node.href;
  for (const c of node.children ?? []) {
    const h = firstLeafHref(c);
    if (h) return h;
  }
  return undefined;
}

function SidebarItem({
  item,
  pathname,
  collapsed,
  onNavigate,
  onExpand,
}: {
  item: NavItem;
  pathname: string;
  collapsed: boolean;
  onNavigate?: () => void;
  onExpand?: () => void;
}) {
  const Icon = item.icon;
  const active = nodeActive(pathname, item);

  // Icon rail: every top-level item is a single icon button (tooltip via title).
  if (collapsed) {
    const href = firstLeafHref(item);
    const hasChildren = !!item.children?.length;
    if (href && !hasChildren) {
      return (
        <Link
          href={href}
          prefetch={false}
          title={item.label}
          aria-label={item.label}
          className={railClass()}
          onClick={onNavigate}
        >
          <IconTile icon={Icon} active={active} />
        </Link>
      );
    }
    // Parent w/ a sub-menu → expand the rail so the user can drill in.
    return (
      <button
        type="button"
        title={item.label}
        aria-label={item.label}
        className={cn(railClass(), "w-full")}
        onClick={onExpand}
      >
        <IconTile icon={Icon} active={active} />
      </button>
    );
  }

  // Expanded: collapsible parent (legacy nested menu).
  if (item.children && item.children.length > 0) {
    return (
      <CollapsibleItem
        label={item.label}
        icon={<IconTile icon={Icon} active={active} onRedRow />}
        subItems={item.children}
        active={active}
        pathname={pathname}
        onNavigate={onNavigate}
      />
    );
  }

  /*
   * A section with tabs opens here, not two clicks in.
   *
   * The row goes to the section as before; the chevron beside it drops the
   * section's pages so a person can land on Notes without first landing on
   * Rooms and hunting for the tab. It opens by itself while you are inside the
   * section, because that is when the list is worth the space.
   */
  if (item.tabs && item.tabs.length > 0) {
    return (
      <SectionItem
        item={item}
        pathname={pathname}
        active={active}
        onNavigate={onNavigate}
      />
    );
  }

  const href = item.href ?? "#";
  return (
    <Link
      href={href}
      prefetch={false}
      className={linkClass(isActive(pathname, href))}
      onClick={onNavigate}
    >
      <IconTile icon={Icon} active={active} onRedRow />
      {item.label}
    </Link>
  );
}

function SectionItem({
  item,
  pathname,
  active,
  onNavigate,
}: {
  item: NavItem;
  pathname: string;
  active: boolean;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;
  const tabs = item.tabs ?? [];
  const openTabHref = activeTabHref(pathname, tabs);
  const [openOverride, setOpenOverride] = useState<boolean | null>(null);
  const open = openOverride ?? active;

  return (
    <div>
      <div className={linkClass(active)}>
        <Link
          href={item.href ?? tabs[0]?.href ?? "#"}
          prefetch={false}
          className="flex min-w-0 flex-1 items-center gap-2.5"
          onClick={onNavigate}
        >
          <IconTile icon={Icon} active={active} onRedRow />
          <span className="truncate">{item.label}</span>
        </Link>
        <button
          type="button"
          onClick={() => setOpenOverride(!open)}
          aria-expanded={open}
          aria-label={`${open ? "Hide" : "Show"} ${item.label} pages`}
          className={cn(
            "rounded-chip p-1 transition-colors",
            /* On the red row the chevron has to be readable against it. */
            active
              ? "text-primary-foreground hover:bg-white/15 hover:text-primary-foreground"
              : "text-sidebar-foreground hover:bg-muted/40 hover:text-sidebar-foreground",
          )}
        >
          <ChevronDown
            className={cn(
              "size-3.5 transition-transform",
              open && "rotate-180",
            )}
          />
        </button>
      </div>

      {open ? (
        <div className="mt-0.5 mb-1 ml-[1.6rem] space-y-0.5 border-l border-sidebar-border pl-2.5">
          {tabs.map((tab) => (
            <Link
              key={tab.href ?? tab.label}
              href={tab.href ?? "#"}
              prefetch={false}
              className={childClass(tab.href === openTabHref)}
              onClick={onNavigate}
            >
              {tab.label}
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Renders a sub-menu entry: a leaf link, or a nested collapsible (legacy 3rd level). */
function SidebarChild({
  child,
  pathname,
  /* Decided for the whole group, so only the page itself lights up and not the
     section it happens to sit under. */
  activeHref,
  onNavigate,
}: {
  child: NavChild;
  pathname: string;
  activeHref: string | null;
  onNavigate?: () => void;
}) {
  if (child.children && child.children.length > 0) {
    return (
      <CollapsibleItem
        label={child.label}
        subItems={child.children}
        active={nodeActive(pathname, child)}
        pathname={pathname}
        onNavigate={onNavigate}
      />
    );
  }
  const href = child.href ?? "#";
  return (
    <Link
      href={href}
      prefetch={false}
      /* The same sub-row as everywhere else in this menu. It used to be styled
         as a top-level row — 14px beside its neighbours' 12px — so Daily
         Activity's pages read as sections of their own while Student
         Management's read as pages. Two menus, one look. */
      className={childClass(href === activeHref)}
      onClick={onNavigate}
    >
      {child.label}
    </Link>
  );
}

function CollapsibleItem({
  label,
  icon,
  subItems,
  active,
  pathname,
  onNavigate,
}: {
  label: string;
  icon?: ReactNode;
  subItems: NavChild[];
  active: boolean;
  pathname: string;
  onNavigate?: () => void;
}) {
  const [openOverride, setOpenOverride] = useState<boolean | null>(null);
  const open = openOverride ?? active;
  const openChildHref = activeTabHref(pathname, subItems);

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpenOverride(!open)}
        aria-expanded={open}
        /* Lit while you are inside it, open or not: a section that went pale
           the moment it was expanded looked like a different kind of menu. */
        className={cn(
          linkClass(active),
          "w-full outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
        )}
      >
        {icon}
        <span className="flex-1 text-left">{label}</span>
        <ChevronDown
          className={cn(
            "size-3.5 shrink-0 transition-transform",
            open && "rotate-180",
          )}
        />
      </button>
      {open ? (
        <div className="mt-0.5 mb-1 ml-[1.6rem] space-y-0.5 border-l border-sidebar-border pl-2.5">
          {subItems.map((child) => (
            <SidebarChild
              key={child.href ?? child.label}
              child={child}
              pathname={pathname}
              activeHref={openChildHref}
              onNavigate={onNavigate}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function SidebarFooter({ collapsed = false }: { collapsed?: boolean }) {
  if (collapsed) return null;

  return (
    <div className="border-t border-sidebar-border bg-sidebar px-4 py-4 text-xs text-muted-foreground">
      <div className="flex justify-between">
        <div className="font-medium text-sidebar-foreground">Super School</div>
        <div>v2026.1</div>
      </div>
      <div className="mt-1 text-[12px] text-muted-foreground">
        © 2026 All Rights Reserved
      </div>
    </div>
  );
}
