import "server-only";

/**
 * A member of staff checking in or out at the school, by location — the same
 * geofence a parent's drop-off and pick-up stand on. Order of checks (each
 * writes exactly one `attendance_logs` row):
 *   1. GPS accuracy  — `accuracy > max`   → the location is not precise enough
 *   2. Geofence      — Haversine > radius → too far from the school
 *   3. success → check in, or check out if a session is open, with the
 *      person's signature.
 *
 * There is no code to scan: being at the school is the proof, and the
 * signature is what the person puts their name to. Campus coordinates, radius
 * and accuracy come from `ATTENDANCE_QR` (env-driven).
 */
import { ATTENDANCE_QR, ATTENDANCE_TYPE } from "@/config/constants";
import { haversineMeters } from "@/lib/geo";
import { minutesBetween } from "@/lib/time";
import * as logsRepo from "@/server/repositories/attendance-logs.repository";
import * as repo from "@/server/repositories/attendance.repository";
import * as teacherRepo from "@/server/repositories/teachers.repository";
import { saveBase64Upload } from "@/server/storage";
import { takeUploadedKey } from "@/server/storage/uploads";

import { nowInAttendanceTz } from "../clock";
import type { StaffCheckInInput } from "../schemas";
import type { StaffCheckInResult } from "../types";

interface CheckInContext {
  userId: number;
  ipAddress: string | null;
  userAgent: string | null;
}

/**
 * How long a second request is still the same one.
 *
 * Long enough to cover a double tap and a phone retrying a request it never
 * heard the answer to; short enough that it could never swallow a real second
 * shift.
 */
const DUPLICATE_WINDOW_SECONDS = 60;

