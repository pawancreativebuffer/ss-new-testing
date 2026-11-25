import { beforeEach, describe, expect, it, vi } from "vitest";

import { ROLE } from "@/config/constants";
import type { AuthUser } from "@/types";

/*
 * The doors and the questions behind them, with the database replaced by a
 * table of roles held in memory. The rule under test is who gets through —
 * the built-in roles exactly as before, a written role by its level alone.
 */
vi.mock("server-only", () => ({}));

const session = vi.hoisted(() => ({ user: null as AuthUser | null }));
vi.mock("@/server/auth/session", () => ({
  getCurrentUser: vi.fn(async () => session.user),
}));

class Redirect extends Error {}
vi.mock("next/navigation", () => ({
  redirect: vi.fn((to: string) => {
    throw new Redirect(to);
  }),
}));

const db = vi.hoisted(() => ({
  /** role id → { scope, access rows } */
  roles: new Map<
    number,
    {
      scope: string;
      access: { module: string; level: string; scope: string | null }[];
    }
  >(),
  /** user id → role ids in force */
  held: new Map<number, number[]>(),
  /** legacy users.role → built-in role id */
  builtIn: new Map<number, number>(),
  roomKids: [] as number[],
  ownKids: [] as number[],
  /** children assigned to the person by name */
  assignedKids: [] as number[],
  reads: 0,
  /** when roles last changed, in ms */
  stamp: 0,
}));

vi.mock("@/server/repositories/rbac.repository", () => ({
  accessStamp: vi.fn(async () => db.stamp),
  activeRoleIdsForUser: vi.fn(async (userId: number) => {
    db.reads += 1;
    return db.held.get(userId) ?? [];
  }),
  findSystemRoleForLegacy: vi.fn(async (legacy: number) => {
    db.reads += 1;
    const id = db.builtIn.get(legacy);
    return id === undefined ? null : { id: BigInt(id) };
  }),
  findRole: vi.fn(async (id: number) => {
    const role = db.roles.get(id);
    return role ? { id: BigInt(id), scope: role.scope } : null;
  }),
  accessForRoles: vi.fn(async (ids: number[]) =>
    ids.flatMap((id) =>
      (db.roles.get(id)?.access ?? []).map((row) => ({
        role_id: BigInt(id),
        ...row,
      })),
    ),
  ),
}));

vi.mock("@/server/repositories/attendance.repository", () => ({
  roomKidIdsForTeacherUser: vi.fn(async () => db.roomKids),
  kidsForParent: vi.fn(async () =>
    db.ownKids.map((id) => ({ id: BigInt(id) })),
  ),
}));

vi.mock("@/server/repositories/assignments.repository", () => ({
  assignedKidIds: vi.fn(async () => db.assignedKids),
}));

const { staffUser, officeUser } = await import("./guards");
const { clearAccessCache, kidScopeFor, officeCan, accessFor } =
  await import("./access");

let nextId = 1000;
function person(role: number): AuthUser {
  return { id: nextId++, role } as AuthUser;
}

/** A written role with these levels, held by a new person. */
function writtenRole(
  levels: Record<string, string>,
  scope = "all",
  perScreen: Record<string, string> = {},
): AuthUser {
  const roleId = nextId++;
  db.roles.set(roleId, {
    scope,
    access: Object.entries(levels).map(([module, level]) => ({
      module,
      level,
      scope: perScreen[module] ?? null,
    })),
  });
  const user = person(ROLE.CUSTOM);
  db.held.set(user.id, [roleId]);
  return user;
}

beforeEach(() => {
  clearAccessCache();
  session.user = null;
  db.reads = 0;
  db.roomKids = [];
  db.ownKids = [];
  db.assignedKids = [];
  db.stamp = 0;
  vi.useRealTimers();
});

describe("staffUser — the school-portal door", () => {
  it("sends nobody signed in to the login page", async () => {
    await expect(staffUser("students")).rejects.toThrow(Redirect);
  });

  it("lets the built-in staff through whatever the screen", async () => {
    for (const role of [ROLE.TEACHER, ROLE.SCHOOL_ADMIN]) {
      session.user = person(role);
      expect(await staffUser("payroll", "admin")).toBe(session.user);
    }
  });

  it("turns a parent and the other built-in roles away", async () => {
    for (const role of [
      ROLE.PARENT,
      ROLE.KID,
      ROLE.FRONTEND_USER,
      ROLE.FUNDRAISING,
    ]) {
      session.user = person(role);
      expect(await staffUser("students")).toBeNull();
      expect(await staffUser(null)).toBeNull();
    }
  });

  it("lets a written role through by its level on the screen", async () => {
    session.user = writtenRole({ students: "read", incidents: "write" });
    expect(await staffUser("students", "read")).toBe(session.user);
    expect(await staffUser("students", "write")).toBeNull();
    expect(await staffUser("incidents", "write")).toBe(session.user);
    expect(await staffUser("incidents", "admin")).toBeNull();
    expect(await staffUser("payroll", "read")).toBeNull();
  });

  it("lets a written role reach a person's own work", async () => {
    session.user = writtenRole({});
    expect(await staffUser(null)).toBe(session.user);
  });

  it("gives a written role holding no roles today nothing", async () => {
    session.user = person(ROLE.CUSTOM);
    expect(await staffUser("dashboard", "read")).toBeNull();
  });
});

