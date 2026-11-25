import "server-only";

/**
 * Medication reminder (legacy `send_medication_notification:cron` → `SendMedicationNotification`).
 * Runs every minute. For each active `kid_medications` row with a `time`, in the five minutes
 * before it (America/New_York), push a reminder via the shared `notify()` — once a day.
 *
 * Who is told: the teacher named on the medication (`medication_given_by` →
 * `teachers.user_id`), and when nobody is named, the child's room teachers. Neither the app
 * nor the portal offers a way to name somebody any more — the medication is given by
 * whoever is on shift — so almost every medication had nobody on it and the job, which
 * skipped those, reminded nobody at all.
 */
import { logger } from "@/lib/logger";
import { parseTimeToMinutes } from "@/lib/time";
import { db } from "@/server/db";
import { roomTeacherUserIdsForKid } from "@/server/repositories/attendance.repository";
import { alreadyNotified } from "@/server/repositories/notifications.repository";
import * as recipients from "@/server/repositories/recipients.repository";
import { schoolToday } from "@/shared/school-day";
import {
  isMedicationReminderDue,
  medicationReminderKey,
} from "@/features/medical/lib/medication-reminder";
import {
  SCREEN,
  screenData,
} from "@/features/notifications/lib/notification-screens";
import { notify } from "@/features/notifications/services/notifications.service";

import type { JobResult } from "./types";

/** Minutes-since-midnight in America/New_York right now. */
function nowEtMinutes(): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0") % 24;
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  return hour * 60 + minute;
}

export async function runMedications(): Promise<JobResult> {
  const target = nowEtMinutes();
  const meds = await db.kid_medications.findMany({
    where: { deleted_at: null, time: { not: null } },
  });

  const day = schoolToday();
  let sent = 0;
  for (const med of meds) {
    const medMinutes = med.time ? parseTimeToMinutes(med.time) : null;
    if (medMinutes == null) continue;
    if (!isMedicationReminderDue(medMinutes, target)) continue;

    try {
      if (med.kid_id == null) continue;
      const kid = await db.kids.findFirst({
        where: { id: BigInt(med.kid_id), deleted_at: null },
        select: { name: true },
      });
      // A child who has left the school is not given medication here.
      if (!kid) continue;
      const kidName = kid.name ?? "your student";

      const named =
        med.medication_given_by != null
          ? await db.teachers.findFirst({
              where: { id: med.medication_given_by, deleted_at: null },
              select: { user_id: true },
            })
          : null;
      const receivers = named?.user_id
        ? [Number(named.user_id)]
        : await roomTeacherUserIdsForKid(Number(med.kid_id));
      if (receivers.length === 0) continue;

      const key = medicationReminderKey(Number(med.id), day);
      const names = await recipients.userNamesByIds(receivers);

      for (const receiver of receivers) {
        // Once a day — the window is five minutes wide and this runs each one.
        if (await alreadyNotified(receiver, key)) continue;
        /*
         * Written the way the school asked for it: the teacher by name, the
         * child, the time, and what to do about it. A reminder that does not
         * say who it is for gets read as somebody else's job.
         */
        const teacherName = names.get(receiver) ?? "there";
        await notify({
          receiverUserIds: [receiver],
          title: "Medication time",
          body: `Hi ${teacherName}. ${kidName} is scheduled for medication at ${med.time}. Please ensure it has been administered. Thank you!`,
          studentId: med.kid_id,
          data: {
            ...screenData(SCREEN.medicationLog(Number(med.kid_id))),
            dedupe: key,
          },
        });
        sent += 1;
      }
    } catch (err) {
      logger.error("Medication reminder failed", { id: Number(med.id), err });
    }
  }

  return {
    job: "medications",
    processed: sent,
    details: { etMinute: target, scanned: meds.length, sent },
  };
}
