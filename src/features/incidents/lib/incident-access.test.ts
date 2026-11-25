import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { ROLE } from "@/config/constants";

import { mayEditIncident, needsOwnKidIds } from "./incident-access";

/**
 * Who may change a report, role by role.
 *
 * The bug these pin: editing and signing were put behind `canReadIncident`,
 * which answers no for a report somebody else filed until the office has
 * approved it. The phone shows Edit to every member of staff on every report
 * their list holds, and that list is already the children of their own rooms —
 * so a teacher who opened a colleague's pending report about a child they look
 * after was refused by a button the app had just offered them. Pending is when
 * a report is still being written, so it is the one status editing must cover.
 */
describe("mayEditIncident", () => {
  const pending = { teacherId: 7, studentIds: [11, 22] };

  it("lets the office change any report", () => {
    expect(mayEditIncident({ role: ROLE.SCHOOL_ADMIN }, pending)).toBe(true);
  });

  it("lets the staff member the report names change it", () => {
    expect(
      mayEditIncident(
        { role: ROLE.TEACHER, teacherId: 7, ownKidIds: [] },
        pending,
      ),
    ).toBe(true);
  });

  it("lets a teacher change a colleague's report about a child of theirs", () => {
    expect(
      mayEditIncident(
        { role: ROLE.TEACHER, teacherId: 9, ownKidIds: [22, 33] },
        pending,
      ),
    ).toBe(true);
  });

  it("refuses a teacher a report about a child outside their rooms", () => {
    expect(
      mayEditIncident(
        { role: ROLE.TEACHER, teacherId: 9, ownKidIds: [33, 44] },
        pending,
      ),
    ).toBe(false);
  });

  it("refuses a teacher whose rooms were never read", () => {
    expect(mayEditIncident({ role: ROLE.TEACHER, teacherId: 9 }, pending)).toBe(
      false,
    );
  });

  it("refuses a teacher with no staff row of their own", () => {
    /* `teacher_id` is NULL on neither side by accident: an account with no
       staff row must not match a report that names nobody. */
    expect(
      mayEditIncident(
        { role: ROLE.TEACHER, teacherId: null, ownKidIds: [] },
        { teacherId: null, studentIds: [11] },
      ),
    ).toBe(false);
  });

  it("refuses a parent, who signs their own line instead", () => {
    expect(
      mayEditIncident({ role: ROLE.PARENT, ownKidIds: [11] }, pending),
    ).toBe(false);
  });

  it("refuses a role nobody recognises", () => {
    expect(mayEditIncident({ role: null }, pending)).toBe(false);
    expect(mayEditIncident({ role: 99 }, pending)).toBe(false);
  });

  it("reads a roster for a teacher and for nobody else", () => {
    expect(needsOwnKidIds(ROLE.TEACHER)).toBe(true);
    for (const role of [ROLE.SCHOOL_ADMIN, ROLE.PARENT, null]) {
      expect(needsOwnKidIds(role)).toBe(false);
    }
  });
});

/**
 * The rule is useless where it is not asked, and the two surfaces come in by
 * different doors: the portal through `actions.ts`, the app through
 * `/api/incidents/update` and `/api/incidents/teacher-sign`, which carry no
 * per-report check of their own. Both end in the service, so that is where the
 * question is asked — and this reads the source for it, because the service
 * imports Prisma and `server-only`, which the unit suite does not load (see
 * `vitest.config.ts`).
 */
describe("the service asks it", () => {
  const SERVICE = readFileSync(
    join(process.cwd(), "src/features/incidents/services/incidents.service.ts"),
    "utf8",
  );

  function body(name: string): string {
    const start = SERVICE.indexOf(`export async function ${name}(`);
    if (start === -1) throw new Error(`${name} is no longer exported`);
    const rest = SERVICE.slice(start + 1);
    const end = rest.indexOf("\nexport ");
    return end === -1 ? rest : rest.slice(0, end);
  }

  it.each(["updateIncident", "storeTeacherSignature", "deleteIncident"])(
    "asks canEditIncident inside %s",
    (fn) => {
      expect(body(fn)).toContain("canEditIncident(");
    },
  );

  /**
   * Removing a report follows editing, not the office.
   *
   * The app shows "Delete report" to every member of staff on the reports
   * their list holds, so the rule that fits that button is this one; what was
   * wrong is that `/api/incidents/delete/:id` asked for nothing but a school
   * role, and answered every refusal with 404. The portal action stays
   * office-only, which is a product decision and not this rule.
   */
  it("lets the delete route refuse out loud instead of answering 404", () => {
    const route = readFileSync(
      join(process.cwd(), "src/app/api/incidents/delete/[id]/route.ts"),
      "utf8",
    );
    expect(route).toContain('result === "not-their-report"');
    expect(route).toContain("403");
  });
});
