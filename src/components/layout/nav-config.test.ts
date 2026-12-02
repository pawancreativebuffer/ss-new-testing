import { describe, expect, it } from "vitest";

import { ROLE } from "@/config/constants";

import {
  filterNavForAccess,
  SCHOOL_ADMIN_NAV,
  type NavAccessContext,
} from "./nav-config";

/**
 * Locks in the per-role portal sidebar.
 *
 * The map is the phone app's, section for section and tab for tab, because the
 * two products are the same school on two devices. What each role may *reach*
 * is the app's rule set as well: the office keeps the roster, the staff list,
 * the rooms and the questionnaire; a teacher gets their own children, their own
 * day and their own file.
 */
function visibleTopLevel(ctx: NavAccessContext): string[] {
  return filterNavForAccess(SCHOOL_ADMIN_NAV, ctx).flatMap((g) =>
    g.items.map((i) => i.label),
  );
}

/** Every tab a role can reach, section by section. */
function tabsOf(ctx: NavAccessContext, section: string): string[] {
  const item = filterNavForAccess(SCHOOL_ADMIN_NAV, ctx)
    .flatMap((g) => g.items)
    .find((i) => i.label === section);
  return (item?.tabs ?? []).map((t) => t.label);
}

const OFFICE_SECTIONS = [
  "Dashboard",
  "Student Management",
  "Staff Management",
  "Messages",
  "Media",
  "Daily Activity",
  "Seizures & Incidents",
  "School Office",
  "Goals & Assessment",
  "Events & Schedule",
  "Campaigns",
  "Roles Management",
  "Settings",
  // The web's own work, under its own heading.
  "Fundraising",
  "Jobs",
  "Logs",
];

describe("filterNavForAccess — sections and their tabs", () => {
  it("School Admin (role 5) sees every section, in the app's order", () => {
    expect(
      visibleTopLevel({ role: ROLE.SCHOOL_ADMIN, isPartTimeTeacher: false }),
    ).toEqual(OFFICE_SECTIONS);
  });

  it("gives the office every tab in each section", () => {
    const ctx = { role: ROLE.SCHOOL_ADMIN, isPartTimeTeacher: false };
    expect(tabsOf(ctx, "Student Management")).toEqual([
      "Students",
      "Parents",
      "Attendance",
    ]);
    expect(tabsOf(ctx, "Staff Management")).toEqual([
      "Staff List",
      "Attendance",
      "Payroll",
      "Shifts",
    ]);
    expect(tabsOf(ctx, "Seizures & Incidents")).toEqual([
      "Seizures",
      "Incidents",
    ]);
    expect(tabsOf(ctx, "School Office")).toEqual([
      "Rooms",
      "Documents",
      "Notes",
      "Questionnaire",
    ]);
    expect(tabsOf(ctx, "Goals & Assessment")).toEqual([
      "Weekly Sheet",
      "Assessments",
      "Goal Setup",
    ]);
    expect(tabsOf(ctx, "Events & Schedule")).toEqual([
      "School Calendar",
      "Custom Event",
    ]);
  });

  it("a Teacher (role 2) gets the app's teacher map", () => {
    const ctx = { role: ROLE.TEACHER, isPartTimeTeacher: false };
    expect(visibleTopLevel(ctx)).toEqual([
      "Dashboard",
      "Student Management",
      "Messages",
      "Media",
      "Daily Activity",
      "Seizures & Incidents",
      "School Office",
      "Goals & Assessment",
      "Events & Schedule",
      "Campaigns",
      "My Profile",
      "Settings",
    ]);

    // Staff Management is the office's; their own days are My Profile — the
    // app's three pages, and Shifts is not one of them.
    expect(visibleTopLevel(ctx)).not.toContain("Staff Management");
    expect(tabsOf(ctx, "My Profile")).toEqual([
      "Profile",
      "My Attendance",
      "My Payroll",
    ]);

    // The roster is theirs to read — the server hands them their own rooms —
    // and the families behind it are not.
    expect(tabsOf(ctx, "Student Management")).toEqual([
      "Students",
      "Attendance",
    ]);

    // Both halves of the health section, as on the phone.
    expect(tabsOf(ctx, "Seizures & Incidents")).toEqual([
      "Seizures",
      "Incidents",
    ]);

    // Rooms are the office's register; the rest of the shelf is shared.
    expect(tabsOf(ctx, "School Office")).toEqual([
      "Documents",
      "Notes",
      "Questionnaire",
    ]);

    // Goals are recorded by a teacher, written by the office.
    expect(tabsOf(ctx, "Goals & Assessment")).toEqual([
      "Weekly Sheet",
      "Assessments",
    ]);
    expect(tabsOf(ctx, "Events & Schedule")).toEqual(["School Calendar"]);

    expect(visibleTopLevel(ctx)).not.toContain("Roles Management");
    expect(visibleTopLevel(ctx)).not.toContain("Logs");
    expect(visibleTopLevel(ctx)).not.toContain("Fundraising");
  });

  it("a section opens on the first tab its viewer may see", () => {
    const office = filterNavForAccess(SCHOOL_ADMIN_NAV, {
      role: ROLE.SCHOOL_ADMIN,
      isPartTimeTeacher: false,
    })
      .flatMap((g) => g.items)
      .find((i) => i.label === "School Office");
    expect(office?.href).toBe("/rooms");

    const teacher = filterNavForAccess(SCHOOL_ADMIN_NAV, {
      role: ROLE.TEACHER,
      isPartTimeTeacher: false,
    })
      .flatMap((g) => g.items)
      .find((i) => i.label === "School Office");
    // Not /rooms — a teacher cannot open the school's room register.
    expect(teacher?.href).toBe("/documents");
  });

  it("a part-time Teacher keeps Messages, as the phone app gives them", () => {
    const labels = visibleTopLevel({
      role: ROLE.TEACHER,
      isPartTimeTeacher: true,
    });
    expect(labels).toContain("Messages");
    expect(labels).toContain("Daily Activity");
  });

  it("drops a section whose every tab is hidden", () => {
    const labels = visibleTopLevel({
      role: ROLE.TEACHER,
      isPartTimeTeacher: false,
    });
    // Staff Management has no tab a teacher may open.
    expect(labels).not.toContain("Staff Management");
  });
});

