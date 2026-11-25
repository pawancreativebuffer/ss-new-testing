import "server-only";

/**
 * Data access for student medication logs (`kid_medication_logs`) — backs the legacy
 * "Students Medication Logs" page (CLAUDE.md §4). The proper Medical module (medications +
 * physicians management) lands in Phase 5; this covers the per-student log + "Mark Given".
 */
import { db } from "@/server/db";
import type { Prisma } from "@/generated/prisma/client";

export function medicationLogsByKid(kidId: number) {
  return db.kid_medication_logs.findMany({
    where: { kid_id: kidId, deleted_at: null },
    orderBy: { date: "desc" },
  });
}

export function findMedicationLog(id: number) {
  return db.kid_medication_logs.findUnique({ where: { id: BigInt(id) } });
}

export function markMedicationLogGiven(id: number, actorId: number | null) {
  return db.kid_medication_logs.update({
    where: { id: BigInt(id) },
    data: { status: 1, added_by: actorId },
  });
}

/* --------------------- medication-log auto-generation (Phase 5c) -------------------- */

/**
 * The medications a child is on, which the day's log rows are built from.
 *
 * Only the live ones. The legacy model had soft deletes switched off, so its
 * generation loop walked every row a child had ever had and wrote a Pending
 * dose for each — a student whose record had been saved a few times collected a
 * sheet of doses for medicines nobody gives any more, all of them identical.
 *
 * It also contradicted the portal itself: taking a medication off the record
 * removes its pending dose (`reconcileMedications`), and the next time anyone
 * opened the log the row came straight back. A dose is something a person has
 * to give, so the list is the medications the child is actually on.
 */
export function medicationsForKid(kidId: number) {
  return db.kid_medications.findMany({
    where: { kid_id: kidId, deleted_at: null },
    orderBy: { id: "asc" },
  });
}

/** The existing log for a kid+medication on a given `yyyy-MM-dd` date, if any. */
export function findLogForDate(
  kidId: number,
  medicationId: number,
  date: Date,
) {
  return db.kid_medication_logs.findFirst({
    where: { kid_id: kidId, medication_id: medicationId, date },
  });
}

export function createMedicationLog(
  data: Prisma.kid_medication_logsUncheckedCreateInput,
) {
  return db.kid_medication_logs.create({ data });
}

/** Refresh the denormalized fields on an existing (pending) log row. */
export function updateMedicationLog(
  id: bigint,
  data: Prisma.kid_medication_logsUncheckedUpdateInput,
) {
  return db.kid_medication_logs.update({ where: { id }, data });
}

/** Set `medication_given_by` on a kid's medication (legacy `assignMedicineAdmin`). */
export async function setMedicationGivenBy(
  kidId: number,
  medicationId: number,
  givenById: number,
) {
  const result = await db.kid_medications.updateMany({
    where: { kid_id: kidId, id: BigInt(medicationId) },
    data: { medication_given_by: BigInt(givenById), updated_at: new Date() },
  });
  return result.count > 0;
}

/** A single medication row (after assign, to echo back denormalized fields). */
export function findMedication(kidId: number, medicationId: number) {
  return db.kid_medications.findFirst({
    where: { kid_id: kidId, id: BigInt(medicationId) },
  });
}

/** Teacher display name by `teachers.id` (legacy `Teacher::where('id')->value('name')`). */
export async function teacherName(teacherId: number): Promise<string | null> {
  const row = await db.teachers.findUnique({
    where: { id: BigInt(teacherId) },
    select: { name: true },
  });
  return row?.name ?? null;
}

/** Names of the users who administered logs (legacy "Done By" column). */
export async function doneByNames(
  ids: number[],
): Promise<Map<number, string | null>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const rows = await db.users.findMany({
    where: { id: { in: unique.map((i) => BigInt(i)) } },
    select: { id: true, name: true },
  });
  return new Map(rows.map((u) => [Number(u.id), u.name]));
}
