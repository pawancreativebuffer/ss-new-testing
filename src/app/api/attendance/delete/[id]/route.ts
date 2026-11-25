import { ROLE } from "@/config/constants";
import { authorizeAdminApi } from "@/server/auth/api-guard";
import { canReadKid } from "@/server/auth/kid-access";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { can } from "@/server/rbac/access";
import {
  attendanceKidId,
  deleteAttendance,
} from "@/features/attendance/services/attendance.service";

/** DELETE /api/attendance/delete/{id} — hard-delete an attendance row (legacy `destroy`). */
export const DELETE = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAdminApi(request, {
      module: "student_attendance",
    });
    if (auth.response) return auth.response;

    const { id } = await params;
    const attendanceId = Number(id);
    if (!Number.isInteger(attendanceId) || attendanceId <= 0) {
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        422,
      );
    }

    if (auth.user.role === ROLE.CUSTOM) {
      const kidId = await attendanceKidId(attendanceId);
      const allowed =
        kidId == null
          ? await can(auth.user, "staff_attendance", "admin")
          : await canReadKid(auth.user, kidId, "student_attendance");
      if (!allowed)
        return jsonError(
          "Your role does not allow this. Ask the office if you need it.",
          403,
        );
    }

    const ok = await deleteAttendance(attendanceId, auth.user.id);
    if (!ok)
      return jsonError(
        "We could not find that attendance record. It may have been removed.",
        404,
      );
    return jsonOk({ id: attendanceId }, "Attendance deleted successfully!");
  },
);
