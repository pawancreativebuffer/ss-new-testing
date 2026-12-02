/**
 * School-management portal navigation — IA from the authoritative Lovable design
 * (CLAUDE.md §9a). Grouped exactly as in the prototype sidebar.
 *
 * Icons are referenced by `lucide-react` name and resolved in the sidebar component.
 */
import {
  Briefcase,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  DollarSign,
  FileText,
  GraduationCap,
  HeartPulse,
  Images,
  LayoutDashboard,
  Megaphone,
  MessageSquare,
  ScrollText,
  Settings,
  ShieldCheck,
  Target,
  UserRound,
  type LucideIcon,
} from "lucide-react";

import { ROLE, type Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import {
  ACCESS,
  pageAllowed,
  reaches,
  type AccessLevel,
} from "@/features/roles/modules";

/**
 * Role-based visibility for a nav node — the single source of truth that ports the
 * legacy `resources/views/schoolManagement/layout/sidebar.blade.php` `@if(Auth::user()->role …)`
 * conditions (CLAUDE.md §5). Omitting `access` means "visible to every portal role
 * (1/2/5)", matching the legacy links that carry no role guard (Dashboard, Seizures,
 * Questionnaire, School Calendar, Documents).
 */
export interface NavAccess {
  /** Roles that may see this node. Undefined → all portal roles. */
  roles?: readonly Role[];
  /**
   * When true, a part-time Teacher is additionally hidden from this node (legacy
   * `!Auth::user()->isPartTimeTeacher()` — Types, Goals, Messages). Only affects
   * Teachers; non-teacher roles are unaffected.
   */
  fullTimeOnly?: boolean;
}

export interface NavChild {
  label: string;
  /** Omitted for sub-parents that only expand a further `children` level (e.g. Fundraising → Events). */
  href?: string;
  /** Third-level sub-menu (legacy nested dropdown, e.g. Fundraising → Events → Live/Past Events). */
  children?: NavChild[];
  /** Role-based visibility (see `NavAccess`). Inherits from the parent when omitted. */
  access?: NavAccess;
  /** Per-role label overrides (legacy relabels Payroll → "My Attendance" for Teachers). */
  labels?: Partial<Record<Role, string>>;
  /**
   * For a written role, the module this entry needs Read on — for a page that
   * opens for everybody with their own rows, listed here as the office's.
   */
  module?: string;
  /**
   * For a written role, the module whose Read hides this entry — a personal
   * shortcut to a page the role already reaches as the office's, at the same
   * address. Shown twice, both links lit up at once.
   */
  hideWith?: string;
}

/**
 * The colour a section keeps, everywhere it appears.
 *
 * Taken from the phone app's `accents` so the two products name the same
 * things in the same colour — Students blue, Daily Activity violet, Seizures &
 * Incidents coral. A sidebar of thirteen grey rows gives the eye nothing to
 * aim at; the colour is how a person finds the row they want without reading.
 */
export type NavAccent =
  | "indigo"
  | "green"
  | "orange"
  | "blue"
  | "coral"
  | "amber"
  | "teal"
  | "violet";

export interface NavItem {
  label: string;
  /** Omitted for parent items that only expand a `children` sub-menu. */
  href?: string;
  icon: LucideIcon;
  /** The section's colour — see `NavAccent`. */
  accent?: NavAccent;
  /** Collapsible sub-menu (legacy nested nav, e.g. Messages → Parent/Staff Messaging). */
  children?: NavChild[];
  /**
   * The pages inside a section, shown as tabs across the top of the section.
   *
   * The sidebar entry is the section; opening it lands on the first tab the
   * user may see, and the rest are a row of tabs on the page — the shape the
   * phone app uses. Each tab is its own route, so only the tab being looked at
   * fetches anything: the other three cost nothing until they are opened.
   */
  tabs?: NavChild[];
  /** Role-based visibility (see `NavAccess`). */
  access?: NavAccess;
  /** Per-role label overrides (legacy relabels Payroll → "My Attendance" for Teachers). */
  labels?: Partial<Record<Role, string>>;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

/** A searchable leaf navigation target (used by the command palette). */
export interface NavTarget {
  label: string;
  href: string;
  group: string;
  /** Parent label for nested items, e.g. "Fundraising" → "Live Events". */
  parent?: string;
}

/**
 * Flattens the grouped nav into a flat list of leaf links with an href.
 *
 * A section's tabs are leaves too — the command palette should find "Parents"
 * by name, not only the section that holds it.
 */
export function flattenNav(groups: NavGroup[]): NavTarget[] {
  const out: NavTarget[] = [];
  const seen = new Set<string>();
  const walk = (node: NavItem | NavChild, group: string, parent?: string) => {
    const tabs = "tabs" in node ? (node.tabs ?? []) : [];
    /*
     * A section's own link is its first tab's, so listing both would offer the
     * same page twice — once under the section's name, once under the page's.
     * The page's name is the one people type.
     */
    if (node.href && tabs.length === 0 && !seen.has(node.href)) {
      seen.add(node.href);
      out.push({ label: node.label, href: node.href, group, parent });
    }
    for (const tab of tabs) {
      walk(tab, group, node.label);
    }
    for (const child of node.children ?? []) {
      walk(child, group, node.href ? node.label : (parent ?? node.label));
    }
  };
  for (const g of groups) for (const item of g.items) walk(item, g.label);
  return out;
}

/**
 * Portal navigation with role-based visibility ported verbatim from the legacy sidebar.
 * The `access` on each item mirrors the corresponding legacy `@if(Auth::user()->role …)`
 * guard (CLAUDE.md §5). Items with no `access` are visible to every portal role (1/2/5).
 */
export const SCHOOL_ADMIN_NAV: NavGroup[] = [
  {
    /*
     * The school's own work, in the order the phone app puts it.
     *
     * Both products are the same school seen from two devices, and a person who
     * uses one all day should not have to learn the other's map. So the order,
     * the names, the sections and the tabs inside them are the app's — not a
     * second arrangement invented for a wider screen.
     */
    label: "Main",
    items: [
      {
        label: "Dashboard",
        href: ROUTES.schoolAdmin.dashboard,
        icon: LayoutDashboard,
        accent: "indigo",
      },
      /*
       * Student Management — the roster and the families behind it.
       *
       * A teacher reads the roster too; the server hands them the children in
       * their rooms and nobody else's. The families are the office's, as they
       * are on the phone.
       */
      {
        label: "Student Management",
        icon: GraduationCap,
        accent: "blue",
        tabs: [
          {
            label: "Students",
            href: ROUTES.schoolAdmin.students,
            access: { roles: [ROLE.SCHOOL_ADMIN, ROLE.TEACHER] },
          },
          {
            label: "Parents",
            href: ROUTES.schoolAdmin.parents,
            access: { roles: [ROLE.SCHOOL_ADMIN] },
          },
          {
            label: "Attendance",
            href: ROUTES.schoolAdmin.attendance,
            access: { roles: [ROLE.SCHOOL_ADMIN, ROLE.TEACHER] },
          },
        ],
      },
      /*
       * Staff Management — the office's, entirely.
       *
       * A teacher had this section with their own pay inside it, under a
       * heading about managing staff. Their own record, days and pay are My
       * Profile below, exactly as on the phone.
       */
      {
        label: "Staff Management",
        icon: Briefcase,
        accent: "green",
        access: { roles: [ROLE.SCHOOL_ADMIN] },
        tabs: [
          { label: "Staff List", href: ROUTES.schoolAdmin.staff },
          {
            label: "Attendance",
            href: ROUTES.schoolAdmin.staffAttendance,
          },
          {
            label: "Payroll",
            href: ROUTES.schoolAdmin.payroll,
            module: "payroll",
          },
          { label: "Shifts", href: ROUTES.schoolAdmin.shifts },
        ],
      },
      {
        /*
         * Messaging is every member of staff's, part-time included.
         *
         * The legacy portal hid this row from a part-time teacher, and the port
         * kept that faithfully — but the phone app has never hidden it, and the
         * phone app is what the school actually uses. A part-time teacher
         * writing from their phone had their messages land in a chat the same
         * teacher could not open here, and a reply waiting for them on a screen
         * the portal would not show. One product cannot disagree with itself
         * about who may write to a family.
         */
        label: "Messages",
        href: ROUTES.schoolAdmin.messages,
        icon: MessageSquare,
        accent: "orange",
      },
      {
        /*
         * The wall, and the office's two piles.
         *
         * A teacher reads the wall and works no queue on it, so for them this
         * stays a single row with nothing to expand — the same rule the wall
         * itself follows when it decides which tabs to draw.
         */
        label: "Media",
        href: ROUTES.schoolAdmin.media,
        icon: Images,
        accent: "blue",
        children: [
          /*
           * Office-only, all three — a teacher works no queue on the wall, so
           * for them Media stays a single row with nothing to expand, which is
           * the rule the wall itself follows when it decides which tabs to draw.
           */
          {
            label: "All",
            href: ROUTES.schoolAdmin.media,
            access: { roles: [ROLE.SCHOOL_ADMIN] },
          },
          {
            label: "Waiting",
            href: ROUTES.schoolAdmin.mediaWaiting,
            access: { roles: [ROLE.SCHOOL_ADMIN] },
          },
          {
            label: "Rejected",
            href: ROUTES.schoolAdmin.mediaRejected,
            access: { roles: [ROLE.SCHOOL_ADMIN] },
          },
        ],
      },
      {
        /*
         * The three views the page already has, reachable from the sidebar too.
         *
         * `children` rather than `tabs`: the page draws its own row of tabs, and
         * `tabs` would put a second row beside the title. This is the sidebar
         * menu only — every other section here has one, and Daily Activity was
         * one of the two that did not.
         */
        label: "Daily Activity",
        href: ROUTES.schoolAdmin.dailyActivity,
        icon: ClipboardCheck,
        accent: "violet",
        children: [
          {
            label: "Approved Media",
            href: ROUTES.schoolAdmin.dailyActivity,
          },
          {
            label: "Approved Notes",
            href: ROUTES.schoolAdmin.dailyActivityApprovedNotes,
          },
          {
            label: "Pending Media",
            href: ROUTES.schoolAdmin.dailyActivityMedia,
          },
          {
            label: "Pending Notes",
            href: ROUTES.schoolAdmin.dailyActivityNotes,
          },
        ],
      },
      {
        label: "Seizures & Incidents",
        icon: HeartPulse,
        accent: "coral",
        tabs: [
          { label: "Seizures", href: ROUTES.schoolAdmin.seizures },
          { label: "Incidents", href: ROUTES.schoolAdmin.incidents },
        ],
      },
      /*
       * School Office — what the school keeps that is not a number.
       *
       * Rooms are the office's register; a teacher belongs to one and reads it
       * on their own profile. The questionnaire is the office's to write and
       * everyone's to read.
       */
      {
        label: "School Office",
        icon: FileText,
        accent: "amber",
        tabs: [
          {
            label: "Rooms",
            href: ROUTES.schoolAdmin.rooms,
            access: { roles: [ROLE.SCHOOL_ADMIN] },
          },
          { label: "Documents", href: ROUTES.schoolAdmin.documents },
          { label: "Notes", href: ROUTES.schoolAdmin.notes },
          { label: "Questionnaire", href: ROUTES.schoolAdmin.questionnaire },
        ],
      },
      {
        label: "Goals & Assessment",
        icon: Target,
        accent: "green",
        tabs: [
          { label: "Weekly Sheet", href: ROUTES.schoolAdmin.goalWeek },
          {
            /*
             * "Assessments", not "Student Goals".
             *
             * The section already holds Goal Setup, which is where a goal is
             * written; this tab is the packets a child has been given, and the
             * page itself has always been headed Assessments. Two names for
             * one page, with the word "goal" doing both jobs, read as two
             * different things.
             */
            label: "Assessments",
            href: ROUTES.schoolAdmin.goalAssessment,
          },
          {
            label: "Goal Setup",
            href: ROUTES.schoolAdmin.goalSetup,
            access: { roles: [ROLE.SCHOOL_ADMIN] },
          },
        ],
      },
      {
        label: "Events & Schedule",
        icon: CalendarDays,
        accent: "violet",
        tabs: [
          { label: "School Calendar", href: ROUTES.schoolAdmin.calendar },
          {
            label: "Custom Event",
            href: ROUTES.schoolAdmin.customEvents,
            access: { roles: [ROLE.SCHOOL_ADMIN] },
          },
        ],
      },
      {
        label: "Campaigns",
        href: ROUTES.schoolAdmin.campaigns,
        icon: Megaphone,
        accent: "orange",
      },
      {
        label: "Roles Management",
        href: ROUTES.schoolAdmin.roles,
        icon: ShieldCheck,
        accent: "violet",
        access: { roles: [ROLE.SCHOOL_ADMIN] },
      },
      /*
       * A teacher's own file — who they are, their days, their pay.
       *
       * The phone gives them this in place of Staff Management, with these
       * three pages and no others; Shifts belongs to Staff Management, which is
       * the office's section on both. Each page is already scoped to them by
       * the server.
       */
      {
        label: "My Profile",
        icon: UserRound,
        accent: "green",
        access: { roles: [ROLE.TEACHER, ROLE.CUSTOM] },
        tabs: [
          { label: "Profile", href: ROUTES.schoolAdmin.myProfile },
          { label: "My Attendance", href: ROUTES.schoolAdmin.myAttendance },
          /* With Read on Payroll the same address is the office's list under
             Staff Management, so this would be a second link to it. */
          {
            label: "My Payroll",
            href: ROUTES.schoolAdmin.payroll,
            hideWith: "payroll",
          },
        ],
      },
      {
        // Everyone has one: their own name, their own password, their own photo.
        label: "Settings",
        href: ROUTES.schoolAdmin.settings,
        icon: Settings,
        accent: "indigo",
      },
    ],
  },
  {
    /*
     * The web's own work, kept below the school's.
     *
     * Fundraising, hiring and the audit log have no place on a phone and no
     * part in a school day; they are opened a few times a term. Under their own
     * heading they stay reachable without sitting between the screens somebody
     * uses every morning.
     */
    label: "Admin",
    items: [
      {
        label: "Fundraising",
        icon: DollarSign,
        accent: "teal",
        access: { roles: [ROLE.SCHOOL_ADMIN] },
        children: [
          {
            label: "Events",
            children: [
              {
                label: "Live Events",
                href: ROUTES.schoolAdmin.fundraisingLiveEvents,
              },
              {
                label: "Past Events",
                href: ROUTES.schoolAdmin.fundraisingPastEvents,
              },
            ],
          },
          { label: "Website", href: ROUTES.schoolAdmin.fundraisingWebsite },
        ],
      },
      {
        label: "Jobs",
        icon: ClipboardList,
        accent: "amber",
        access: { roles: [ROLE.SCHOOL_ADMIN] },
        children: [
          { label: "Jobs List", href: ROUTES.schoolAdmin.jobs },
          { label: "Candidate List", href: ROUTES.schoolAdmin.candidates },
        ],
      },
      {
        label: "Logs",
        href: ROUTES.schoolAdmin.logs,
        icon: ScrollText,
        accent: "coral",
        access: { roles: [ROLE.SCHOOL_ADMIN] },
      },
    ],
  },
];

/** Runtime context used to decide which nav nodes a user may see. */
export interface NavAccessContext {
  /** Current user's integer role (null when unauthenticated). */
  role: Role | null;
  /** Whether the user is a part-time Teacher (legacy `isPartTimeTeacher()`). */
  isPartTimeTeacher: boolean;
  /**
   * A written role's level per module. When set, a page shows exactly when
   * the role opens it, and the role lists on the entries are not read.
   */
  levels?: Record<string, AccessLevel> | null;
}

/** True when a node's role/part-time guard admits the given user. */
function canSeeNode(
  access: NavAccess | undefined,
  ctx: NavAccessContext,
): boolean {
  if (access?.roles) {
    if (ctx.role == null || !access.roles.includes(ctx.role)) return false;
  }
  if (
    access?.fullTimeOnly &&
    ctx.role === ROLE.TEACHER &&
    ctx.isPartTimeTeacher
  ) {
    return false;
  }
  return true;
}

/** Resolves the per-role label override (legacy Payroll → "My Attendance" for Teachers). */
function labelFor(
  node: { label: string; labels?: Partial<Record<Role, string>> },
  ctx: NavAccessContext,
): string {
  if (ctx.role != null) {
    const override = node.labels?.[ctx.role];
    if (override) return override;
  }
  return node.label;
}

/**
 * Whether an entry shows: by the written role's levels, or by account type.
 *
 * Under a written role a section with tabs or sub-entries is decided by what
 * is inside it — a role with Attendance but not Students still sees Student
 * Management, opening on Attendance.
 */
function canSee(
  node: {
    href?: string;
    access?: NavAccess;
    tabs?: NavChild[];
    children?: NavChild[];
    module?: string;
    hideWith?: string;
  },
  ctx: NavAccessContext,
): boolean {
  if (ctx.levels) {
    if (
      node.hideWith &&
      reaches(ctx.levels[node.hideWith] ?? ACCESS.NONE, ACCESS.READ)
    ) {
      return false;
    }
    if (
      node.module &&
      !reaches(ctx.levels[node.module] ?? ACCESS.NONE, ACCESS.READ)
    ) {
      return false;
    }
    if (node.tabs?.length || node.children?.length) return true;
    return !node.href || pageAllowed(node.href, ctx.levels);
  }
  return canSeeNode(node.access, ctx);
}

/** Whether a node's own page opens for this person. */
function ownPageOpens(
  href: string | undefined,
  ctx: NavAccessContext,
): boolean {
  if (!href) return false;
  return ctx.levels ? pageAllowed(href, ctx.levels) : true;
}

/** Filters a sub-menu entry, recursing into nested children; null if hidden. */
function filterChild(child: NavChild, ctx: NavAccessContext): NavChild | null {
  if (!canSee(child, ctx)) return null;
  const label = labelFor(child, ctx);
  if (child.children && child.children.length > 0) {
    const kids = child.children
      .map((c) => filterChild(c, ctx))
      .filter((c): c is NavChild => c !== null);
    if (!ownPageOpens(child.href, ctx) && kids.length === 0) return null;
    return { ...child, label, children: kids };
  }
  return { ...child, label };
}

/** Filters a top-level item, dropping child-only parents that end up empty. */
function filterItem(item: NavItem, ctx: NavAccessContext): NavItem | null {
  if (!canSee(item, ctx)) return null;
  const label = labelFor(item, ctx);

  /*
   * A section is worth showing while it still has a tab this person may open,
   * and it points at the first of them. A teacher's Student Management opens on
   * Attendance, because the roster and the families are not theirs to read.
   */
  if (item.tabs && item.tabs.length > 0) {
    const tabs = item.tabs
      .map((t) => filterChild(t, ctx))
      .filter((t): t is NavChild => t !== null);
    if (tabs.length === 0) return null;
    const href = ownPageOpens(item.href, ctx) ? item.href : tabs[0]?.href;
    return { ...item, label, tabs, href };
  }

  if (item.children && item.children.length > 0) {
    const kids = item.children
      .map((c) => filterChild(c, ctx))
      .filter((c): c is NavChild => c !== null);
    if (!ownPageOpens(item.href, ctx) && kids.length === 0) return null;
    return { ...item, label, children: kids };
  }
  return { ...item, label };
}

/**
 * Returns a copy of the nav with nodes the user may not see removed, and empty groups
 * dropped. Pure — safe to call in the sidebar and command palette (CLAUDE.md §5 parity).
 */
export function filterNavForAccess(
  groups: NavGroup[],
  ctx: NavAccessContext,
): NavGroup[] {
  return groups
    .map((g) => ({
      ...g,
      items: g.items
        .map((i) => filterItem(i, ctx))
        .filter((i): i is NavItem => i !== null),
    }))
    .filter((g) => g.items.length > 0);
}
