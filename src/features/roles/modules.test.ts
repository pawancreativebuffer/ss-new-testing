import { describe, expect, it } from "vitest";

import {
  ACCESS_MODULES,
  everything,
  firstAllowedPath,
  moduleForPath,
  pageAllowed,
  pageFallback,
  pageNeeds,
} from "./modules";

describe("moduleForPath", () => {
  it("finds a module by its page and the pages under it", () => {
    expect(moduleForPath("/students")).toBe("students");
    expect(moduleForPath("/students/12/edit")).toBe("students");
  });

  it("lets the longest prefix win", () => {
    expect(moduleForPath("/staff")).toBe("staff");
    expect(moduleForPath("/staff/attendance")).toBe("staff_attendance");
    expect(moduleForPath("/goal-assessment")).toBe("goal_assessments");
    expect(moduleForPath("/goal-assessment/week")).toBe("goal_week");
    expect(moduleForPath("/goal-assessment/setup")).toBe("goal_setup");
  });

  it("does not match on a shared start of a word", () => {
    expect(moduleForPath("/staffing")).toBeNull();
  });

  it("claims nothing it does not know", () => {
    expect(moduleForPath("/somewhere-new")).toBeNull();
  });
});

describe("pageAllowed", () => {
  const none = everything("none");

  it("opens a page whose module the role reaches", () => {
    expect(
      pageAllowed("/attendance", { ...none, student_attendance: "read" }),
    ).toBe(true);
  });

  it("shuts a page whose module is no access", () => {
    expect(pageAllowed("/rooms", none)).toBe(false);
  });

  it("keeps a page no module claims shut", () => {
    expect(pageAllowed("/somewhere-new", everything("admin"))).toBe(false);
  });

  it("always opens a person's own settings, notifications and staff file", () => {
    expect(pageAllowed("/settings", none)).toBe(true);
    expect(pageAllowed("/notifications", none)).toBe(true);
    expect(pageAllowed("/my-profile", none)).toBe(true);
    expect(pageAllowed("/my-attendance", none)).toBe(true);
    expect(pageAllowed("/payroll", none)).toBe(true);
  });

  it("asks Write for a form that adds or changes a record", () => {
    const read = { ...none, notes: "read" as const, rooms: "read" as const };
    expect(pageAllowed("/notes", read)).toBe(true);
    expect(pageAllowed("/notes/12", read)).toBe(true);
    expect(pageAllowed("/notes/new", read)).toBe(false);
    expect(pageAllowed("/notes/12/edit", read)).toBe(false);
    expect(pageAllowed("/rooms/4/edit", read)).toBe(false);
    const write = { ...none, notes: "write" as const };
    expect(pageAllowed("/notes/new", write)).toBe(true);
    expect(pageAllowed("/notes/12/edit", write)).toBe(true);
  });

  it("asks Admin for the office's own page inside a module", () => {
    const write = { ...none, goal_assessments: "write" as const };
    expect(pageAllowed("/goal-assessment", write)).toBe(true);
    expect(pageAllowed("/goal-assessment/ai", write)).toBe(false);
    const admin = { ...none, goal_assessments: "admin" as const };
    expect(pageAllowed("/goal-assessment/ai", admin)).toBe(true);
  });

  it("does not take a record called new for a form", () => {
    expect(pageNeeds("/fundraising/events/news-night")).toBe("read");
    expect(pageNeeds("/notes/new")).toBe("write");
  });
});

describe("pageFallback", () => {
  const none = everything("none");

  it("sends a form back to what it was opened from", () => {
    const read = { ...none, notes: "read" as const };
    expect(pageFallback("/notes/new", read)).toBe("/notes");
    expect(pageFallback("/notes/12/edit", read)).toBe("/notes/12");
  });

  it("sends a page of an unreached module to the first page reached", () => {
    expect(pageFallback("/payroll", { ...none, notes: "read" })).toBe("/notes");
    expect(pageFallback("/payroll/new", { ...none, notes: "read" })).toBe(
      "/notes",
    );
  });
});

describe("firstAllowedPath", () => {
  it("lands on the first module the role reaches, in menu order", () => {
    expect(
      firstAllowedPath({
        ...everything("none"),
        notes: "write",
        rooms: "read",
      }),
    ).toBe("/rooms");
  });

  it("falls back to settings when the role reaches no page", () => {
    expect(firstAllowedPath(everything("none"))).toBe("/settings");
  });

  it("knows every module", () => {
    expect(ACCESS_MODULES.length).toBe(27);
  });

  it("never gives a role the Roles page — roles are School Admin's", () => {
    expect(ACCESS_MODULES.some((m) => m.key === "roles")).toBe(false);
    expect(pageAllowed("/roles", everything("admin"))).toBe(false);
  });
});
