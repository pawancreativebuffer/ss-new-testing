import { z } from "zod";

import { authorizeAdminApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { createGroup } from "@/features/staff-groups/services/staff-groups.service";

/**
 * POST /api/group-messages/create-staff-groups — create a staff group with members (legacy
 * `StaffGroupController::storeGroupWithMembers`). Accepts `teacher_ids: number[]` or the legacy
 * `members: [{ staff_id }]` shape; School Admins are added automatically. The office's
 * alone — a group is started by the School Admin, as the app offers it.
 */
const bodySchema = z.object({
  name: z.string().trim().min(1).max(255),
  teacher_ids: z.array(z.coerce.number().int().positive()).optional(),
  members: z
    .array(z.object({ staff_id: z.coerce.number().int().positive() }))
    .optional(),
});

export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAdminApi(request);
  if (auth.response) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  const teacherIds =
    parsed.data.teacher_ids ??
    parsed.data.members?.map((m) => m.staff_id) ??
    [];
  const id = await createGroup(
    { name: parsed.data.name, teacher_ids: teacherIds },
    auth.user.id,
  );
  return jsonOk({ id }, "Staff group created successfully", 201);
});
