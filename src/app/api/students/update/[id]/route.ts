import { ROLE } from "@/config/constants";
import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { canReadKid } from "@/server/auth/kid-access";
import {
  apiHandler,
  jsonError,
  jsonOk,
  readBodyWithUpload,
} from "@/server/http";
import { can } from "@/server/rbac/access";
import { studentFormSchema } from "@/features/students/schemas";
import {
  CARE_ADMIN_ONLY,
  careSave,
  dropsCareWithoutLeave,
} from "@/features/students/services/care-access";
import {
  dropsParentWithoutLeave,
  FAMILY_ADMIN_ONLY,
  familySave,
} from "@/features/students/services/family-access";
import {
  admissionNumberInUse,
  updateStudent,
  type StudentUpdateScope,
} from "@/features/students/services/students.service";

/**
 * POST /api/students/update/:id — update a student (mirrors legacy `update`).
 *
 * Two readings of the same call. The office edits the record: name, admission
 * details, the family, the room. A teacher may keep the child's medications and
 * physicians current — the day's care — and nothing else; the rest of their
 * payload is dropped server-side rather than trusted, so the one endpoint
 * cannot be used to rewrite a record or a family from the roster.
 *
 * A written role reads the same way: Write on Students edits the record, Write
 * on Parents keeps the family, Write on Medications & physicians keeps the care
 * lists, and nothing less passes.
 */
export const POST = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeSchoolApi(request, { module: null });
    if (auth.response) return auth.response;
    let scope: StudentUpdateScope =
      auth.user.role === ROLE.TEACHER ? "care-lists" : "full";
    if (auth.user.role === ROLE.CUSTOM) {
      if (await can(auth.user, "students", "write")) scope = "full";
      else if (await can(auth.user, "parents", "write")) scope = "parents";
      else if (await can(auth.user, "student_health", "write"))
        scope = "care-lists";
      else
        return jsonError(
          "Your role does not allow this. Ask the office if you need it.",
          403,
        );
    }

    const { id } = await params;
    const kidId = Number(id);
    if (!Number.isInteger(kidId))
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        400,
      );

    /* A teacher's reach is the children on their own roster; the office's is the
     whole school — the same rule every other endpoint about a child applies. */
    if (
      !(await canReadKid(
        auth.user,
        kidId,
        scope === "full"
          ? "students"
          : scope === "parents"
            ? "parents"
            : "student_health",
      ))
    )
      return jsonError(
        "This student's records are open to their family and their own teachers only.",
        403,
      );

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

    /* No access on Parents: the family on file is left as it is. */
    const input = await familySave(auth.user, parsed.data);
    /* Write adds and corrects parents; removing one is Admin. */
    if (
      scope !== "care-lists" &&
      (await dropsParentWithoutLeave(auth.user, kidId, input.guardians))
    )
      return jsonError(FAMILY_ADMIN_ONLY, 403);
    /* Judged on what the save would write: lists this role may not write are
       dropped by `careSave` first. */
    if (
      await dropsCareWithoutLeave(
        auth.user,
        kidId,
        await careSave(auth.user, input),
      )
    )
      return jsonError(CARE_ADMIN_ONLY, 403);

    /**
     * The Matrix Score is unique (legacy: "Matrix Score is already
     * registered."). The web form checks it in its server action; without the
     * same check here the API was the one door that let a duplicate through.
     * This student's own score is excluded, or saving without changing it would
     * report a clash with itself.
     */
    const matrix = input.admission_number?.trim();
    if (matrix && (await admissionNumberInUse(matrix, kidId))) {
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

    const updated = await updateStudent(
      kidId,
      await careSave(auth.user, input),
      auth.user.id,
      scope === "full" ? read.file : null,
      scope,
    );
    if (!updated)
      return jsonError(
        "We could not find that student. It may have been removed.",
        404,
      );
    return jsonOk({ id: kidId }, "Student updated successfully");
  },
);
