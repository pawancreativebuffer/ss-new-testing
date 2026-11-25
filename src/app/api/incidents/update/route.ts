/**
 * POST /api/incidents/update — legacy `Api\IncidentController@update` (PHASE_5_PLAN §5b.3).
 * Accepts multipart form data (can carry admin/parent/teacher sign files + incident photo).
 * Enforces the `status==2 ⇒ rejection_reason` 422 rule (in the service).
 */
import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, fileOrKey, jsonError, jsonOk } from "@/server/http";
import type { Uploadable } from "@/server/storage";
import { incidentUpdateSchema } from "@/features/incidents/schemas";
import { updateIncident } from "@/features/incidents/services/incidents.service";

export const dynamic = "force-dynamic";

export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request, {
    module: "incidents",
    needed: "write",
  });
  if (auth.response) return auth.response;

  const form = await request.formData().catch(() => null);
  if (!form) return jsonError("Please check the details and try again.", 400);

  const studentIds = parseStudentIds(form);
  const raw: Record<string, unknown> = {
    id: form.get("id") ?? form.get("incident_id") ?? undefined,
    teacher_id: form.get("teacher_id") ?? undefined,
    nature_of_injury: form.get("nature_of_injury") ?? undefined,
    first_aid_administered: form.get("first_aid_administered") ?? undefined,
    parent_notified: form.get("parent_notified") ?? undefined,
    incident_date: form.get("incident_date") ?? undefined,
    incident_time: form.get("incident_time") ?? undefined,
    note: form.get("note") ?? undefined,
    staff_only: form.get("staff_only") ?? undefined,
    status: form.get("status") ?? undefined,
    rejection_reason: form.get("rejection_reason") ?? undefined,
  };
  if (studentIds.length > 0) raw.student_id = studentIds;

  const parsed = incidentUpdateSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const res = await updateIncident(parsed.data, auth.user, {
    incidentPic: await fileFrom(form, "incident_pic"),
    adminSign: await fileFrom(form, "admin_sign_file"),
    parentSign: await fileFrom(form, "parent_sign_file"),
    teacherSign: await fileFrom(form, "teacher_sign_file"),
  });
  if (!res.ok) {
    return jsonError(
      res.error ?? "Unable to update incident.",
      res.status ?? 400,
      res.fieldErrors,
    );
  }
  return jsonOk(null, "Incident Updated");
});

function parseStudentIds(form: FormData): number[] {
  const values = [...form.getAll("student_id[]"), ...form.getAll("student_id")];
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
