import "server-only";

/**
 * Medication-log auto-generation + administration logic (legacy `KidsController@medicationLog`
 * / `marklog` / `medicineAdmin` and the `Api\StudentControlller` twins — CLAUDE.md §4,
 * Phase 5c). Reuses the existing `medication.repository` data-access functions.
 *
 * Behavior frozen from legacy:
 *  - `generateMedicationLogs`: for a kid+date, ensure a `kid_medication_logs` row per active
 *    medication — create with `status = 0` if missing, else refresh denormalized fields.
 *    **Weekends are skipped entirely** (legacy `isWeekend()` guard + `WEEKDAY NOT IN (5,6)`).
 *  - `getMedicationLogs`: read the logs (weekend rows excluded), `teacher_name` joined from
 *    `users.name` on `added_by`, ordered by id DESC.
 *  - `assignMedicineAdmin`: set `kid_medications.medication_given_by`; return the teacher
 *    display name ("N/A" if missing).
 */
import { dateOnly } from "@/lib/serialize";
import { logActivity } from "@/server/audit";
import * as repo from "@/server/repositories/medication.repository";

import type { MedicineAdminInput } from "../schemas";
import type { MedicationLogItem, MedicineAdminResult } from "../types";

/** Today in `America/New_York` as `yyyy-MM-dd` (legacy `Carbon::today('America/New_York')`). */
function todayET(): string {
  // en-CA yields ISO `yyyy-MM-dd`.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** True for Saturday/Sunday of a `yyyy-MM-dd` date (legacy `isWeekend()`). */
function isWeekend(dateStr: string): boolean {
  const day = new Date(`${dateStr}T00:00:00.000Z`).getUTCDay();
  return day === 0 || day === 6;
}

function toLogDate(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

/**
 * Ensure today's (or the given date's) medication-log rows exist for a kid. No-op on
 * weekends (legacy never creates weekend rows). Returns the date used (so callers can pass
 * it through), or null if skipped because it's a weekend.
 */
export async function generateMedicationLogs(
  kidId: number,
  date?: string,
): Promise<string | null> {
  const dateStr = date && date.trim() ? date.trim() : todayET();
  if (isWeekend(dateStr)) return null;

  const medications = await repo.medicationsForKid(kidId);
  const logDate = toLogDate(dateStr);

  for (const med of medications) {
    const medId = Number(med.id);
    const existing = await repo.findLogForDate(kidId, medId, logDate);
    const denorm = {
      userId: medId, // legacy stores the medication id in `userId` (sic)
      kid_id: kidId,
      medication_id: medId,
      medication_name: med.name ?? null,
      medication_time: med.time ?? null,
      administer: med.administer ?? null,
      dosage: med.dosage ?? null,
      date: logDate,
    };
    if (existing) {
      // Legacy only refreshes pending (status 0) rows.
      if (existing.status === 0) {
        await repo.updateMedicationLog(existing.id, denorm);
      }
    } else {
      await repo.createMedicationLog({
        ...denorm,
        status: 0,
        medication_log_timestamp: new Date().toISOString(),
      });
    }
  }
  return dateStr;
}

/**
 * Read a kid's medication logs (weekend rows excluded), with `teacher_name` joined from the
 * `added_by` user. Triggers auto-generation first (legacy `medicationLog` does both in one
 * request). Ordered by id DESC.
 */
export async function getMedicationLogs(
  kidId: number,
  date?: string,
): Promise<MedicationLogItem[]> {
  await generateMedicationLogs(kidId, date);

  const logs = await repo.medicationLogsByKid(kidId);
  const names = await repo.doneByNames(
    logs.map((l) => l.added_by ?? 0).filter(Boolean),
  );

  return logs
    .filter((l) => {
      if (!l.date) return true;
      const day = l.date.getUTCDay(); // 0 = Sunday … 6 = Saturday
      return day !== 0 && day !== 6;
    })
    .sort((a, b) => Number(b.id) - Number(a.id))
    .map((l) => ({
      id: Number(l.id),
      kid_id: l.kid_id,
      date: dateOnly(l.date),
      medication_name: l.medication_name,
      medication_time: l.medication_time,
      dosage: l.dosage,
      administer: l.administer,
      status: l.status,
      teacher_name: l.added_by ? (names.get(l.added_by) ?? null) : null,
    }));
}

/**
 * The child a medication log belongs to, or null if there is no such log.
 *
 * Marking a dose given is that child's business, so whoever is about to mark it
 * has to be allowed near that child — this is what the caller asks first.
 */
export async function medicationLogKidId(
  logId: number,
): Promise<number | null> {
  const log = await repo.findMedicationLog(logId);
  return log?.kid_id ?? null;
}

/** Mark a medication log given (legacy `marklog`: status=1 default, `added_by`=auth). */
export async function markMedicationLog(
  logId: number,
  status: number | undefined,
  actorId: number | null,
): Promise<boolean> {
  const log = await repo.findMedicationLog(logId);
  if (!log) return false;
  await repo.updateMedicationLog(BigInt(logId), {
    status: status ?? 1,
    added_by: actorId,
  });
  /* Given or not is what the office reads here; the medicine itself stays
     out of the log. */
  const doseWord = (value: number | null | undefined) =>
    value === 1
      ? "Given"
      : value === 0
        ? "Not given"
        : value == null
          ? null
          : String(value);
  await logActivity({
    actorId,
    model: "KidMedicationLog",
    modelId: logId,
    action: "updated",
    changes: {
      fields: [
        {
          field: "status",
          label: "Dose",
          from: doseWord(log.status),
          to: doseWord(status ?? 1),
        },
      ],
    },
  });
  return true;
}

/**
 * Assign the staff member who administers a medication (legacy `medicineAdmin` /
 * `addMedicineAdmin`). Sets `kid_medications.medication_given_by`; returns the teacher
 * display name ("N/A" if not found).
 */
export async function assignMedicineAdmin(
  input: MedicineAdminInput,
  actorId: number | null,
): Promise<MedicineAdminResult | null> {
  /*
   * The medication has to be this child's.
   *
   * The write itself is already narrowed to the pair — `setMedicationGivenBy`
   * matches on `kid_id` and the medication id together, so a mismatched pair
   * updates nothing — but the rule is worth stating where it is read rather
   * than left resting on an `updateMany` count.
   */
  const owned = await repo.findMedication(
    input.student_id,
    input.kid_medication_id,
  );
  if (!owned) return null;

  const ok = await repo.setMedicationGivenBy(
    input.student_id,
    input.kid_medication_id,
    input.medicine_given_by,
  );
  if (!ok) return null;

  const updated = await repo.findMedication(
    input.student_id,
    input.kid_medication_id,
  );
  const teacherName = await repo.teacherName(input.medicine_given_by);
  const previousName =
    owned.medication_given_by == null
      ? null
      : await repo.teacherName(Number(owned.medication_given_by));

  await logActivity({
    actorId,
    model: "KidMedication",
    modelId: input.kid_medication_id,
    action: "updated",
    changes: {
      fields: [
        {
          field: "medication_given_by",
          label: "Given by",
          from: previousName,
          to: teacherName,
        },
      ],
    },
  });

  return {
    kid_id: updated?.kid_id ?? null,
    medication_id: input.kid_medication_id,
    medication_given_by: updated?.medication_given_by
      ? Number(updated.medication_given_by)
      : null,
    teacher_name: teacherName ?? "N/A",
  };
}
