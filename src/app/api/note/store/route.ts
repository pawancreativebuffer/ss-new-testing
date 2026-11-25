import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, fileOrKey, jsonError, jsonOk } from "@/server/http";
import type { Uploadable } from "@/server/storage";
import { takeUploadedKey } from "@/server/storage/uploads";
import { noteCreateSchema } from "@/features/notes/schemas";
import { createNote } from "@/features/notes/services/notes.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/note/store — create a note (legacy `store`).
 *
 * Takes JSON, or multipart when the note carries an attachment: the portal form
 * has always allowed a file, and the service already stores one, so the API
 * accepts both rather than leaving a phone unable to send what a browser can.
 * School-admin notes are auto-approved; everyone else's start Pending.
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
      note_attendee_user_id: form.get("note_attendee_user_id") ?? undefined,
      description: form.get("description") ?? undefined,
      note_date: form.get("note_date") ?? undefined,
      note_time: form.get("note_time") ?? undefined,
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

  const parsed = noteCreateSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  const id = await createNote(parsed.data, user, file);
  return jsonOk({ id }, "Note added successfully.");
});
