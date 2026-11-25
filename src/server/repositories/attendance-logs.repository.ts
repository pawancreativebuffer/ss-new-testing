import "server-only";

import { db } from "@/server/db";

/**
 * Data access for `attendance_logs` — the QR check-in audit (one row per scan attempt).
 * Idempotency anchor is the legacy `user_qr_unique` (`user_id` + `qr_timestamp`): re-scanning
 * the same QR upserts the existing row instead of duplicating (legacy `updateOrCreate`).
 */
export interface AttendanceLogInput {
  userId: number;
  qrTimestamp: string;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  distance: number | null;
  status: "success" | "failed";
  failureReason: string | null;
  ipAddress: string | null;
  userAgent: string | null;
}

/**
 * The widest number the column will take: `double(8,2)`.
 *
 * A refusal is logged with how far away the person was, and that distance is
 * the whole planet wide — somebody scanning the code from another country is
 * ten million metres out. The column holds six digits, so the write failed and
 * the refusal came back as a server error instead of the
 * "move closer to the school" refusal. The log keeps the largest number it can; the person is told
 * the real one.
 */
const LOG_MAX = 999999.99;

function withinColumn(value: number | null): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  return Math.max(-LOG_MAX, Math.min(LOG_MAX, value));
}

export async function upsertLog(input: AttendanceLogInput) {
  const now = new Date();
  const data = {
    latitude: input.latitude,
    longitude: input.longitude,
    accuracy: withinColumn(input.accuracy) ?? 0,
    distance: withinColumn(input.distance),
    status: input.status,
    failure_reason: input.failureReason,
    ip_address: input.ipAddress,
    user_agent: input.userAgent,
    updated_at: now,
  };
  const row = await db.attendance_logs.upsert({
    where: {
      user_id_qr_timestamp: {
        user_id: BigInt(input.userId),
        qr_timestamp: input.qrTimestamp,
      },
    },
    update: data,
    create: {
      user_id: BigInt(input.userId),
      qr_timestamp: input.qrTimestamp,
      created_at: now,
      ...data,
    },
  });
  return row;
}
