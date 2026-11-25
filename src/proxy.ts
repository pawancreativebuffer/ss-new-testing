/**
 * Routing-layer auth guard (Next.js 16 renamed `middleware` → `proxy`, Node.js runtime).
 *
 * The school-management portal lives at the application root (CLAUDE.md §5; URLs have no
 * `/school-admin` segment). The guard is therefore default-protect: every matched page
 * requires a valid session unless it's public, with per-tier role rules:
 * - `/user/**`  → role 4 (Frontend User)
 * - everything else (portal at root) → roles 2, 5, 8 (Teacher, School Admin,
 *   staff under a written role — who reach only the pages their role opens)
 *
 * Unauthorized requests redirect to the tier's login page.
 */
import { NextResponse, type NextRequest } from "next/server";

import { ROLE, type Role } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { SESSION_COOKIE, verifyToken } from "@/server/auth/jwt";
import { userFromClaims } from "@/server/auth/user";
import { levelsFor } from "@/server/rbac/access";
import { activeUserRole } from "@/server/repositories/users.repository";
import { pageAllowed, pageFallback } from "@/features/roles/modules";

/** Paths that never require a session (landing page + login screens). */
const PUBLIC_PATHS = new Set<string>([
  ROUTES.home,
  ROUTES.auth.login,
  // Public storefront pages (CLAUDE.md §4 — the public website tier).
  ROUTES.public.giftCards,
  ROUTES.public.jobList,
  ROUTES.public.aboutUs,
  ROUTES.public.privacyPolicy,
  ROUTES.public.faq,
  ROUTES.public.contactUs,
  ROUTES.public.terms,
  ROUTES.public.cart,
  ROUTES.public.checkout,
  ROUTES.public.donate,
  ROUTES.public.summerCamp,
]);

/** Public path prefixes (dynamic segments, e.g. `/job-detail/[id]`). */
const PUBLIC_PREFIXES = ["/job-detail/", "/card-detail/", "/thank-you/"];

/**
 * The pages a teacher has no business on — the office's half of the portal.
 *
 * The sidebar already hides these, but a hidden link is not a rule: typing
 * `/rooms` walked straight in, and the page rendered with whatever the actions
 * were willing to answer. The phone app has no such screens for a teacher at
 * all, so the portal refuses them here — one place that covers every nested
 * route (`/staff/12/edit` as much as `/staff`).
 *
 * The data layer still scopes everything it hands out; this is the door, not
 * the lock.
 */
const OFFICE_ONLY_PREFIXES = [
  "/rooms",
  "/parents",
  "/staff",
  /* Not `/payroll`: it is the office's list and a teacher's own punches at the
     same address, exactly as the app has it — `my-payroll` opens this page and
     the service hands a teacher their own rows and nobody else's. */
  "/shifts",
  "/goal-assessment/setup",
  "/goal-assessment/ai",
  "/custom-events",
  "/types",
  "/goals",
  "/jobs",
  "/candidates",
  "/fundraising",
  "/roles",
  "/logs",
] as const;

/**
 * Writing a student's record, which is not the same as reading one.
 *
 * A teacher opens the children on their roster and keeps the day's care — the
 * medications and physicians, and the school's work around them. The record
 * itself, the family and the room belong to whoever enrolled the child, so the
 * enrolment form and the edit form are the office's. The app never shows a
 * teacher either screen; this is the same door on the portal.
 */
const OFFICE_ONLY_PATTERNS = [/^\/students\/new$/, /^\/students\/\d+\/edit$/];

export function isOfficeOnly(pathname: string): boolean {
  return (
    OFFICE_ONLY_PREFIXES.some(
      (p) => pathname === p || pathname.startsWith(`${p}/`),
    ) || OFFICE_ONLY_PATTERNS.some((re) => re.test(pathname))
  );
}

const USER_ROLES = [ROLE.FRONTEND_USER] as const;
const PORTAL_ROLES = [ROLE.TEACHER, ROLE.SCHOOL_ADMIN, ROLE.CUSTOM] as const;

function tierFor(pathname: string): {
  loginPath: string;
  allowed: readonly Role[];
} {
  if (pathname === "/user" || pathname.startsWith("/user/")) {
    return { loginPath: ROUTES.auth.login, allowed: USER_ROLES };
  }
  // Portal pages live at the root.
  return { loginPath: ROUTES.auth.login, allowed: PORTAL_ROLES };
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (PUBLIC_PATHS.has(pathname)) return NextResponse.next();
  if (PUBLIC_PREFIXES.some((p) => pathname.startsWith(p))) {
    return NextResponse.next();
  }

  const { loginPath, allowed } = tierFor(pathname);
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const claims = token ? await verifyToken(token) : null;

  const authorized =
    claims?.tokenUse === "session" &&
    claims.role != null &&
    allowed.includes(claims.role);

  /*
   * A token is only as good as the account behind it. One signed before
   * somebody's role changed — or before the account was closed — still
   * verifies, and some pages trust this gate alone, so the role on file is
   * checked here too. A stale token is cleared and sent to sign in again.
   */
  if (authorized) {
    const onFile = await activeUserRole(Number(claims.sub));
    if (!onFile || onFile.role !== claims.role) {
      const url = request.nextUrl.clone();
      url.pathname = loginPath;
      url.search = "";
      const response = NextResponse.redirect(url);
      response.cookies.delete(SESSION_COOKIE);
      return response;
    }
  }

  if (authorized) {
    /* A teacher who reaches for the office's pages is sent back to their own
       first screen, the way the app simply never offers them. */
    if (claims.role === ROLE.TEACHER && isOfficeOnly(pathname)) {
      const home = request.nextUrl.clone();
      home.pathname = ROUTES.schoolAdmin.dashboard;
      home.search = "";
      return NextResponse.redirect(home);
    }
    /* Staff under a written role reach the pages their role opens and no
       other — a typed-in address included — and land on the first of them.
       A form to add or change a record asks for Write, not just Read. */
    if (claims.role === ROLE.CUSTOM) {
      const levels = await levelsFor(userFromClaims(claims));
      if (!pageAllowed(pathname, levels)) {
        const home = request.nextUrl.clone();
        home.pathname = pageFallback(pathname, levels);
        home.search = "";
        return NextResponse.redirect(home);
      }
    }
    return NextResponse.next();
  }

  const url = request.nextUrl.clone();
  url.pathname = loginPath;
  url.search = "";
  if (pathname !== loginPath) url.searchParams.set("redirect", pathname);
  return NextResponse.redirect(url);
}

export const config = {
  // Run on all page routes; skip API, Next internals, uploads, storage, and static files.
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|uploads|storage|.*\\..*).*)",
  ],
};
