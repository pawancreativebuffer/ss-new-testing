import { authorizeAdminApi } from "@/server/auth/api-guard";
import {
  apiHandler,
  jsonError,
  jsonOk,
  readBodyWithUpload,
} from "@/server/http";
import { studentFormSchema } from "@/features/students/schemas";
import { careSave } from "@/features/students/services/care-access";
import {
  admissionNumberInUse,
  createStudent,
} from "@/features/students/services/students.service";

/**
 * POST /api/students/create — create a student (mirrors legacy `create`).
 *
 * The office only. Enrolling a child opens a record, a family and a login, and
 * it is the school that admits children — a teacher works with the roster they
 * are given. Legacy allowed any school-portal role, teachers included.
 */
export const POST = apiHandler(async (request: Request) => {
  /* A written role enrols with Admin on Students; Write only edits. */
  const auth = await authorizeAdminApi(request, { module: "students" });
  if (auth.response) return auth.response;

  const read = await readBodyWithUpload(request, "image");
  if (!read) return jsonError("Please check the details and try again.", 400);

  const parsed = studentFormSchema.safeParse(read.body);
  if (!parsed.success) {
    return jsonError(
      "Please check the details and try again.",
      422,
      parsed.error.flatten().fieldErrors as Record<string, string[]>,
    );
  }

  /**
   * The Matrix Score is unique (legacy: "Matrix Score is already registered.").
   * The web form checks it in its server action; without the same check here the
   * API was the one door that let a duplicate through.
   */
  const matrix = parsed.data.admission_number?.trim();
  if (matrix && (await admissionNumberInUse(matrix))) {
    // The message says what is wrong, not just that something is: a client that
    // only shows `message` (the app does) would otherwise say "Please check the details and try again."
    // about a form the person cannot find the fault in.
    return jsonError(
      "That Matrix Score is already used by another student. Please check the number.",
      422,
      {
        admission_number: [
          "That Matrix Score is already used by another student. Please check the number.",
        ],
      },
    );
  }

  // The actor's role travels with them: a teacher enrolling a student becomes
  // that student's assigned teacher, as the legacy controller does.
  const id = await createStudent(
    await careSave(auth.user, parsed.data),
    auth.user,
    read.file,
  );
  return jsonOk({ id }, "Student created successfully", 201);
});
