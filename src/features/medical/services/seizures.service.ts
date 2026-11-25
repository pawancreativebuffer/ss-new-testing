import "server-only";

/**
 * Track Seizure business logic — reproduces the legacy `TrackSeizureController`
 * (CLAUDE.md §4, Phase 5c). Maps `track_seizures` rows to JSON-safe DTOs (eager kid + user
 * names joined in code), applies the TEACHER room-scope on the student list, and
 * orchestrates create/update/delete with the audit log.
 *
 * Parent FCM on create/update delivers via the shared `notify()` (in-app row + device push) —
 * Phase 9.
 */
import { ROLE } from "@/config/constants";
import { dateOnly, num } from "@/lib/serialize";
import { logActivity } from "@/server/audit";
import { auditDiff, namedOnly } from "@/server/audit/diff";
import { pageResult, type PageResult } from "@/server/repositories/_shared";
import { kidIdsInTeacherRooms } from "@/server/repositories/incidents.repository";
import * as recipients from "@/server/repositories/recipients.repository";
import * as repo from "@/server/repositories/seizures.repository";
import { resolveTeacherKidScope } from "@/server/scope";
import {
  SCREEN,
  screenData,
} from "@/features/notifications/lib/notification-screens";
import { notify } from "@/features/notifications/services/notifications.service";
import type { AuthUser } from "@/types";

import {
  needsOwnKidIds,
  seizureListScope,
  seizurePageSize,
} from "../lib/seizure-list-access";
import type { SeizureInput } from "../schemas";
import type { SeizureItem } from "../types";

type SeizureRow = NonNullable<Awaited<ReturnType<typeof repo.findSeizure>>>;

/** Parse a `yyyy-MM-dd` string into a `@db.Date` value (UTC midnight), or null. */
function toDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

async function toItems(rows: SeizureRow[]): Promise<SeizureItem[]> {
  const [kidNames, userNames] = await Promise.all([
    repo.kidNames(rows.map((r) => Number(r.kid_id ?? 0))),
    repo.userNames(rows.map((r) => Number(r.user_id ?? 0))),
  ]);
  return rows.map((r) => ({
    id: Number(r.id),
    kid_id: num(r.kid_id),
    user_id: num(r.user_id),
    kid_name: r.kid_id ? (kidNames.get(Number(r.kid_id)) ?? null) : null,
    user_name: r.user_id ? (userNames.get(Number(r.user_id)) ?? null) : null,
    start_time: r.start_time,
    end_time: r.end_time,
    date: dateOnly(r.date),
    type_of_seizures: r.type_of_seizures,
    antecedent: r.antecedent,
    postical: r.postical,
    medication_given: r.medication_given,
    status: r.status,
  }));
}

/* ----------------------------------- reads ----------------------------------- */

/**
 * `/api/track-seizure/list` — seizures, id DESC, eager kid + user.
 *
 * As far as the reader's own children: the office reads the school, a teacher
 * the children of their rooms, and nobody else reads a medical log at all. This
 * took no reader whatsoever, so one call with a teacher's token — and
 * `limit=0`, which lifted the page to a hundred thousand — returned every
 * seizure of every child in the school.
 */
export async function listSeizures(
  query: {
    page: number;
    pageSize: number;
    search?: string;
    limit?: number;
  },
  user: AuthUser,
): Promise<PageResult<SeizureItem>> {
  const pageSize = seizurePageSize(query.limit, query.pageSize);
  const page = { page: query.page, pageSize };
  /* Staff under a written role: the children their role reaches here. */
  const scope =
    user.role === ROLE.CUSTOM
      ? await resolveTeacherKidScope(user, "seizures")
      : seizureListScope(
          user.role,
          needsOwnKidIds(user.role) ? await kidIdsInTeacherRooms(user.id) : [],
        );
  if (scope === undefined) {
    const { rows, total } = await repo.listSeizures(
      { search: query.search },
      page,
    );
    return pageResult(await toItems(rows), total, page);
  }
  return listSeizuresForKids(scope, query.search, page);
}

/**
 * The same list, gathered child by child.
 *
 * The list query reaches the whole table and takes a name to search by, with no
 * way to say "these children only" — so a scoped reader's rows are read a child
 * at a time and the page is cut from what comes back. It is a roster's worth of
 * small queries, which is what a teacher's reach is bounded by anyway, and it
 * keeps the one filter that matters out of the caller's hands.
 */
async function listSeizuresForKids(
  kidIds: number[],
  search: string | undefined,
  page: { page: number; pageSize: number },
): Promise<PageResult<SeizureItem>> {
  let ids = kidIds;
  const needle = search?.trim().toLowerCase();
  if (ids.length > 0 && needle) {
    const names = await repo.kidNames(ids);
    ids = ids.filter((id) =>
      (names.get(id) ?? "").toLowerCase().includes(needle),
    );
  }
  if (ids.length === 0) return pageResult([], 0, page);

  const rows = (
    await Promise.all(ids.map((kidId) => repo.seizuresByKid(kidId)))
  ).flat();
  /* Newest first, as the unscoped query orders it — the rows arrive grouped by
     child, and a log is read by when it happened. */
  rows.sort((a, b) => Number(b.id) - Number(a.id));
  const start = (page.page - 1) * page.pageSize;
  const items = await toItems(rows.slice(start, start + page.pageSize));
  return pageResult(items, rows.length, page);
}

