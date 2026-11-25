import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { OFFICE_ROLES, ROLE, SCHOOL_PORTAL_ROLES } from "@/config/constants";

/**
 * A teacher sees the approval queue and does not decide it.
 *
 * Notes, media, daily activity — and incident reports, which were written down
 * under the same rule and left off this list.
 *
 * The client's rule, and the one the phone app has always drawn: a teacher
 * keeps the Daily Activity screen, because their own notes and uploads wait on
 * it, but approving or rejecting belongs to the office. Hiding a button is not
 * the rule — the route stays reachable by URL and the server is what has to
 * say no, so these assertions are about the doors, not the screens.
 *
 * The bug they pin: every one of these entry points was behind the
 * school-portal role, which is roles 1, 2 and 5 — so any teacher could approve
 * any note, including one they had written themselves. `/api/note/change-status`
 * was looser still and asked only for a token, which let a parent decide too.
 *
 * They read the source rather than call the code because each of these modules
 * reaches Prisma and `server-only` on import, which the unit suite does not
 * load (see `vitest.config.ts`). What is checked is the one line that can be
 * quietly relaxed back: which guard the decision asks for.
 */

const ROOT = process.cwd();

function source(relative: string): string {
  return readFileSync(join(ROOT, relative), "utf8");
}

/**
 * The body of one exported function, so a guard can be read where it is used
 * rather than anywhere in a file that holds twenty other exports.
 */
function body(src: string, name: string): string {
  const start = src.indexOf(`export async function ${name}(`);
  if (start === -1) throw new Error(`${name} is no longer exported`);
  const rest = src.slice(start + 1);
  const end = rest.indexOf("\nexport ");
  return end === -1 ? rest : rest.slice(0, end);
}

describe("the office decides", () => {
  it("has a teacher in the portal and not in the office", () => {
    expect(SCHOOL_PORTAL_ROLES).toContain(ROLE.TEACHER);
    expect(OFFICE_ROLES).not.toContain(ROLE.TEACHER);
    expect(OFFICE_ROLES).toEqual([ROLE.SCHOOL_ADMIN]);
  });

  /**
   * Every server action that settles a note's, a post's or a report's status.
   *
   * Incidents belong on this list and were left off it: approve and decline
   * sat behind the school-portal role, so the teacher who filed a report could
   * approve their own — and approving pushes "Incident Updated" to the family.
   * The admin signature line is the office signing as the office, so it is
   * here too.
   */
  const actions: [file: string, fn: string][] = [
    ["src/features/notes/actions.ts", "changeNoteStatusAction"],
    ["src/features/media/actions.ts", "changePostStatusAction"],
    ["src/features/daily-activity/actions.ts", "approveAllNotesAction"],
    ["src/features/daily-activity/actions.ts", "approveAllMediaAction"],
    ["src/features/incidents/actions.ts", "approveIncidentAction"],
    ["src/features/incidents/actions.ts", "declineIncidentAction"],
    ["src/features/incidents/actions.ts", "adminSignIncidentAction"],
  ];

  it.each(actions)("asks %s → %s for the office", (file, fn) => {
    const fnSource = body(source(file), fn);
    expect(fnSource).toContain("requireOfficeUser()");
    expect(fnSource).not.toContain("requireSchoolUser()");
  });

  /** The same decision in the service, under whichever surface calls it. */
  const services: [file: string, fn: string][] = [
    ["src/features/notes/services/notes.service.ts", "changeStatus"],
    [
      "src/features/notes/services/notes.service.ts",
      "approveAllNotesForStudent",
    ],
    ["src/features/media/services/media.service.ts", "changePostStatus"],
    ["src/features/media/services/media.service.ts", "approveAllMediaForKid"],
    ["src/features/incidents/services/incidents.service.ts", "approveIncident"],
    ["src/features/incidents/services/incidents.service.ts", "declineIncident"],
  ];

  it.each(services)("refuses a teacher inside %s → %s", (file, fn) => {
    expect(body(source(file), fn)).toContain("requireOffice(user,");
  });

  /** The routes the app calls — the ones a hidden button does nothing about. */
  const routes = [
    "src/app/api/note/change-status/route.ts",
    "src/app/api/note/approve-all/[studentUserId]/route.ts",
    "src/app/api/media/change-status/route.ts",
    "src/app/api/media/approve-all/[kidId]/route.ts",
  ];

  /**
   * The edit form is not a second way to approve.
   *
   * `incidentUpdateSchema` carries `status`, `rejection_reason` and the admin
   * signature file, because that is how the office's own dialogs save their
   * decision — so the ordinary update has to refuse a non-office caller who
   * sends any of them, on the portal and on `/api/incidents/update` alike.
   */
  it("refuses a status change inside updateIncident", () => {
    const fnSource = body(
      source("src/features/incidents/services/incidents.service.ts"),
      "updateIncident",
    );
    expect(fnSource).toContain("OFFICE_ROLES.includes(user.role as Role)");
    expect(fnSource).toContain("files.adminSign");
  });

  it.each(routes)("puts %s behind the admin API guard", (route) => {
    const src = source(route);
    /* The office door — a written role passes only at Admin on the screen,
       the door's own default, never a level below it. */
    expect(src).toMatch(
      /authorizeAdminApi\(request(, \{ module: "[a-z_]+" \})?\)/,
    );
    expect(src).not.toMatch(/needed: "(read|write)"/);
    expect(src).not.toContain("authorizeSchoolApi");
    /* A token on its own is not an answer to "may you decide this?" — this is
       what `/api/note/change-status` used to settle for. */
    expect(src).not.toContain("getBearerUser(");
  });
});
