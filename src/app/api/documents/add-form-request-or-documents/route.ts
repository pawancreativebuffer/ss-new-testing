import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, fileOrKey, jsonError, jsonOk } from "@/server/http";
import { documentCreateSchema } from "@/features/documents/schemas";
import { createDocument } from "@/features/documents/services/documents.service";

/**
 * POST /api/documents/add-form-request-or-documents — upload a Form & Request / Document and
 * assign recipients (legacy `addFormRequestOrDocuments`). Multipart: `type`, `send_to` /
 * `assign_to`, repeated `teacher_ids[]` / `kid_ids[]`, and the `attachment` file.
 *
 * Staff, and what each of them may send is decided in the service. The office
 * sends to staff or to any child; a teacher sends to the children in their own
 * rooms and nowhere else. Legacy let anyone logged in upload, which is how a
 * form could be addressed to the whole school by anybody at all.
 */
export const POST = apiHandler(async (request: Request) => {
  /* Staff, not the office alone: a teacher may send to their own students.
     Who may send what is decided in the service, where the rooms are known. */
  const auth = await authorizeSchoolApi(request, {
    module: "documents",
    needed: "write",
  });
  if (auth.response) return auth.response;
  const user = auth.user;

  const form = await request.formData().catch(() => null);
  if (!form)
    return jsonError("We could not read what was sent. Please try again.", 422);

  const numbers = (key: string) =>
    [...form.getAll(key), ...form.getAll(`${key}[]`)]
      .map((v) => Number(v))
      .filter((n) => Number.isFinite(n) && n > 0);

  const parsed = documentCreateSchema.safeParse({
    type: form.get("type"),
    send_to: form.get("send_to") ?? undefined,
    assign_to: form.get("assign_to") ?? undefined,
    teacher_ids: numbers("teacher_ids"),
    kid_ids: numbers("kid_ids"),
  });
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const attachment = await fileOrKey(form, "attachment");
  if (!attachment) {
    return jsonError("An attachment is required.", 422, {
      attachment: ["The attachment field is required."],
    });
  }

  const id = await createDocument(parsed.data, user, attachment);
  const label = parsed.data.type === 1 ? "Form & Request" : "Document";
  return jsonOk({ id }, `${label} has been added successfully.`);
});