/** Per-student seizure logs (legacy `studentLogs` / `getTrackSeizureAsPerStudent`). */
export async function seizuresByStudent(kidId: number): Promise<SeizureItem[]> {
  const rows = await repo.seizuresByKid(kidId);
  return toItems(rows);
}

/**
 * Student dropdown options for the seizure form — the children this person may
 * log a seizure for. It was every child in the school (legacy `Kid::all()`),
 * while saving refused any child outside the person's reach.
 */
export async function studentOptions(user: AuthUser) {
  const options = await repo.studentOptions();
  const scope = await resolveTeacherKidScope(user, "seizures");
  if (scope === undefined) return options;
  return options.filter((o) => scope.includes(Number(o.value)));
}

/** A kid's display name (logs page header). */
export function kidName(kidId: number) {
  return repo.kidName(kidId);
}

export async function getSeizure(id: number): Promise<SeizureItem | null> {
  const row = await repo.findSeizure(id);
  if (!row) return null;
  const [item] = await toItems([row]);
  return item ?? null;
}

/* ----------------------------------- writes ---------------------------------- */

function writeData(input: SeizureInput, userId: number | null) {
  return {
    kid_id: BigInt(input.kid_id),
    user_id: userId === null ? null : BigInt(userId),
    start_time: input.start_time,
    end_time: input.end_time,
    date: toDate(input.date),
    type_of_seizures: input.type_of_seizures,
    antecedent: input.antecedent,
    postical: input.postical,
    medication_given: input.medication_given,
  };
}

export async function createSeizure(
  input: SeizureInput,
  actorId: number | null,
): Promise<number> {
  // Web sets user_id = current user; API passes it explicitly (validated upstream).
  const userId = input.user_id ?? actorId;
  const id = await repo.createSeizure(writeData(input, userId ?? null));
  await logActivity({
    actorId,
    model: "TrackSeizure",
    modelId: id,
    action: "created",
    changes: { kid_id: input.kid_id },
  });
  await notifySeizureParent(input.kid_id, false, actorId);
  return id;
}

export async function updateSeizure(
  id: number,
  input: SeizureInput,
  actorId: number | null,
): Promise<boolean> {
  const existing = await repo.findSeizure(id);
  if (!existing) return false;
  const existingUserId =
    existing.user_id != null ? Number(existing.user_id) : (actorId ?? null);
  const userId = input.user_id ?? existingUserId;
  const update = writeData(input, userId);
  await repo.updateSeizure(id, update);
  await logActivity({
    actorId,
    model: "TrackSeizure",
    modelId: id,
    action: "updated",
    // A seizure is health information whole: which fields, never values.
    changes: {
      fields: namedOnly(
        auditDiff(
          existing as unknown as Record<string, unknown>,
          update as Record<string, unknown>,
        ),
      ),
    },
  });
  await notifySeizureParent(input.kid_id, true, actorId);
  return true;
}

/**
 * FCM to the student's parent (legacy `TrackSeizureController`): "{kid} had a seizure" on create
 * and "{kid} seizure has been updated" on update. Best-effort — never breaks the write.
 */
async function notifySeizureParent(
  kidId: number,
  updated: boolean,
  actorId: number | null,
): Promise<void> {
  try {
    /* Every parent on the record. A seizure is not news one of them is told
       and the other left to find out. */
    const [parentIds, name] = await Promise.all([
      recipients.allParentUserIdsForKid(kidId),
      recipients.kidName(kidId),
    ]);
    if (parentIds.length === 0) return;
    const who = name ?? "Your child";
    await notify({
      receiverUserIds: parentIds,
      title: updated
        ? `${who} seizure has been updated. Tap for details.`
        : `${who} had a seizure. Tap for details.`,
      body: null,
      studentId: kidId,
      data: screenData(SCREEN.seizures(kidId)),
      senderUserId: actorId,
    });
  } catch (err) {
    console.error("[seizures] notify failed", err);
  }
}

export async function deleteSeizure(
  id: number,
  actorId: number | null,
): Promise<boolean> {
  const existing = await repo.findSeizure(id);
  if (!existing) return false;
  await repo.softDeleteSeizure(id, actorId);
  await logActivity({
    actorId,
    model: "TrackSeizure",
    modelId: id,
    action: "deleted",
  });
  return true;
}

/**
 * Seizure medical-log PDF (legacy `downloadTrackSeizure` → `downloadTrackSeizure.blade.php`).
 * Returns the raw PDF bytes for a kid's seizure log, or null if the kid is unknown.
 */
export async function downloadSeizurePdf(
  kidId: number,
): Promise<Uint8Array | null> {
  const [name, items] = await Promise.all([
    repo.kidName(kidId),
    seizuresByStudent(kidId),
  ]);
  const { renderSeizureLogPdf } = await import("@/server/pdf/seizure-report");
  return renderSeizureLogPdf(
    name,
    items.map((s) => ({
      date: s.date,
      start_time: s.start_time,
      end_time: s.end_time,
      type_of_seizures: s.type_of_seizures,
      antecedent: s.antecedent,
      postical: s.postical,
      medication_given: s.medication_given,
      staff_name: s.user_name,
    })),
  );
}
