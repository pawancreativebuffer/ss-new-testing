/**
 * Attendance status label mapping (legacy `attendances.status` → human label, CLAUDE.md §6).
 * Shared by the tables and exports. Isomorphic — no server/client dependency.
 */
import { ATTENDANCE_STATUS } from "@/config/constants";

const LABELS: Record<number, string> = {
  [ATTENDANCE_STATUS.ABSENT]: "Absent",
  [ATTENDANCE_STATUS.PRESENT]: "Present",
  [ATTENDANCE_STATUS.HALF_DAY]: "Half Day",
  [ATTENDANCE_STATUS.LATE]: "Late",
  [ATTENDANCE_STATUS.LEAVE]: "Leave",
};

export function statusLabel(status: number | null | undefined): string {
  if (status === null || status === undefined) return "Not marked";
  return LABELS[status] ?? "Unknown";
}