describe("officeUser — the office door", () => {
  it("lets School Admin through and nobody else built in", async () => {
    session.user = person(ROLE.SCHOOL_ADMIN);
    expect(await officeUser("staff")).toBe(session.user);
    for (const role of [ROLE.TEACHER, ROLE.PARENT]) {
      session.user = person(role);
      expect(await officeUser("staff", "read")).toBeNull();
    }
  });

  it("asks a written role for Admin unless the action says less", async () => {
    session.user = writtenRole({ staff: "write" });
    expect(await officeUser("staff")).toBeNull();
    expect(await officeUser("staff", "write")).toBe(session.user);
  });
});

describe("officeCan", () => {
  it("answers School Admin yes and a teacher no, whatever the level", async () => {
    expect(
      await officeCan(person(ROLE.SCHOOL_ADMIN), "incidents", "admin"),
    ).toBe(true);
    expect(await officeCan(person(ROLE.TEACHER), "incidents", "read")).toBe(
      false,
    );
  });

  it("answers a written role by its level", async () => {
    const user = writtenRole({ incidents: "admin", media: "read" });
    expect(await officeCan(user, "incidents", "admin")).toBe(true);
    expect(await officeCan(user, "media", "write")).toBe(false);
  });
});

describe("kidScopeFor", () => {
  it("reaches every child under the all scope", async () => {
    expect(
      await kidScopeFor(writtenRole({ students: "read" }), "students"),
    ).toBeUndefined();
  });

  it("reaches the children in the person's rooms", async () => {
    db.roomKids = [3, 4];
    expect(
      await kidScopeFor(writtenRole({ students: "read" }, "rooms"), "students"),
    ).toEqual([3, 4]);
  });

  it("reaches a parent's own children", async () => {
    db.ownKids = [7];
    expect(
      await kidScopeFor(
        writtenRole({ students: "read" }, "own_children"),
        "students",
      ),
    ).toEqual([7]);
  });

  it("reaches the children assigned to them by name", async () => {
    db.assignedKids = [4, 11];
    expect(
      await kidScopeFor(
        writtenRole({ students: "read" }, "assigned"),
        "students",
      ),
    ).toEqual([4, 11]);
  });

  it("reaches nobody for none, or a screen at no access", async () => {
    expect(
      await kidScopeFor(writtenRole({ students: "read" }, "none"), "students"),
    ).toEqual([]);
    expect(
      await kidScopeFor(writtenRole({ students: "read" }), "incidents"),
    ).toEqual([]);
  });

  it("lets one screen narrow the role's scope", async () => {
    db.roomKids = [9];
    const user = writtenRole({ students: "read", incidents: "read" }, "all", {
      incidents: "rooms",
    });
    expect(await kidScopeFor(user, "students")).toBeUndefined();
    expect(await kidScopeFor(user, "incidents")).toEqual([9]);
  });
});

describe("accessFor", () => {
  it("reads a built-in role from its seeded system role", async () => {
    const roleId = nextId++;
    db.roles.set(roleId, {
      scope: "rooms",
      access: [{ module: "students", level: "write", scope: null }],
    });
    db.builtIn.set(ROLE.TEACHER, roleId);
    expect(await accessFor(person(ROLE.TEACHER))).toEqual({
      students: { level: "write", scope: "rooms" },
    });
  });

  it("asks the database again only once roles have changed", async () => {
    vi.useFakeTimers({ now: new Date(2026, 10, 18, 10, 0, 0) });
    const user = writtenRole({ students: "read" });
    await accessFor(user);
    await accessFor(user);
    expect(db.reads).toBe(1);

    /* An office change on another server: nothing here was cleared. */
    vi.advanceTimersByTime(5_000);
    db.stamp = Date.now();
    db.held.set(user.id, []);
    vi.advanceTimersByTime(1_000);
    expect(await accessFor(user)).toEqual({});
    expect(db.reads).toBe(2);
    vi.advanceTimersByTime(1_000);
    await accessFor(user);
    await accessFor(user);
    expect(db.reads).toBe(2);

    clearAccessCache();
    await accessFor(user);
    expect(db.reads).toBe(3);
  });

  it("does not trust an entry read within the second of a change", async () => {
    vi.useFakeTimers({ now: new Date(2026, 10, 18, 10, 0, 0, 200) });
    db.stamp = new Date(2026, 10, 18, 10, 0, 0).getTime();
    const user = writtenRole({ students: "read" });
    await accessFor(user);
    vi.advanceTimersByTime(1_000);
    await accessFor(user);
    expect(db.reads).toBe(2);
  });

  it("reads again when the day turns, which can start or end a role", async () => {
    vi.useFakeTimers({ now: new Date(2026, 10, 18, 23, 59, 50) });
    const user = writtenRole({ students: "read" });
    await accessFor(user);
    vi.advanceTimersByTime(20_000);
    await accessFor(user);
    expect(db.reads).toBe(2);
  });
});
