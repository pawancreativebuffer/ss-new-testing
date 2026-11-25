import "server-only";

/**
 * Fundraising portal business logic (CLAUDE.md §4, Phase 10) — legacy
 * `schoolManagement\{EventController,FundraisingController}`.
 *
 * Covers Event management (live/past lists, create/edit, activate/deactivate, detail totals)
 * and the Website Donations ("All Donators") report. Sold-ticket/sponsorship/casino reports,
 * the public event microsite and the Stripe multi-item cart are later Phase-10 slices.
 */
import { uploadUrl } from "@/lib/format";
import { iso, num } from "@/lib/serialize";
import { logActivity } from "@/server/audit";
import { auditDiff, namedChange } from "@/server/audit/diff";
import {
  pageResult,
  type PageParams,
  type PageResult,
} from "@/server/repositories/_shared";
import * as donationRepo from "@/server/repositories/donations.repository";
import * as repo from "@/server/repositories/fundraising.repository";
import { saveUpload, type Uploadable } from "@/server/storage";

import type { EventFormInput } from "./../schemas";
import type {
  EventDetail,
  EventImageField,
  EventListItem,
  EventTotals,
  WebsiteDonationItem,
} from "./../types";

/* --------------------------------- events -------------------------------- */

function toListItem(
  r: NonNullable<Awaited<ReturnType<typeof repo.findEventById>>>,
): EventListItem {
  return {
    id: Number(r.id),
    name: r.name,
    slug: r.slug,
    date: iso(r.date),
    status: r.status,
    created_at: iso(r.created_at),
  };
}

/** Live (`status = 1`) or past (`status = 0`) events, server-paginated. */
export async function listEvents(
  status: number,
  query: {
    page: number;
    pageSize: number;
    search?: string;
    sortBy?: string;
    sortDir?: "asc" | "desc";
  },
): Promise<PageResult<EventListItem>> {
  const page: PageParams = { page: query.page, pageSize: query.pageSize };
  const { rows, total } = await repo.listEvents(status, query.search, page, {
    sortBy: query.sortBy,
    sortDir: query.sortDir,
  });
  return pageResult(rows.map(toListItem), total, page);
}

async function toDetail(
  r: NonNullable<Awaited<ReturnType<typeof repo.findEventById>>>,
): Promise<EventDetail> {
  const images = await repo.listSponsoredImages(Number(r.id));
  return {
    id: Number(r.id),
    name: r.name,
    slug: r.slug,
    date: iso(r.date),
    start_time: r.start_time,
    end_time: r.end_time,
    time: r.time,
    address: r.address,
    city: r.city,
    state: r.state,
    country: r.country,
    zip_code: r.zip_code,
    goal_total_amount: num(r.goal_total_amount),
    main_heading: r.main_heading,
    sub_heading: r.sub_heading,
    donation_text: r.donation_text,
    background_image: r.background_image,
    background_image_url: uploadUrl(r.background_image),
    banner_image: r.banner_image,
    banner_image_url: uploadUrl(r.banner_image),
    banner_image2: r.banner_image2,
    banner_image2_url: uploadUrl(r.banner_image2),
    donation_image: r.donation_image,
    donation_image_url: uploadUrl(r.donation_image),
    status: r.status,
    created_at: iso(r.created_at),
    sponsored_images: images.map((img) => ({
      id: Number(img.id),
      image: img.image_name,
      url: uploadUrl(img.image_name),
    })),
  };
}

export async function getEventBySlug(
  slug: string,
): Promise<EventDetail | null> {
  const r = await repo.findEventBySlug(slug);
  return r ? toDetail(r) : null;
}

export async function getEventById(id: number): Promise<EventDetail | null> {
  const r = await repo.findEventById(id);
  return r ? toDetail(r) : null;
}

export function getEventTotals(eventId: number): Promise<EventTotals> {
  return repo.eventTotals(eventId);
}

/** URL-safe slug from an event name (legacy `Str::slug($name, '-')`). */
function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "event"
  );
}

/** Files an event form can carry: the four single slots + the "sponsored by" gallery. */
export interface EventFiles {
  background_image?: Uploadable | null;
  banner_image?: Uploadable | null;
  banner_image2?: Uploadable | null;
  donation_image?: Uploadable | null;
  sponsored_by?: Uploadable[];
}

async function savedPath(
  file: Uploadable | null | undefined,
): Promise<string | null> {
  // An empty part is the browser's way of saying "no file chosen"; a key is
  // never empty, because the object it names has already been checked.
  if (!file || (file instanceof File && file.size === 0)) return null;
  return (await saveUpload(file, "events")).path;
}

export async function createEvent(
  input: EventFormInput,
  files: EventFiles,
  actorId: number,
): Promise<{ id: number; slug: string }> {
  const slug = slugify(input.name);
  const now = new Date();
  const time =
    input.start_time && input.end_time
      ? `${input.start_time} - ${input.end_time}`
      : (input.start_time ?? null);

  const id = await repo.createEvent({
    name: input.name,
    slug,
    status: 1,
    date: input.date ? new Date(input.date) : null,
    time,
    start_time: input.start_time ?? null,
    end_time: input.end_time ?? null,
    address: input.address ?? null,
    city: input.city ?? null,
    state: input.state ?? null,
    country: input.country ?? null,
    zip_code: input.zip_code ?? null,
    goal_total_amount: input.goal_total_amount ?? null,
    main_heading: input.main_heading ?? null,
    sub_heading: input.sub_heading ?? null,
    donation_text: input.donation_text ?? null,
    background_image: await savedPath(files.background_image),
    banner_image: await savedPath(files.banner_image),
    banner_image2: await savedPath(files.banner_image2),
    donation_image: await savedPath(files.donation_image),
    created_at: now,
    updated_at: now,
  });

  for (const file of files.sponsored_by ?? []) {
    const path = await savedPath(file);
    if (path) await repo.createSponsoredImage(id, path);
  }

  await logActivity({
    actorId,
    model: "Event",
    modelId: id,
    action: "created",
  });
  return { id, slug };
}

