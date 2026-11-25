import "server-only";

/**
 * Calendar business logic — school calendars (a JSON `data` blob with special days),
 * activation, and the custom-event legend (CLAUDE.md §6). Reproduces the legacy
 * `CalendarController` + `CustomCalendarEventController`: one calendar can be Active at a time;
 * `data` round-trips unknown keys from the legacy builder. The visual calendar grid editor is a
 * later UI concern — the portal edits the structured subset (title, session, special days).
 */
import { CALENDAR_LEGEND, type CalendarLegendEntry } from "@/config/constants";
import { formatDate } from "@/lib/format";
import { logActivity } from "@/server/audit";
import { auditDiff, type FieldChange } from "@/server/audit/diff";
import { pageResult, type PageResult } from "@/server/repositories/_shared";
import * as repo from "@/server/repositories/calendar.repository";

import type {
  CalendarFormInput,
  CalendarUpdateInput,
  CustomEventStoreInput,
  CustomEventUpdateInput,
} from "../schemas";
import type {
  CalendarData,
  CalendarDetail,
  CalendarListItem,
  CustomEventItem,
} from "../types";

function parseData(raw: string | null): CalendarData {
  if (!raw) return {};
  try {
    return JSON.parse(raw) as CalendarData;
  } catch {
    return {};
  }
}

function eventCount(data: CalendarData): number {
  if (!data.specialDays) return 0;
  return Object.values(data.specialDays).reduce(
    (sum, types) => sum + (Array.isArray(types) ? types.length : 0),
    0,
  );
}

/** Build the stored `data` JSON from the structured form, preserving unknown keys. */
function buildData(
  input: CalendarFormInput,
  existing: CalendarData = {},
): CalendarData {
  const specialDays: Record<string, string[]> = {};
  for (const sd of input.special_days) specialDays[sd.date] = sd.types;
  return {
    ...existing,
    title: input.title,
    session: input.session ?? existing.session ?? "",
    first_day_of_school:
      input.first_day_of_school ?? existing.first_day_of_school ?? undefined,
    specialDays,
  };
}

/**
 * What an edit did to a calendar: its own details old → new, and how many
 * days were marked differently (the days themselves are too many to list).
 */
function calendarChanges(
  before: CalendarData,
  after: CalendarData,
): FieldChange[] {
  const { specialDays: daysBefore = {}, ...restBefore } = before;
  const { specialDays: daysAfter = {}, ...restAfter } = after;
  const fields = auditDiff(
    restBefore as Record<string, unknown>,
    restAfter as Record<string, unknown>,
  );
  const dates = new Set([
    ...Object.keys(daysBefore),
    ...Object.keys(daysAfter),
  ]);
  const moved = [...dates].filter(
    (date) =>
      JSON.stringify(daysBefore[date] ?? []) !==
      JSON.stringify(daysAfter[date] ?? []),
  ).length;
  if (moved > 0)
    fields.push({
      field: "special_days",
      label: "Days marked differently",
      from: null,
      to: String(moved),
    });
  return fields;
}

/* --------------------------------- calendars -------------------------------- */

export async function listCalendars(
  query: {
    page: number;
    pageSize: number;
    sortBy?: string;
    sortDir?: "asc" | "desc";
  },
  activeOnly: boolean,
): Promise<PageResult<CalendarListItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const { rows, total } = await repo.listCalendars(activeOnly, page, {
    sortBy: query.sortBy,
    sortDir: query.sortDir,
  });
  const items: CalendarListItem[] = rows.map((c) => {
    const data = parseData(c.data);
    return {
      id: Number(c.id),
      title: data.title ?? null,
      session: data.session ?? null,
      event_count: eventCount(data),
      status: c.status,
      last_modified: c.updated_at ? formatDate(c.updated_at) : null,
    };
  });
  return pageResult(items, total, page);
}

export async function getCalendar(id: number): Promise<CalendarDetail | null> {
  const c = await repo.findCalendar(id);
  if (!c) return null;
  const data = parseData(c.data);
  return {
    id: Number(c.id),
    status: c.status,
    title: data.title ?? null,
    session: data.session ?? null,
    first_day_of_school: data.first_day_of_school ?? null,
    special_days: Object.entries(data.specialDays ?? {}).map(
      ([date, types]) => ({
        date,
        types: Array.isArray(types) ? types : [],
      }),
    ),
    data,
  };
}

export async function createCalendar(
  input: CalendarFormInput,
  actorId: number,
): Promise<number> {
  const data = buildData(input);
  const id = await repo.createCalendar(actorId, JSON.stringify(data));
  await logActivity({
    actorId,
    model: "Calendar",
    modelId: id,
    action: "created",
  });
  return id;
}

export async function updateCalendar(
  input: CalendarUpdateInput,
  actorId: number,
): Promise<boolean> {
  const existing = await repo.findCalendar(input.id);
  if (!existing) return false;
  const before = parseData(existing.data);
  const data = buildData(input, before);
  await repo.updateCalendarData(input.id, JSON.stringify(data));
  await logActivity({
    actorId,
    model: "Calendar",
    modelId: input.id,
    action: "updated",
    changes: { fields: calendarChanges(before, data) },
  });
  return true;
}

export async function setCalendarStatus(
  id: number,
  status: number,
  actorId: number,
): Promise<boolean> {
  const existing = await repo.findCalendar(id);
  if (!existing) return false;
  // One active calendar at a time: activating this one switches the rest off,
  // as `activeDeactiveCalendar` has always done. See the repository.
  await repo.setCalendarStatus(id, status);
  await logActivity({
    actorId,
    model: "Calendar",
    modelId: id,
    action: "updated",
    changes: {
      fields: [
        {
          field: "status",
          label: "Status",
          from: existing.status === 1 ? "Active" : "Inactive",
          to: status === 1 ? "Active" : "Inactive",
        },
      ],
    },
  });
  return true;
}

