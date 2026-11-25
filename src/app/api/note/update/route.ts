import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, fileOrKey, jsonError, jsonOk } from "@/server/http";
import type { Uploadable } from "@/server/storage";
import { takeUploadedKey } from "@/server/storage/uploads";
import { noteUpdateSchema } from "@/features/notes/schemas";
import { updateNote } from "@/features/notes/services/notes.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/note/update — edit a note (legacy `updateNote`).
 *
 * JSON, or multipart when a new attachment comes with it. Sending no file
 * leaves the existing one alone — the service keeps `file_name` as it was, so
 * editing the words never silently drops the file.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, {
    module: "notes",
    needed: "write",
  });
  if (auth.response) return auth.response;
  const user = auth.user;

  const isMultipart = (request.headers.get("content-type") ?? "").includes(
    "multipart/form-data",
  );

  let body: unknown;
  let file: Uploadable | null = null;

  if (isMultipart) {
    const form = await request.formData().catch(() => null);
    if (!form) return jsonError("Please check the details and try again.", 400);

    body = {
      id: form.get("id") ?? undefined,
      note_attendee_user_id: form.get("note_attendee_user_id") ?? undefined,
      description: form.get("description") ?? undefined,
      note_date: form.get("note_date") ?? undefined,
      note_time: form.get("note_time") ?? undefined,
      title: form.get("title") ?? undefined,
    };

    file = await fileOrKey(form, "file");
  } else {
    body = await request.json().catch(() => null);
  }

  /*
   * A JSON note can name a file that is already on S3.
   *
   * The phone uploads straight to the bucket and sends the key it was given,
   * so there is nothing multipart about the request any more.
   */
  if (!file && body && typeof body === "object") {
    const key = await takeUploadedKey(
      (body as Record<string, unknown>).file_key,
    );
    if (key) file = { key };
  }

  const parsed = noteUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const ok = await updateNote(parsed.data, user, file);
  if (!ok)
    return jsonError(
      "We could not find that note. It may have been removed.",
      404,
    );
  return jsonOk({ id: parsed.data.id }, "Note update successfully.");
});