export async function updateEvent(
  id: number,
  input: EventFormInput,
  files: EventFiles,
  actorId: number,
): Promise<{ slug: string } | null> {
  const existing = await repo.findEventById(id);
  if (!existing) return null;

  const slug = input.name ? slugify(input.name) : (existing.slug ?? "event");
  const time =
    input.start_time && input.end_time
      ? `${input.start_time} - ${input.end_time}`
      : (input.start_time ?? existing.time);

  // New uploads replace; otherwise keep the stored path (legacy parity).
  const bg =
    (await savedPath(files.background_image)) ?? existing.background_image;
  const banner = (await savedPath(files.banner_image)) ?? existing.banner_image;
  const banner2 =
    (await savedPath(files.banner_image2)) ?? existing.banner_image2;
  const donation =
    (await savedPath(files.donation_image)) ?? existing.donation_image;

  const update = {
    name: input.name || existing.name,
    slug,
    date: input.date ? new Date(input.date) : existing.date,
    time,
    start_time: input.start_time ?? existing.start_time,
    end_time: input.end_time ?? existing.end_time,
    address: input.address ?? existing.address,
    city: input.city ?? existing.city,
    state: input.state ?? existing.state,
    country: input.country ?? existing.country,
    zip_code: input.zip_code ?? existing.zip_code,
    goal_total_amount: input.goal_total_amount ?? existing.goal_total_amount,
    main_heading: input.main_heading ?? existing.main_heading,
    sub_heading: input.sub_heading ?? existing.sub_heading,
    donation_text: input.donation_text ?? existing.donation_text,
    background_image: bg,
    banner_image: banner,
    banner_image2: banner2,
    donation_image: donation,
    updated_at: new Date(),
  };
  await repo.updateEvent(id, update);

  for (const file of files.sponsored_by ?? []) {
    const path = await savedPath(file);
    if (path) await repo.createSponsoredImage(id, path);
  }

  const fields = auditDiff(
    existing as unknown as Record<string, unknown>,
    update as Record<string, unknown>,
  );
  if ((files.sponsored_by ?? []).length > 0)
    fields.push(namedChange("sponsored_by", "Sponsor images"));
  await logActivity({
    actorId,
    model: "Event",
    modelId: id,
    action: "updated",
    changes: { fields },
  });
  return { slug };
}

export async function setEventStatus(
  id: number,
  status: number,
  actorId: number,
): Promise<boolean> {
  const existing = await repo.findEventById(id);
  if (!existing) return false;
  await repo.setEventStatus(id, status);
  await logActivity({
    actorId,
    model: "Event",
    modelId: id,
    action: "updated",
    changes: { fields: auditDiff({ status: existing.status }, { status }) },
  });
  return true;
}

/** Clear one of an event's single image slots (legacy `deleteImage`). */
export async function clearEventImage(
  id: number,
  field: EventImageField,
): Promise<boolean> {
  const existing = await repo.findEventById(id);
  if (!existing) return false;
  await repo.updateEvent(id, { [field]: null });
  return true;
}

export async function deleteSponsoredImage(imageId: number): Promise<boolean> {
  await repo.deleteSponsoredImage(imageId);
  return true;
}

/* --------------------------- website donations --------------------------- */

function resolveDedicateeName(r: {
  donation_status: string | null;
  transection_from: string;
  dedicatees_name: string | null;
}): string | null {
  // Legacy: public + not-imported donors are shown as "Anonymous".
  if (r.donation_status === "Public" && r.transection_from !== "CSV File") {
    return "Anonymous";
  }
  return r.dedicatees_name;
}

export async function listWebsiteDonations(query: {
  page: number;
  pageSize: number;
  search?: string;
  sortBy?: string;
  sortDir?: "asc" | "desc";
}): Promise<PageResult<WebsiteDonationItem>> {
  const page: PageParams = { page: query.page, pageSize: query.pageSize };
  const { rows, total } = await donationRepo.listWebsiteDonations(
    query.search,
    page,
    { sortBy: query.sortBy, sortDir: query.sortDir },
  );
  const items: WebsiteDonationItem[] = rows.map((r) => ({
    id: r.id,
    email: r.dedicatees_email,
    amount: r.amount,
    dedicatees_name: resolveDedicateeName(r),
    recipient_email: r.recipient_email,
    donate_type: r.donate_type,
    created_at: iso(r.created_at),
  }));
  return pageResult(items, total, page);
}

export function websiteDonationTotal(): Promise<number> {
  return donationRepo.sumWebsiteDonations();
}

export interface DonationInvoiceData {
  id: number;
  amount: number | null;
  dedicatees_name: string | null;
  dedicatees_email: string | null;
  recipient_email: string | null;
  transection_id: string | null;
  donate_type: string | null;
  created_at: string | null;
}

/** Invoice fields for a single website donation (legacy `downloadinvoicePdf`). */
export async function getDonationInvoiceData(
  id: number,
): Promise<DonationInvoiceData | null> {
  const r = await donationRepo.findDonation(id);
  if (!r) return null;
  return {
    id: r.id,
    amount: r.amount,
    dedicatees_name: r.dedicatees_name,
    dedicatees_email: r.dedicatees_email,
    recipient_email: r.recipient_email,
    transection_id: r.transection_id,
    donate_type: r.donate_type,
    created_at: iso(r.created_at),
  };
}
