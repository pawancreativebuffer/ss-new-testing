import "server-only";

/**
 * Who the school expects, and on which days.
 *
 * The children with a room of their own, and whether a day is one the school
 * is open — read by the weekly sheet's roster, the goal reminders and the
 * staff register. Nobody is marked absent from here: a child is absent only
 * when a member of staff says so.
 *
 * A school day is a weekday inside one of the year's quarters. Nothing is
 * claimed about the summer, the winter break or a Saturday: no quarter covers
 * them.
 */
import { ROOM_TYPE } from "@/config/constants";
import { db } from "@/server/db";

import { isWeekend } from "../lib/absence-window";

/** Midnight UTC for a `YYYY-MM-DD` — how every date column here is written. */
function dateAt(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

/** Is this day one the school was actually open on? */
export async function isSchoolDay(day: string): Promise<boolean> {
  if (isWeekend(day)) return false;
  const at = dateAt(day);
  const quarter = await db.goal_quarters.findFirst({
    where: {
      deleted_at: null,
      start_date: { lte: at },
      end_date: { gte: at },
    },
    select: { id: true },
  });
  return quarter !== null;
}

/**
 * The children with a room of their own.
 *
 * A child with no full-time room has no register to be missing from — they are
 * usually mid-enrolment — and a part-time group is joined from that room, so it
 * is the full-time link that says "this child comes here".
 */
export async function expectedKidIds(): Promise<number[]> {
  const rooms = await db.rooms.findMany({
    where: { room_type: ROOM_TYPE.FULL_TIME, deleted_at: null },
    select: { id: true },
  });
  if (rooms.length === 0) return [];

  const links = await db.room_kids.findMany({
    where: { room_id: { in: rooms.map((r) => r.id) }, deleted_at: null },
    select: { user_id: true },
  });
  const ids = [...new Set(links.map((l) => Number(l.user_id)).filter(Boolean))];
  if (ids.length === 0) return [];

  /* Children who have left the school are not marked absent from it. */
  const live = await db.kids.findMany({
    where: { id: { in: ids.map((id) => BigInt(id)) }, deleted_at: null },
    select: { id: true },
  });
  return live.map((k) => Number(k.id));
}