export async function deleteCalendar(
  id: number,
  actorId: number,
): Promise<boolean> {
  const existing = await repo.findCalendar(id);
  if (!existing) return false;
  await repo.softDeleteCalendar(id, actorId);
  await logActivity({
    actorId,
    model: "Calendar",
    modelId: id,
    action: "deleted",
  });
  return true;
}

/** The active calendar (legacy `getLatestCalendar`) — for the API + payroll. */
export async function getActiveCalendar(): Promise<CalendarDetail | null> {
  const { rows } = await repo.listCalendars(true, { page: 1, pageSize: 1 });
  const first = rows[0];
  return first ? getCalendar(Number(first.id)) : null;
}

/* ------------------------------ custom events ------------------------------ */

function mapCustomEvent(row: {
  id: bigint;
  label: string;
  color: string;
  type: string;
  deleted_at: Date | null;
}): CustomEventItem {
  return {
    id: Number(row.id),
    label: row.label,
    color: row.color,
    type: row.type,
    is_deleted: row.deleted_at != null,
  };
}

/** Derive the `type` slug from a label (legacy `generateTypeFromLabel`): camelCase, no spaces. */
function generateTypeFromLabel(label: string): string {
  const words = label.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const pascal = words
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join("");
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

export async function listCustomEvents(
  includeDeleted: boolean,
): Promise<CustomEventItem[]> {
  const rows = await repo.listCustomEvents(includeDeleted);
  return rows.map(mapCustomEvent);
}

/** Paginated custom events for the Active / Inactive tabs (legacy index DataTable). */
export async function listCustomEventsPage(query: {
  page: number;
  pageSize: number;
  search?: string;
  view: "active" | "inactive";
  sortBy?: string;
  sortDir?: "asc" | "desc";
}): Promise<PageResult<CustomEventItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const { rows, total } = await repo.listCustomEventsPaginated(
    query.view,
    query.search,
    page,
    { sortBy: query.sortBy, sortDir: query.sortDir },
  );
  return pageResult(rows.map(mapCustomEvent), total, page);
}

export async function listLegend(): Promise<CustomEventItem[]> {
  const rows = await repo.activeCustomEvents();
  return rows.map(mapCustomEvent);
}

/**
 * Full legend for the calendar detail/builder views: the predefined `CALENDAR_LEGEND`
 * merged with active custom events (legacy `predefinedEvents->merge($customEvents)`).
 */
export async function getDetailLegend(): Promise<CalendarLegendEntry[]> {
  const customEvents = await repo.activeCustomEvents();
  const custom: CalendarLegendEntry[] = customEvents.map((e) => ({
    type: e.type,
    label: e.label,
    color: e.color,
  }));
  return [...CALENDAR_LEGEND, ...custom];
}

export async function createCustomEvent(
  input: CustomEventStoreInput,
  actorId: number,
): Promise<number> {
  const now = new Date();
  const id = await repo.createCustomEvent({
    label: input.label,
    color: input.color,
    type: generateTypeFromLabel(input.label),
    created_at: now,
    updated_at: now,
  });
  await logActivity({
    actorId,
    model: "CustomCalendarEvent",
    modelId: id,
    action: "created",
  });
  return id;
}

export async function updateCustomEvent(
  input: CustomEventUpdateInput,
  actorId: number,
): Promise<boolean> {
  const existing = await repo.findCustomEvent(input.id);
  if (!existing) return false;
  // Legacy keeps the original `type` on update — only label + color change.
  await repo.updateCustomEvent(input.id, {
    label: input.label,
    color: input.color,
    updated_at: new Date(),
  });
  await logActivity({
    actorId,
    model: "CustomCalendarEvent",
    modelId: input.id,
    action: "updated",
    changes: {
      fields: auditDiff(existing as unknown as Record<string, unknown>, {
        label: input.label,
        color: input.color,
      }),
    },
  });
  return true;
}

export async function deleteCustomEvent(
  id: number,
  actorId: number,
): Promise<boolean> {
  const existing = await repo.findCustomEvent(id);
  if (!existing) return false;
  await repo.softDeleteCustomEvent(id, actorId);
  await logActivity({
    actorId,
    model: "CustomCalendarEvent",
    modelId: id,
    action: "deleted",
  });
  return true;
}

export async function restoreCustomEvent(
  id: number,
  actorId: number,
): Promise<boolean> {
  const existing = await repo.findCustomEvent(id);
  if (!existing) return false;
  await repo.restoreCustomEvent(id);
  await logActivity({
    actorId,
    model: "CustomCalendarEvent",
    modelId: id,
    action: "restored",
  });
  return true;
}

/** What deleting an event type can answer with — the route turns it into a status. */
export type ArchiveCustomEventResult = "ok" | "not-found" | "still-active";

/**
 * Deletes an event type: out of the Inactive tab and out of the app.
 *
 * Only a type already deactivated can be given to this — deleting is the step
 * after that one, not a shortcut past it, and a type still in the legend is one
 * calendars are being marked with today. Nothing is erased either way; see
 * `archiveCustomEvent` in the repository for what "deleted" means here.
 */
export async function archiveCustomEvent(
  id: number,
  actorId: number,
): Promise<ArchiveCustomEventResult> {
  const existing = await repo.findCustomEvent(id);
  if (!existing) return "not-found";
  if (existing.deleted_at == null) return "still-active";
  await repo.archiveCustomEvent(id);
  await logActivity({
    actorId,
    model: "CustomCalendarEvent",
    modelId: id,
    action: "deleted",
  });
  return "ok";
}