export async function processCheckIn(
  input: StaffCheckInInput,
  ctx: CheckInContext,
): Promise<StaffCheckInResult> {
  /*
   * What the log is keyed on, one per press.
   *
   * The column is still called `qr_timestamp` — it held the scanned code. A
   * press is now named by the phone (`request_id`), so a retried request lands
   * on the same log row; without one, the moment it arrived names it.
   */
  const pressKey =
    input.request_id?.trim() || `geo:${new Date().toISOString()}`;
  const fail = async (
    reason: string,
    distance: number | null,
  ): Promise<StaffCheckInResult> => {
    await logsRepo.upsertLog({
      userId: ctx.userId,
      qrTimestamp: pressKey,
      latitude: input.latitude,
      longitude: input.longitude,
      accuracy: input.accuracy,
      distance,
      status: "failed",
      failureReason: reason,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
    });
    return {
      ok: false,
      status: "failed",
      message: reason,
      failure_reason: reason,
      distance,
    };
  };

  // 1. GPS accuracy ----------------------------------------------------------
  if (input.accuracy > ATTENDANCE_QR.ACCURACY_MAX_METERS) {
    return fail(
      "Your location is not precise enough yet. Step outside if you are indoors and try again.",
      null,
    );
  }

  // 2. Geofence --------------------------------------------------------------
  const distance = Math.round(
    haversineMeters(
      input.latitude,
      input.longitude,
      ATTENDANCE_QR.CAMPUS_LAT,
      ATTENDANCE_QR.CAMPUS_LON,
    ),
  );
  if (distance > ATTENDANCE_QR.RADIUS_METERS) {
    return fail(
      `Move closer to the school to check in or out — you are ${distance} m away.`,
      distance,
    );
  }

  // 3. Success — log + mark teacher attendance -------------------------------
  await logsRepo.upsertLog({
    userId: ctx.userId,
    qrTimestamp: pressKey,
    latitude: input.latitude,
    longitude: input.longitude,
    accuracy: input.accuracy,
    distance,
    status: "success",
    failureReason: null,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
  });

  /*
   * The signature, however it arrived.
   *
   * The phone uploads it straight to S3 and sends the key; older builds still
   * send the drawing itself, and those keep working — the file simply gets
   * written here instead of there.
   */
  const storeSignature = async (dir: string): Promise<string | null> => {
    const key = await takeUploadedKey(input.signature_key);
    if (key) return key;
    if (!input.signature) return null;
    return (await saveBase64Upload(input.signature, dir)).path;
  };

  const teacher = await repo.findTeacherByUserId(ctx.userId);
  if (!teacher) {
    return {
      ok: true,
      status: "success",
      message: "Attendance logged (no staff profile linked).",
      failure_reason: null,
      distance,
      action: null,
    };
  }

  const now = new Date();
  /*
   * The school's clock, not the machine's.
   *
   * This used to read the server's own date and time, so a teacher's morning
   * was filed under whatever day it happened to be where the server stands —
   * a different day from the children dropped off beside them, and payroll
   * reads that date. One clock now, the same one everything else here uses.
   */
  const { date: today, dateTime: nowStr } = nowInAttendanceTz(now);
  /* What the phone called this press, if its build names them. */
  const requestId = input.request_id?.trim() || null;
  const open = await repo.openTeacherSession(Number(teacher.id), today);

  /*
   * The same press, arriving twice.
   *
   * The phone names each press and the name is kept on the end of the session
   * it wrote, so a request carrying a name already written is answered with
   * what it was answered before. A different name is a different press, however
   * close together: somebody who checks out and straight back in has done two
   * things, not one.
   */
  if (requestId) {
    const already = await repo.sessionByRequestId(requestId);
    if (already) {
      return {
        ok: true,
        status: "success",
        message:
          already.end === "out"
            ? "You are checked out. Have a good evening!"
            : "You are checked in. Have a good day!",
        failure_reason: null,
        distance,
        action: already.end,
      };
    }
  }

  /*
   * The same scan, arriving twice, read as the other end of the day — for a
   * build that does not name its presses.
   *
   * A check-out closes the session; a copy of that request a second later finds
   * nothing open and clocks them straight back in — so the day stands open, the
   * button still says "check out", and payroll is told about a shift nobody
   * worked. Anything within a minute of the last check-out is that check-out.
   */
  if (!requestId && !open) {
    const closed = await repo.lastClosedTeacherSession(
      Number(teacher.id),
      today,
    );
    if (
      closed?.outtime &&
      minutesBetween(closed.outtime, nowStr) * 60 < DUPLICATE_WINDOW_SECONDS
    ) {
      return {
        ok: true,
        status: "success",
        message: "You are checked out. Have a good evening!",
        failure_reason: null,
        distance,
        action: "out",
      };
    }
  }

  if (open) {
    // Check-out: store out-signature + total time.
    const signPath = await storeSignature(`attendance/${today}`);
    /*
     * Both ends read the same way, off the same clock.
     *
     * It used to take the stored in-time as the machine's local time and
     * subtract it from the machine's own `now` — two clocks in one sum. With
     * the school in New York and the server anywhere else, a seven-hour day
     * came out as twelve, and payroll pays by that number.
     */
    const totalMinutes = minutesBetween(open.intime, nowStr);
    await repo.updateAttendance(Number(open.id), {
      outtime: nowStr,
      ...(requestId ? { out_request_id: requestId } : {}),
      out_file_name: signPath,
      sign_url: `attendance/${today}`,
      totaltime: String(totalMinutes),
      latitude: String(input.latitude),
      longitude: String(input.longitude),
      updated_at: now,
    });
  } else {
    // Check-in: new row with in-signature.
    const signPath = await storeSignature(`attendance/${today}`);
    await repo.createAttendance({
      teacher_id: Number(teacher.id),
      user_id: teacher.user_id ? BigInt(teacher.user_id) : null,
      // The assignment, not `teachers.shift_id` — that column is null for
      // everybody, so a check-in was recorded without the shift it belongs to
      // and payroll had nothing to measure the day against.
      shift_id:
        (await teacherRepo.shiftIdForTeacherOn(
          Number(teacher.id),
          repo.dateAt(today),
        )) ??
        teacher.shift_id ??
        null,
      date: repo.dateAt(today),
      type: ATTENDANCE_TYPE.TEACHER,
      status: 1,
      intime: nowStr,
      in_file_name: signPath,
      ...(requestId ? { in_request_id: requestId } : {}),
      sign_url: `attendance/${today}`,
      latitude: String(input.latitude),
      longitude: String(input.longitude),
      created_at: now,
      updated_at: now,
    });
  }

  return {
    ok: true,
    status: "success",
    /* Which end of the day it was, in the words the person is expecting: one
       scan does both, and "Attendance marked" said nothing about which. */
    message: open
      ? "You are checked out. Have a good evening!"
      : "You are checked in.",
    failure_reason: null,
    distance,
    action: open ? "out" : "in",
  };
}
