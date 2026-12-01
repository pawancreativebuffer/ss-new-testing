"use server";

/**
 * Server actions for the Fundraising portal (Events + Website Donations). All authenticate via
 * the session cookie and the school-portal roles, mirroring legacy `schoolManagementAccess`.
 */
import { revalidatePath } from "next/cache";

import { ROUTES } from "@/config/routes";
import { fileOrKey } from "@/server/http";
import { officeUser, staffUser } from "@/server/rbac/guards";
import type { PageResult } from "@/server/repositories/_shared";
import { takeUploadedKey } from "@/server/storage/uploads";
import type { AccessLevel } from "@/features/roles/modules";
import type { AuthUser } from "@/types";

import { eventFormSchema, eventImageFieldSchema } from "./schemas";
import {
  clearEventImage,
  createEvent,
  deleteSponsoredImage,
  listEvents,
  listWebsiteDonations,
  setEventStatus,
  updateEvent,
  type EventFiles,
} from "./services/fundraising.service";
import type { EventListItem, WebsiteDonationItem } from "./types";

type ActionResult =
  | { ok: true; id?: number; slug?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

const EMPTY_PAGE = {
  items: [],
  page: 1,
  pageSize: 10,
  total: 0,
  totalPages: 1,
};

/** Staff — or a written role with Read on Fundraising. */
async function requireSchoolUser(): Promise<AuthUser | null> {
  return staffUser("fundraising", "read");
}

/**
 * The fundraising site, and the money that came through it, are the office's.
 *
 * Saving an event writes the pages the public sees — its banners, its donation
 * block, its sponsors — and the donations list is donors' names, emails and
 * amounts. Fundraising is office-only in the sidebar and `/fundraising` is
 * office-only in `src/proxy.ts`; these actions admitted every portal role. The
 * two event lists are left as they were: those events are published on the
 * public website anyway.
 */
async function requireOfficeUser(
  /* Removing is Admin for a written role; adding and changing is Write. */
  needed: AccessLevel = "write",
): Promise<AuthUser | null> {
  /* The office — or a written role with Write on Fundraising. The donations
     list, being donors' details, asks the same. */
  return officeUser("fundraising", needed);
}

/** What a teacher is told when they reach for fundraising. */
const OFFICE_ONLY = "Only the office can change fundraising.";

function fieldErrorsFrom(
  issues: readonly { path: PropertyKey[]; message: string }[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of issues) {
    const key = i.path.map(String).join(".");
    if (key && !out[key]) out[key] = i.message;
  }
  return out;
}

function fileOrNull(value: FormDataEntryValue | null): File | null {
  return value instanceof File && value.size > 0 ? value : null;
}

/* --------------------------------- events -------------------------------- */

export async function listLiveEventsAction(
  input: unknown,
): Promise<PageResult<EventListItem>> {
  const user = await requireSchoolUser();
  if (!user) return EMPTY_PAGE;
  const q = (input ?? {}) as {
    page?: number;
    pageSize?: number;
    search?: string;
    sortBy?: string;
    sortDir?: "asc" | "desc";
  };
  return listEvents(1, {
    page: q.page ?? 1,
    pageSize: q.pageSize ?? 10,
    search: q.search,
    sortBy: q.sortBy,
    sortDir: q.sortDir,
  });
}

export async function listPastEventsAction(
  input: unknown,
): Promise<PageResult<EventListItem>> {
  const user = await requireSchoolUser();
  if (!user) return EMPTY_PAGE;
  const q = (input ?? {}) as {
    page?: number;
    pageSize?: number;
    search?: string;
    sortBy?: string;
    sortDir?: "asc" | "desc";
  };
  return listEvents(0, {
    page: q.page ?? 1,
    pageSize: q.pageSize ?? 10,
    search: q.search,
    sortBy: q.sortBy,
    sortDir: q.sortDir,
  });
}

/** Create (id null) or update an event. The form posts FormData: `payload` JSON + image files. */
export async function saveEventAction(
  id: number | null,
  formData: FormData,
): Promise<ActionResult> {
  /* Editing an event is Write on Fundraising; a new one is Admin. */
  const user = await requireOfficeUser(id ? "write" : "admin");
  if (!user) return { ok: false, error: OFFICE_ONLY };

  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("payload") ?? "{}"));
  } catch {
    return {
      ok: false,
      error: "We could not read what was sent. Please try again.",
    };
  }
  const parsed = eventFormSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }

  /*
   * Every image here may be bytes or a key: the browser uploads straight to S3
   * and sends `<field>_key`, and an older form still posting the file works
   * unchanged.
   */
  const galleryKeys = await Promise.all(
    formData.getAll("sponsored_by_key").map(takeUploadedKey),
  );
  const files: EventFiles = {
    background_image: await fileOrKey(formData, "background_image"),
    banner_image: await fileOrKey(formData, "banner_image"),
    banner_image2: await fileOrKey(formData, "banner_image2"),
    donation_image: await fileOrKey(formData, "donation_image"),
    sponsored_by: [
      ...formData
        .getAll("sponsored_by")
        .map(fileOrNull)
        .filter((f): f is File => f !== null),
      ...galleryKeys
        .filter((k): k is string => k !== null)
        .map((key) => ({ key })),
    ],
  };

  if (id) {
    const res = await updateEvent(id, parsed.data, files, user.id);
    if (!res)
      return {
        ok: false,
        error: "We could not find that event. It may have been removed.",
      };
    revalidatePath(ROUTES.schoolAdmin.fundraisingLiveEvents);
    revalidatePath(ROUTES.schoolAdmin.fundraisingPastEvents);
    revalidatePath(ROUTES.schoolAdmin.fundraisingEventDetail(res.slug));
    return { ok: true, id, slug: res.slug };
  }

  const created = await createEvent(parsed.data, files, user.id);
  revalidatePath(ROUTES.schoolAdmin.fundraisingLiveEvents);
  return { ok: true, id: created.id, slug: created.slug };
}

