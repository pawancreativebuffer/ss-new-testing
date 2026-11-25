import { ROLE } from "@/config/constants";
import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { can } from "@/server/rbac/access";
import { findTeacherByUserId } from "@/server/repositories/attendance.repository";
import { staffDaySessionsQuerySchema } from "@/features/attendance/schemas";
import { staffDay } from "@/features/attendance/services/staff-attendance.service";

export const dynamic = "force-dynamic";

/** POST /api/attendance/staff-sessions — one person's day, session by session. */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, { module: null });
  if (auth.response) return auth.response;

  const parsed = staffDaySessionsQuerySchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  const { teacher_id, date } = parsed.data;
  /* A written role reads its own days, and anybody's with Read on Staff
     attendance. */
  if (
    auth.user.role === ROLE.CUSTOM &&
    !(await can(auth.user, "staff_attendance", "read")) &&
    Number((await findTeacherByUserId(auth.user.id))?.id) !== teacher_id
  ) {
    return jsonError("You can only see your own attendance.", 403);
  }
  return jsonOk(await staffDay(teacher_id, date), "OK");
});
