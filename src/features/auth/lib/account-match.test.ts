import { describe, expect, it } from "vitest";

import { ROLE } from "@/config/constants";

import {
  accountsOnSide,
  existingAccountNote,
  otherSide,
  phoneKey,
  sideOfRole,
  type AccountCandidate,
  type ExistingAccount,
} from "./account-match";

/**
 * The bugs these cover, all of them real:
 *
 *  - a teacher enrolled her own child, the enrolment looked her up by email and
 *    role 7, found nothing, and opened a second account — so the office held
 *    two records of one woman and nobody was told;
 *  - the same woman's second child was enrolled with her work address instead,
 *    which opened a *third* account; login takes the oldest, so she signed in
 *    and one of her children was simply not there;
 *  - the switch matched on the phone number while enrolment matched on the
 *    email, so an account that could be detected could not always be switched
 *    into. One rule now answers both, which is what these lock down.
 */

const teacher: AccountCandidate = {
  id: 10,
  name: "Rohit Sharma",
  role: ROLE.TEACHER,
  phone: "3059151525",
  email: "rohit@school.org",
};

/** The same woman's parent account, as the school first typed her number. */
const parent: AccountCandidate = {
  id: 44,
  name: "Rohit Sharma",
  role: ROLE.PARENT,
  phone: "(305) 915-1525",
  email: "rohit.home@gmail.com",
};

const kid: AccountCandidate = {
  id: 7,
  name: "Aarav Sharma",
  role: ROLE.KID,
  phone: "3059151525",
  email: null,
};

const everyone = [kid, teacher, parent];

describe("phoneKey", () => {
  it("reads every shape the school writes a number in as one key", () => {
    expect(phoneKey("(305) 915-1525")).toBe("3059151525");
    expect(phoneKey("1-305-915-1525")).toBe("3059151525");
    expect(phoneKey("+1 305 915 1525")).toBe("3059151525");
  });

  it("leaves a number that is not a US one alone", () => {
    expect(phoneKey("449151525")).toBe("449151525");
    expect(phoneKey(null)).toBe("");
  });
});

describe("sideOfRole", () => {
  it("puts every staff role on the staff side", () => {
    expect(sideOfRole(ROLE.TEACHER)).toBe("staff");
    expect(sideOfRole(ROLE.SCHOOL_ADMIN)).toBe("staff");
  });

  it("takes no side for a role that never holds a second account", () => {
    expect(sideOfRole(ROLE.KID)).toBeNull();
    /* The legacy Admin (1) does not sign in to this app. */
    expect(sideOfRole(1)).toBeNull();
    expect(sideOfRole(ROLE.FRONTEND_USER)).toBeNull();
    expect(sideOfRole(null)).toBeNull();
  });

  it("crosses over, both ways", () => {
    expect(otherSide("staff")).toBe("parent");
    expect(otherSide("parent")).toBe("staff");
  });
});

describe("accountsOnSide", () => {
  it("finds the teacher behind a parent being added, on the number alone", () => {
    const found = accountsOnSide(
      "staff",
      { phone: "(305) 915-1525", email: "someone.else@gmail.com" },
      everyone,
    );
    expect(found).toEqual([{ account: teacher, matchedOn: "phone" }]);
  });

  it("finds the parent behind a staff member being added", () => {
    const found = accountsOnSide("parent", { phone: "3059151525" }, everyone);
    expect(found).toEqual([{ account: parent, matchedOn: "phone" }]);
  });

  it("never answers with an account on the side it was asked about", () => {
    // Two staff accounts on one number are a duplicate to clean up, not a
    // second role — which is why each side is asked for by name.
    const found = accountsOnSide("parent", { phone: teacher.phone }, [teacher]);
    expect(found).toEqual([]);
  });

  it("ignores a child account that carries the family's number", () => {
    const found = accountsOnSide("parent", { phone: kid.phone }, [kid]);
    expect(found).toEqual([]);
    expect(accountsOnSide("staff", { phone: kid.phone }, [kid])).toEqual([]);
  });

  it("still finds the family whose number has changed, by their address", () => {
    const found = accountsOnSide(
      "parent",
      { phone: "7869990000", email: "ROHIT.HOME@gmail.com" },
      everyone,
    );
    expect(found).toEqual([{ account: parent, matchedOn: "email" }]);
  });

  it("prefers the number over the address when both answer", () => {
    const olderOnEmail: AccountCandidate = {
      id: 2,
      name: "Rohit (work address)",
      role: ROLE.PARENT,
      phone: "7869990000",
      email: "rohit@school.org",
    };
    const found = accountsOnSide(
      "parent",
      { phone: parent.phone, email: "rohit@school.org" },
      [olderOnEmail, parent],
    );
    expect(found.map((m) => m.account.id)).toEqual([44, 2]);
    expect(found[0]?.matchedOn).toBe("phone");
  });

  it("puts the oldest account first — the one login opens", () => {
    const newer: AccountCandidate = { ...parent, id: 90 };
    const found = accountsOnSide("parent", { phone: parent.phone }, [
      newer,
      parent,
    ]);
    expect(found.map((m) => m.account.id)).toEqual([44, 90]);
  });

  it("recognises nobody from half a number", () => {
    expect(accountsOnSide("staff", { phone: "30591" }, everyone)).toEqual([]);
    expect(accountsOnSide("staff", {}, everyone)).toEqual([]);
  });

  it("does not treat a blank address as something two people share", () => {
    const nobody: AccountCandidate = {
      id: 3,
      name: "No contact",
      role: ROLE.PARENT,
      phone: null,
      email: null,
    };
    expect(accountsOnSide("parent", { email: "" }, [nobody])).toEqual([]);
  });
});

/**
 * The sentence the office actually reads. It is a statement and not a
 * complaint — the form still saves — so it has to be plain about what will and
 * will not change, and it must never read a number or an address back out.
 */
describe("existingAccountNote", () => {
  const staffAccount: ExistingAccount = {
    id: 61,
    name: "Rohit Sharma",
    role: ROLE.TEACHER,
    role_label: "Staff",
    side: "staff",
    matched_on: "phone",
  };

  const parentAccount: ExistingAccount = {
    id: 404,
    name: "Asha Patel",
    role: ROLE.PARENT,
    role_label: "Parent",
    side: "parent",
    matched_on: "phone",
  };

  it("tells the office the new parent already works here", () => {
    expect(existingAccountNote(staffAccount)).toBe(
      "Rohit Sharma already works at the school as Staff. Saving this will not change their staff record.",
    );
  });

  it("tells the office the new staff member is already a parent", () => {
    expect(existingAccountNote(parentAccount)).toBe(
      "Asha Patel is already a parent at the school. Saving this will not change their family record.",
    );
  });

  it("says nothing at all when there is nobody — the ordinary case", () => {
    expect(existingAccountNote(null)).toBeNull();
    expect(existingAccountNote(undefined)).toBeNull();
  });

  it("still reads as a sentence for a record with no name on it", () => {
    expect(existingAccountNote({ ...staffAccount, name: "  " })).toBe(
      "This person already works at the school as Staff. Saving this will not change their staff record.",
    );
  });

  it("never repeats a number or an address back at the form", () => {
    const note = existingAccountNote(staffAccount) ?? "";
    expect(note).not.toMatch(/\d/);
    expect(note).not.toContain("@");
  });
});
