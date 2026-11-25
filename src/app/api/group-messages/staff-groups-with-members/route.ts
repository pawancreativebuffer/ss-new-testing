import { ROLE } from "@/config/constants";
import { authorizeSchoolApi } from "@/server/auth/api-guard";
import { apiHandler, jsonOk } from "@/server/http";
import { teacherIdForUser } from "@/server/repositories/incidents.repository";
import { isGroupMember } from "@/features/staff-groups/lib/group-membership";
import { listGroups } from "@/features/staff-groups/services/staff-groups.service";

/**
 * GET /api/group-messages/staff-groups-with-members — staff groups with their members
 * (legacy `StaffGroupController::getGroupsWithMembers`).
 *
 * The office reads every group; everybody else reads the ones they are in.
 * `listGroups` returns all of them, which is right for the screen where the
 * office manages them and wrong here: a teacher was handed the staffroom's
 * address book — who is grouped with whom, and the last thing said in each
 * thread — for groups they were never put in. The portal's own list was
 * already narrowed this way; this door was not.
 */
export const GET = apiHandler(async (request: Request) => {
  const auth = await authorizeSchoolApi(request);
  if (auth.response) return auth.response;

  const groups = await listGroups(auth.user.id);
  const viewer = {
    role: auth.user.role,
    /* A teacher is named in a member row by their `teachers.id`, never by their
       login id — the two number spaces overlap. */
    teacherId:
      auth.user.role === ROLE.TEACHER
        ? await teacherIdForUser(auth.user.id)
        : null,
  };
  return jsonOk(groups.filter((g) => isGroupMember(viewer, g.members)));
});
