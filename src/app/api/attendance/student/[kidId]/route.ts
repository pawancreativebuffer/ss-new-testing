import { authorizeKidApi } from "@/server/auth/kid-access";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import {
  getStudentAttendance,
  getStudentAttendanceSpan,
} from "@/features/attendance/services/attendance.service";

export const dynamic = "force-dynamic";

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A span may not be asked for a year at a time. */
const MAX_SPAN_DAYS = 62;

/**
 * POST /api/attendance/student/{kidId} — one child's attendance.
 *
 * `{ date }` answers for that day (legacy `getStudentAttendance`); `{ from, to }`
 * answers for the span, which is what a month card draws from. The two shapes
 * live at one address because they are one question asked over one day or over
 * thirty, and a card should not need thirty requests to draw a month.
 *
 * Whoever the child belongs to may read it — the office, their teacher, their
 * family. A parent has no other way to see their own child's month: every
 * other attendance endpoint is the school's.
 */
export const POST = apiHandler(
  async (
    request: Request,
    { params }: { params: Promise<{ kidId: string }> },
  ) => {
    const { kidId } = await params;
    const id = Number(kidId);
    if (!Number.isInteger(id) || id <= 0)
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        422,
      );

    const auth = await authorizeKidApi(request, id, "student_attendance");
    if (auth.response) return auth.response;

    const body = (await request.json().catch(() => ({}))) as {
      date?: unknown;
      from?: unknown;
      to?: unknown;
    };

    const from = typeof body.from === "string" ? body.from : "";
    const to = typeof body.to === "string" ? body.to : "";
    if (from || to) {
      if (!ISO_DAY.test(from) || !ISO_DAY.test(to))
        return jsonError("Enter a valid start date and end date.", 422);
      if (from > to)
        return jsonError("The end date must come after the start date.", 422);

      const days =
        (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
          86_400_000 +
        1;
      if (days > MAX_SPAN_DAYS)
        return jsonError(
          `Choose a range of ${MAX_SPAN_DAYS} days or fewer.`,
          422,
        );

      return jsonOk(await getStudentAttendanceSpan(id, from, to), "OK");
    }

    const date = typeof body.date === "string" ? body.date : "";
    if (!ISO_DAY.test(date)) return jsonError("Enter a valid date.", 422);

    return jsonOk(await getStudentAttendance(id, date), "OK");
  },
);
