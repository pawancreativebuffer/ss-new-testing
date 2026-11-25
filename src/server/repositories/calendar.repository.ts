import "server-only";

import { db } from "@/server/db";
/**
 * Data access for Calendar — `calendars` (JSON `data`) + `custom_calendar_events` (legend) +
 * `app_events` (CLAUDE.md §6). Both calendars and custom events are soft-deleted.
 */
import type { Prisma } from "@/generated/prisma/client";

import {
  resolveOrderBy,
  skipTake,
  type PageParams,
  type SortParams,
} from "./_shared";

/* --------------------------------- calendars -------------------------------- */

export async function listCalendars(
  activeOnly: boolean,
  page: PageParams,
  sort?: SortParams,
) {
  const where: Prisma.calendarsWhereInput = {
    deleted_at: null,
    ...(activeOnly ? { status: 1 } : {}),
  };
  const orderBy = resolveOrderBy<Prisma.calendarsOrderByWithRelationInput>(
    sort,
    {
      status: (dir) => ({ status: dir }),
      modified: (dir) => ({ updated_at: dir }),
    },
    { id: "desc" },
  );
  const [rows, total] = await Promise.all([
    db.calendars.findMany({
      where,
      orderBy,
      ...skipTake(page),
    }),
    db.calendars.count({ where }),
  ]);
  return { rows, total };
}

export function findCalendar(id: number) {
  return db.calendars.findFirst({
    where: { id: BigInt(id), deleted_at: null },
  });
}

export async function createCalendar(userId: number, data: string) {
  const now = new Date();
  const row = await db.calendars.create({
    data: {
      user_id: BigInt(userId),
      data,
      status: 0,
      created_at: now,
      updated_at: now,
    },
    select: { id: true },
  });
  return Number(row.id);
}

export function updateCalendarData(id: number, data: string) {
  return db.calendars.update({
    where: { id: BigInt(id) },
    data: { data, updated_at: new Date() },
  });
}

/**
 * Makes one calendar the active one — and only one.
 *
 * Activating switches every other calendar off in the same transaction, which
 * is what the legacy `activeDeactiveCalendar` does: it sets `status = 0` on
 * `id != this` before setting this one to 1. A school runs one year at a time,
 * and `latest` answers with a single calendar, so two active ones only meant
 * the app silently picked whichever was newer.
 *
 * Deactivating touches nothing else — the school is then left with no active
 * calendar, which is a state the app already shows.
 */
export function setCalendarStatus(id: number, status: number) {
  const now = new Date();
  if (status !== 1) {
    return db.calendars.update({
      where: { id: BigInt(id) },
      data: { status, updated_at: now },
    });
  }
  return db.$transaction([
    db.calendars.updateMany({
      where: { id: { not: BigInt(id) }, status: 1, deleted_at: null },
      data: { status: 0, updated_at: now },
    }),
    db.calendars.update({
      where: { id: BigInt(id) },
      data: { status: 1, updated_at: now },
    }),
  ]);
}

export function softDeleteCalendar(id: number, actorId: number | null) {
  return db.calendars.update({
    where: { id: BigInt(id) },
    data: {
      deleted_at: new Date(),
      deleted_by: actorId ? BigInt(actorId) : null,
    },
  });
}

/* ------------------------------ custom events ------------------------------ */
//
// Two separate states, and they are not the same thing:
//
//   `deleted_at`   — deactivated. Out of the calendar legend, still listed in
//                    the Inactive tab, and one tap from being active again.
//   `archived_at`  — deleted. Out of the app altogether, Inactive tab included.
//                    The row stays: past calendars are marked with its slug,
//                    and this app never erases anything.
//
// Archived rows carry both, so anything that already filtered on `deleted_at`
// keeps working; only the Inactive tab needs to say `archived_at: null` as well.

/** Never listed anywhere in the app once deleted. */
const notArchived = { archived_at: null } as const;

export async function listCustomEvents(includeDeleted: boolean) {
  return db.custom_calendar_events.findMany({
    where: includeDeleted ? notArchived : { deleted_at: null, ...notArchived },
    orderBy: { id: "desc" },
  });
}

/** Paginated custom events for the Active / Inactive tabs (legacy index DataTable). */
export async function listCustomEventsPaginated(
  view: "active" | "inactive",
  search: string | undefined,
  page: PageParams,
  sort?: SortParams,
) {
  const where: Prisma.custom_calendar_eventsWhereInput = {
    deleted_at: view === "inactive" ? { not: null } : null,
    ...notArchived,
    ...(search ? { label: { contains: search } } : {}),
  };
  const orderBy =
    resolveOrderBy<Prisma.custom_calendar_eventsOrderByWithRelationInput>(
      sort,
      { label: (dir) => ({ label: dir }) },
      { id: "desc" },
    );
  const [rows, total] = await Promise.all([
    db.custom_calendar_events.findMany({
      where,
      orderBy,
      ...skipTake(page),
    }),
    db.custom_calendar_events.count({ where }),
  ]);
  return { rows, total };
}

export function activeCustomEvents() {
  return db.custom_calendar_events.findMany({
    where: { deleted_at: null, ...notArchived },
    orderBy: { id: "desc" },
  });
}

export function findCustomEvent(id: number) {
  return db.custom_calendar_events.findFirst({
    where: { id: BigInt(id), ...notArchived },
  });
}

export async function createCustomEvent(
  data: Prisma.custom_calendar_eventsUncheckedCreateInput,
) {
  const row = await db.custom_calendar_events.create({
    data,
    select: { id: true },
  });
  return Number(row.id);
}

export function updateCustomEvent(
  id: number,
  data: Prisma.custom_calendar_eventsUncheckedUpdateInput,
) {
  return db.custom_calendar_events.update({ where: { id: BigInt(id) }, data });
}

export function softDeleteCustomEvent(id: number, actorId: number | null) {
  return db.custom_calendar_events.update({
    where: { id: BigInt(id) },
    data: { deleted_at: new Date(), deleted_by: actorId ?? null },
  });
}

export function restoreCustomEvent(id: number) {
  return db.custom_calendar_events.update({
    where: { id: BigInt(id) },
    data: { deleted_at: null, deleted_by: null },
  });
}

/**
 * Takes an event type out of the app for good — the Inactive tab included.
 *
 * Still not an erase: the row stays where it is, so a day marked with it in a
 * past calendar keeps meaning something to anyone reading the database. It
 * simply stops being offered, listed, or drawn.
 */
export function archiveCustomEvent(id: number) {
  return db.custom_calendar_events.update({
    where: { id: BigInt(id) },
    data: { archived_at: new Date() },
  });
}
