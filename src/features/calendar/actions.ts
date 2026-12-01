"use server";

/**
 * Server actions for the Calendar feature (web UI). Authenticates via the session cookie and
 * enforces the school-portal roles, then delegates to the calendar service. Mirrors the legacy
 * `CalendarController` + `CustomCalendarEventController` (CLAUDE.md §6).
 */
import { revalidatePath } from "next/cache";

import { ROLE, type CalendarLegendEntry } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { can } from "@/server/rbac/access";
import { officeUser, staffUser } from "@/server/rbac/guards";
import type { PageResult } from "@/server/repositories/_shared";
import type { AccessLevel } from "@/features/roles/modules";
import type { AuthUser } from "@/types";

import {
  calendarFormSchema,
  calendarListQuerySchema,
  calendarStatusSchema,
  calendarUpdateSchema,
  customEventListQuerySchema,
  customEventStoreSchema,
  customEventUpdateSchema,
} from "./schemas";
import {
  createCalendar,
  createCustomEvent,
  deleteCalendar,
  deleteCustomEvent,
  getDetailLegend,
  listCalendars,
  listCustomEvents,
  listCustomEventsPage,
  listLegend,
  restoreCustomEvent,
  setCalendarStatus,
  updateCalendar,
  updateCustomEvent,
} from "./services/calendar.service";
import type { CalendarListItem, CustomEventItem } from "./types";

type ActionResult =
  | { ok: true; id?: number }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

/**
 * Staff — or a written role with `needed` on one of `modules`: the calendar
 * reads its legend from Custom events, so either screen opens it.
 */
async function requireSchoolUser(
  modules: string[] = ["calendar"],
  needed: AccessLevel = "read",
): Promise<AuthUser | null> {
  const user = await staffUser(null);
  if (!user || user.role !== ROLE.CUSTOM) return user;
  for (const screen of modules) {
    if (await can(user, screen, needed)) return user;
  }
  return null;
}

/**
 * Calendar/custom-event writes are the office's. The legacy portal kept them to School Admin
 * (`CalendarController::index`); Admin owns the account and does everything School Admin does.
 */
/**
 * The office — or a written role with Write on the screen being written:
 * School calendar for events, Custom events for the legend.
 */
async function requireSchoolAdmin(
  module: "calendar" | "custom_events" = "calendar",
  /* Removing is Admin for a written role; adding and changing is Write. */
  needed: AccessLevel = "write",
): Promise<AuthUser | null> {
  return officeUser(module, needed);
}

function fieldErrorsFrom(
  fieldErrors: Record<string, string[]>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(fieldErrors)) if (v[0]) out[k] = v[0];
  return out;
}

/* --------------------------------- calendars -------------------------------- */

export async function listCalendarsAction(
  input: unknown,
): Promise<PageResult<CalendarListItem>> {
  const user = await requireSchoolUser();
  if (!user)
    return { items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 };
  const query = calendarListQuerySchema.parse(input ?? {});
  /* Every calendar, for everyone who may open the page — the app is answered
     that way (`/api/school-calendar/list` passes `activeOnly: false`), and the
     web was hiding the inactive ones from admins and teachers, so the same
     person saw two different lists on two devices. */
  return listCalendars(query, false);
}

export async function createCalendarAction(
  input: unknown,
): Promise<ActionResult> {
  const user = await requireSchoolAdmin();
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  const parsed = calendarFormSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(
        parsed.error.flatten().fieldErrors as Record<string, string[]>,
      ),
    };
  }
  const id = await createCalendar(parsed.data, user.id);
  revalidatePath(ROUTES.schoolAdmin.calendar);
  return { ok: true, id };
}

export async function updateCalendarAction(
  input: unknown,
): Promise<ActionResult> {
  const user = await requireSchoolAdmin();
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  const parsed = calendarUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(
        parsed.error.flatten().fieldErrors as Record<string, string[]>,
      ),
    };
  }
  const ok = await updateCalendar(parsed.data, user.id);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that calendar. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.calendar);
  return { ok: true, id: parsed.data.id };
}

export async function setCalendarStatusAction(
  input: unknown,
): Promise<ActionResult> {
  const user = await requireSchoolAdmin("calendar", "admin");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  const parsed = calendarStatusSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: "Please check the details and try again." };
  const ok = await setCalendarStatus(
    parsed.data.id,
    parsed.data.status,
    user.id,
  );
  if (!ok)
    return {
      ok: false,
      error: "We could not find that calendar. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.calendar);
  return { ok: true };
}

export async function deleteCalendarAction(id: number): Promise<ActionResult> {
  const user = await requireSchoolAdmin("calendar", "admin");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  const ok = await deleteCalendar(id, user.id);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that calendar. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.calendar);
  return { ok: true };
}

/* ------------------------------ custom events ------------------------------ */

export async function listCustomEventsAction(): Promise<CustomEventItem[]> {
  const user = await requireSchoolUser(["calendar", "custom_events"]);
  if (!user) return [];
  return listCustomEvents(true);
}

export async function listCustomEventsPageAction(
  input: unknown,
): Promise<PageResult<CustomEventItem>> {
  const user = await requireSchoolUser(["custom_events"]);
  if (!user)
    return { items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 };
  const query = customEventListQuerySchema.parse(input ?? {});
  return listCustomEventsPage(query);
}

export async function listLegendAction(): Promise<CustomEventItem[]> {
  const user = await requireSchoolUser(["calendar", "custom_events"]);
  if (!user) return [];
  return listLegend();
}

/**
 * The whole colour key — the fixed markers plus the school's own.
 *
 * The form used to offer the custom events alone, so the first and last day of
 * school could be read off a calendar but never marked on one.
 */
export async function legendEntriesAction(): Promise<CalendarLegendEntry[]> {
  const user = await requireSchoolUser(["calendar", "custom_events"]);
  if (!user) return [];
  return getDetailLegend();
}

export async function createCustomEventAction(
  input: unknown,
): Promise<ActionResult> {
  const user = await requireSchoolAdmin("custom_events");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  const parsed = customEventStoreSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(
        parsed.error.flatten().fieldErrors as Record<string, string[]>,
      ),
    };
  }
  const id = await createCustomEvent(parsed.data, user.id);
  revalidatePath(ROUTES.schoolAdmin.customEvents);
  return { ok: true, id };
}

export async function updateCustomEventAction(
  input: unknown,
): Promise<ActionResult> {
  const user = await requireSchoolAdmin("custom_events");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  const parsed = customEventUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(
        parsed.error.flatten().fieldErrors as Record<string, string[]>,
      ),
    };
  }
  const ok = await updateCustomEvent(parsed.data, user.id);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that event. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.customEvents);
  return { ok: true, id: parsed.data.id };
}

export async function deleteCustomEventAction(
  id: number,
): Promise<ActionResult> {
  const user = await requireSchoolAdmin("custom_events", "admin");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  const ok = await deleteCustomEvent(id, user.id);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that event. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.customEvents);
  return { ok: true };
}

export async function restoreCustomEventAction(
  id: number,
): Promise<ActionResult> {
  const user = await requireSchoolAdmin("custom_events", "admin");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  const ok = await restoreCustomEvent(id, user.id);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that event. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.customEvents);
  return { ok: true };
}