export async function setEventStatusAction(
  id: number,
  status: number,
): Promise<ActionResult> {
  const user = await requireOfficeUser("admin");
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const ok = await setEventStatus(id, status, user.id);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that event. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.fundraisingLiveEvents);
  revalidatePath(ROUTES.schoolAdmin.fundraisingPastEvents);
  return { ok: true };
}

export async function clearEventImageAction(
  id: number,
  field: unknown,
): Promise<ActionResult> {
  const user = await requireOfficeUser();
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const parsed = eventImageFieldSchema.safeParse(field);
  if (!parsed.success)
    return {
      ok: false,
      error:
        "That image type is not supported. Please choose a JPG, PNG or WebP.",
    };
  const ok = await clearEventImage(id, parsed.data);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that event. It may have been removed.",
    };
  return { ok: true };
}

export async function deleteSponsoredImageAction(
  imageId: number,
): Promise<ActionResult> {
  const user = await requireOfficeUser("admin");
  if (!user) return { ok: false, error: OFFICE_ONLY };
  await deleteSponsoredImage(imageId);
  return { ok: true };
}

/* --------------------------- website donations --------------------------- */

export async function listWebsiteDonationsAction(
  input: unknown,
): Promise<PageResult<WebsiteDonationItem>> {
  const user = await requireOfficeUser();
  if (!user) return EMPTY_PAGE;
  const q = (input ?? {}) as {
    page?: number;
    pageSize?: number;
    search?: string;
    sortBy?: string;
    sortDir?: "asc" | "desc";
  };
  return listWebsiteDonations({
    page: q.page ?? 1,
    pageSize: q.pageSize ?? 10,
    search: q.search,
    sortBy: q.sortBy,
    sortDir: q.sortDir,
  });
}
