import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/repositories/rbac.repository", () => ({}));

const { mergeAccess } = await import("./access");

describe("mergeAccess", () => {
  it("gives nothing for no roles", () => {
    expect(mergeAccess([])).toEqual({});
  });

  it("leaves out modules at none", () => {
    expect(
      mergeAccess([
        {
          scope: "rooms",
          access: [{ module: "students", level: "none", scope: null }],
        },
      ]),
    ).toEqual({});
  });

  it("takes the higher level and its role's scope", () => {
    const map = mergeAccess([
      {
        scope: "all",
        access: [{ module: "students", level: "read", scope: null }],
      },
      {
        scope: "assigned",
        access: [{ module: "students", level: "write", scope: null }],
      },
    ]);
    expect(map.students).toEqual({ level: "write", scope: "assigned" });
  });

  it("takes the broader scope when the levels match", () => {
    const map = mergeAccess([
      {
        scope: "assigned",
        access: [{ module: "notes", level: "write", scope: null }],
      },
      {
        scope: "rooms",
        access: [{ module: "notes", level: "write", scope: null }],
      },
    ]);
    expect(map.notes).toEqual({ level: "write", scope: "rooms" });
  });

  it("lets one screen's scope override the role's", () => {
    const map = mergeAccess([
      {
        scope: "assigned",
        access: [{ module: "student_attendance", level: "read", scope: "all" }],
      },
    ]);
    expect(map.student_attendance).toEqual({ level: "read", scope: "all" });
  });

  it("treats an unknown level or scope as none", () => {
    const map = mergeAccess([
      {
        scope: "everywhere",
        access: [
          { module: "a", level: "superuser", scope: null },
          { module: "b", level: "read", scope: null },
        ],
      },
    ]);
    expect(map).toEqual({ b: { level: "read", scope: "none" } });
  });
});
