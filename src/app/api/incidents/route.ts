/**
 * `/api/incidents` — legacy `Api\IncidentController` (PHASE_5_PLAN §5b.3).
 *   POST → store (validates `teacher_id` required regardless of role)
 *
 * The role-scoped list moved to `POST /api/incidents/list` (a path can carry only one
 * POST, and this one is the create endpoint).
 */
import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, fileOrKey, jsonError, jsonOk } from "@/server/http";
import type { Uploadable } from "@/server/storage";
import { incidentCreateSchema } from "@/features/incidents/schemas";
import { createIncident } from "@/features/incidents/services/incidents.service";

export const dynamic = "force-dynamic";

export const POST = apiHandler(async (request: Request) => {
  // store is `schoolAdminOnly` (1/2/5).
  const auth = await authorizeSchoolApi(request, {
    module: "incidents",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const form = await request.formData().catch(() => null);
  if (!form) return jsonError("Please check the details and try again.", 400);

  // student_id may arrive as repeated fields or a JSON string.
  const studentIds = parseStudentIds(form);
  const raw = {
    student_id: studentIds,
    teacher_id: form.get("teacher_id") ?? undefined,
    nature_of_injury: form.get("nature_of_injury") ?? undefined,
    first_aid_administered: form.get("first_aid_administered") ?? undefined,
    parent_notified: form.get("parent_notified") ?? undefined,
    incident_date: form.get("incident_date") ?? undefined,
    incident_time: form.get("incident_time") ?? undefined,
    note: form.get("note") ?? undefined,
    staff_only: form.get("staff_only") ?? undefined,
  };

  const parsed = incidentCreateSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const incidentPic = await fileFrom(form, "incident_pic");
  const teacherSign = await fileFrom(form, "teacher_sign_file");

  // API: teacher_id is required regardless of role.
  const res = await createIncident(
    parsed.data,
    auth.user,
    { incidentPic, teacherSign },
    true,
  );
  if (!res.ok) {
    return jsonError(
      "Please check the details and try again.",
      422,
      res.fieldErrors,
    );
  }
  return jsonOk({ id: res.id }, "New Incident Reported", 201);
});

function parseStudentIds(form: FormData): number[] {
  const all = form.getAll("student_id[]");
  const single = form.getAll("student_id");
  const values = [...all, ...single];
  const ids: number[] = [];
  for (const v of values) {
    const str = String(v).trim();
    if (str.startsWith("[")) {
      try {
        for (const n of JSON.parse(str) as unknown[]) {
          const num = Number(n);
          if (Number.isInteger(num)) ids.push(num);
        }
        continue;
      } catch {
        // fall through
      }
    }
    const num = Number(str);
    if (Number.isInteger(num) && num > 0) ids.push(num);
  }
  return [...new Set(ids)];
}

/**
 * A file from the form — the bytes, or a key for something already on S3.
 *
 * The phone uploads a photo or a signature straight to the bucket now and sends
 * `<field>_key` instead of the file itself.
 */
function fileFrom(form: FormData, key: string): Promise<Uploadable | null> {
  return fileOrKey(form, key);
}
