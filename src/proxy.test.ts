import { describe, expect, it, vi } from "vitest";

/* The proxy reads a written role's levels from the database; these tests are
   about the page list alone. */
vi.mock("server-only", () => ({}));
vi.mock("@/server/rbac/access", () => ({ levelsFor: vi.fn() }));
vi.mock("@/server/repositories/users.repository", () => ({
  activeUserRole: vi.fn(),
}));

const { isOfficeOnly } = await import("./proxy");

/**
 * A teacher's half of the portal, as the phone app draws it.
 *
 * The sidebar hides the office's pages, but a hidden link is not a rule — this
 * is the rule. Nested routes count: `/staff/12/edit` is as much the office's as
 * `/staff`.
 */
describe("the office's pages", () => {
  it("lets a teacher through to their own work", () => {
    for (const path of [
      "/dashboard",
      "/students",
      /* Reading a child's record, and the day's care on it — a teacher's own
         work. Writing the record is not: see the list below. */
      "/students/12",
      "/students/12/medication-log",
      "/attendance",
      "/media",
      "/daily-activity",
      "/seizures",
      "/incidents",
      "/documents",
      "/notes",
      "/questionnaire",
      "/goal-assessment",
      "/goal-assessment/week",
      "/calendar",
      "/campaigns",
      "/messages",
      "/my-attendance",
      "/my-payroll",
      "/payroll",
      "/settings",
    ]) {
      expect(isOfficeOnly(path), path).toBe(false);
    }
  });

  it("turns a teacher away from the office's", () => {
    for (const path of [
      "/rooms",
      "/rooms/4/edit",
      "/rooms/history",
      "/parents",
      "/parents/9",
      "/staff",
      "/staff/3/edit",
      "/shifts",
      "/shifts/new",
      "/goal-assessment/setup",
      "/goal-assessment/ai",
      "/custom-events",
      "/types",
      "/goals",
      "/jobs/2",
      "/candidates",
      "/fundraising/events/new",
      "/roles",
      "/logs",
      /* Enrolling a child and editing the record are the office's, as on the
         phone — a teacher is shown neither screen there. */
      "/students/new",
      "/students/12/edit",
    ]) {
      expect(isOfficeOnly(path), path).toBe(true);
    }
  });
});