describe("filterNavForAccess — a written role", () => {
  const levels = Object.fromEntries(
    [
      "dashboard",
      "students",
      "parents",
      "student_attendance",
      "staff",
      "payroll",
      "goal_week",
      "goal_assessments",
      "goal_setup",
    ].map((key) => [key, "none" as const]),
  );

  const nav = (granted: Record<string, "read" | "write">) =>
    filterNavForAccess(SCHOOL_ADMIN_NAV, {
      role: ROLE.CUSTOM,
      isPartTimeTeacher: false,
      levels: { ...levels, ...granted },
    }).flatMap((group) => group.items);

  it("shows only what the role opens, and the person's own file and settings", () => {
    const items = nav({ student_attendance: "write" });
    expect(items.map((i) => i.label)).toEqual([
      "Student Management",
      "My Profile",
      "Settings",
    ]);
  });

  it("gives the person their own file, and the office's Payroll only with Read", () => {
    const tabs = (granted: Record<string, "read" | "write">) =>
      nav(granted)
        .find((i) => i.label === "My Profile")
        ?.tabs?.map((t) => t.label);
    expect(tabs({})).toEqual(["Profile", "My Attendance", "My Payroll"]);
    /* The office's Payroll list asks for Read on Payroll. */
    const staffTabs = (granted: Record<string, "read" | "write">) =>
      nav(granted)
        .find((i) => i.label === "Staff Management")
        ?.tabs?.map((t) => t.label);
    expect(staffTabs({})).toBeUndefined();
    expect(staffTabs({ payroll: "read" })).toEqual(["Payroll"]);
    /* With the office's Payroll, My Payroll would be a second link to the
       same page — both lit at once — so it goes. */
    expect(tabs({ payroll: "read" })).toEqual(["Profile", "My Attendance"]);
  });

  it("keeps a section for one tab, opening on that tab", () => {
    const section = nav({ student_attendance: "write" }).find(
      (i) => i.label === "Student Management",
    );
    expect(section?.tabs?.map((t) => t.label)).toEqual(["Attendance"]);
    expect(section?.href).toBe("/attendance");
  });

  it("does not read the account-type lists on the entries", () => {
    /* Goal Setup is listed for the office only; a written role that opens it
       sees it. */
    const goals = nav({ goal_setup: "write" }).find(
      (i) => i.label === "Goals & Assessment",
    );
    expect(goals?.tabs?.map((t) => t.label)).toEqual(["Goal Setup"]);
  });
});
