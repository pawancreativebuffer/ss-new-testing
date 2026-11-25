import { describe, expect, it } from "vitest";

import {
  ROOM_MEMBER_LIMIT,
  roomFormSchema,
  roomMembersSchema,
} from "./schemas";

/**
 * A room without an age range is an ordinary room.
 *
 * Most rooms here are not grouped by age, so the four age boxes are usually
 * empty — and an empty box used to fail validation with "expected number,
 * received NaN". The complaint landed on fields that show no message, so Save
 * did nothing and said nothing: no room could be added or edited unless
 * somebody happened to fill in an age range.
 */
describe("the room form", () => {
  const base = {
    name: "Sunflower room",
    room_type: "1",
    capacity: "8",
    start_year: "",
    start_month: "",
    end_year: "",
    end_month: "",
  };

  it("accepts a room with no age range at all", () => {
    const result = roomFormSchema.safeParse(base);
    expect(
      result.success
        ? []
        : result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
    ).toEqual([]);
  });

  it("keeps an age range that was filled in", () => {
    const result = roomFormSchema.safeParse({
      ...base,
      start_year: "2",
      start_month: "6",
      end_year: "4",
      end_month: "0",
    });
    expect(result.success && result.data.start_year).toBe(2);
    expect(result.success && result.data.end_month).toBe(0);
  });

  it("still refuses an age that is not a number", () => {
    const result = roomFormSchema.safeParse({ ...base, start_year: "two" });
    expect(result.success).toBe(false);
  });
});

/**
 * A room holds a class, not the school.
 *
 * Neither list had a ceiling, and each list sent is the whole list — so one
 * call naming every kid id both emptied every other room and made the caller
 * the teacher of record for the lot. The cap is far above any real room.
 */
describe("who is in a room", () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

  it("accepts a roomful", () => {
    const result = roomMembersSchema.safeParse({
      room_id: 3,
      kid_ids: ids(24),
      teacher_ids: [7],
    });
    expect(result.success).toBe(true);
  });

  it("accepts a list sent as nothing at all", () => {
    const result = roomMembersSchema.safeParse({ room_id: 3 });
    expect(result.success && result.data.kid_ids).toBeUndefined();
  });

  it("refuses a list longer than a room", () => {
    const result = roomMembersSchema.safeParse({
      room_id: 3,
      kid_ids: ids(ROOM_MEMBER_LIMIT + 1),
    });
    expect(result.success).toBe(false);
  });

  it("refuses an oversized staff list too", () => {
    const result = roomMembersSchema.safeParse({
      room_id: 3,
      teacher_ids: ids(ROOM_MEMBER_LIMIT + 1),
    });
    expect(result.success).toBe(false);
  });
});

/**
 * The bug this covers: nothing bounded the age band, so a room was saved as
 * "240yr – 88yr 6mo" — older than anyone, and ending before it starts.
 */
describe("the age band", () => {
  const base = { name: "Sunflower room", room_type: "1" };

  it("refuses a band that ends before it starts", () => {
    const result = roomFormSchema.safeParse({
      ...base,
      start_year: "240",
      end_year: "88",
      end_month: "6",
    });
    expect(result.success).toBe(false);
    const flipped = roomFormSchema.safeParse({
      ...base,
      start_year: "5",
      end_year: "2",
    });
    expect(flipped.success).toBe(false);
  });

  it("refuses twelve months or a three-digit year", () => {
    expect(
      roomFormSchema.safeParse({ ...base, start_month: "12" }).success,
    ).toBe(false);
    expect(roomFormSchema.safeParse({ ...base, end_year: "100" }).success).toBe(
      false,
    );
  });

  it("keeps a band of equal ends, and one with only one end", () => {
    expect(
      roomFormSchema.safeParse({ ...base, start_year: "3", end_year: "3" })
        .success,
    ).toBe(true);
    expect(roomFormSchema.safeParse({ ...base, start_year: "3" }).success).toBe(
      true,
    );
  });
});
