/**
 * Zod schemas for the Rooms feature — shared by the web form, server actions, and the
 * `/api/room` route handlers.
 */
import { z } from "zod";

import { ROOM_TYPE } from "@/config/constants";
import { paginationSchema } from "@/lib/validations";

const optionalText = z.string().trim().max(255).optional().nullable();

/**
 * Optional non-negative integer from a form (`""` → undefined).
 *
 * The `.optional()` has to be on the inner schema, not outside the preprocess.
 * Written the other way round, an empty box became `undefined` and was then
 * handed to `z.coerce.number()` all the same — `Number(undefined)` is NaN — so
 * every room whose age range was left empty failed to validate. The form set
 * the complaint on four boxes that show no message, and pressing Save did
 * nothing at all: no error, no save, no explanation.
 */
const optionalAge = (max: number, message: string) =>
  z.preprocess(
    (v) => (v === "" || v === null || v === undefined ? undefined : v),
    z.coerce.number().int().min(0).max(max, message).optional(),
  );

/*
 * Two digits of years, as the phone's boxes allow, and months short of a year.
 * Nothing stopped either: a room read "240yr – 88yr 6mo", a band nobody could
 * be inside.
 */
const optionalYears = optionalAge(99, "Years run from 0 to 99");
const optionalMonths = optionalAge(
  11,
  "Months run from 0 to 11 — use the years for anything longer",
);

/** Months since birth for one end of the band, or null when it is left empty. */
function ageInMonths(
  years: number | undefined,
  months: number | undefined,
): number | null {
  if (years === undefined && months === undefined) return null;
  return (years ?? 0) * 12 + (months ?? 0);
}

export const roomFormSchema = z
  .object({
    name: z.string().trim().min(1, "Room name is required"),
    /*
     * 1 = Full Time, 0 = Part Time. No default: an update that does not mention
     * the type is not asking for Full Time — it used to turn every Part Time room
     * it touched into a full-time one, which changes who may be in it.
     */
    room_type: z.coerce
      .number()
      .int()
      /* One of the two, and nothing else. The column is a TINYINT, so 9999 was a
       500 — and a 5 saved cleanly and then belonged to neither picker, which is
       a room nobody can find. */
      .min(ROOM_TYPE.PART_TIME)
      .max(ROOM_TYPE.FULL_TIME)
      .optional(),
    capacity: optionalText,
    start_year: optionalYears,
    start_month: optionalMonths,
    end_year: optionalYears,
    end_month: optionalMonths,
  })
  .superRefine((room, ctx) => {
    const from = ageInMonths(room.start_year, room.start_month);
    const to = ageInMonths(room.end_year, room.end_month);
    if (from !== null && to !== null && from > to) {
      ctx.addIssue({
        code: "custom",
        path: ["end_year"],
        message: "The age range ends before it starts",
      });
    }
  });
export type RoomFormInput = z.infer<typeof roomFormSchema>;

export const roomListQuerySchema = paginationSchema.extend({
  /** Which list to show — active rooms or the soft-deleted (inactive) ones. */
  view: z.enum(["active", "inactive"]).default("active"),
});
export type RoomListQuery = z.infer<typeof roomListQuerySchema>;

/** Query for the global room assignment-history page (optional room filter). */
export const roomHistoryQuerySchema = paginationSchema.extend({
  room: z.coerce.number().int().positive().optional(),
});
export type RoomHistoryQuery = z.infer<typeof roomHistoryQuerySchema>;

/**
 * Who is in a room, set from the room's own screen.
 *
 * Both lists are optional and each one, when given, is the whole list: what is
 * sent is who is in the room afterwards. Sending neither changes nothing.
 *
 * The caps are the point of the arrays being bounded at all: neither list had
 * one, so a single call could name every id in the school — and since each list
 * replaces the room wholesale, that call both empties every other room and
 * writes thousands of assignment rows. A room holds a class, not a district;
 * `ROOM_MEMBER_LIMIT` is far above any real room and far below a sweep.
 */
export const ROOM_MEMBER_LIMIT = 200;

export const roomMembersSchema = z.object({
  room_id: z.coerce.number().int().positive(),
  kid_ids: z
    .array(z.coerce.number().int().positive())
    .max(ROOM_MEMBER_LIMIT, "That is more students than a room can hold.")
    .optional(),
  teacher_ids: z
    .array(z.coerce.number().int().positive())
    .max(ROOM_MEMBER_LIMIT, "That is more staff than a room can hold.")
    .optional(),
});
export type RoomMembersInput = z.infer<typeof roomMembersSchema>;
