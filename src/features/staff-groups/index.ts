/**
 * Public surface of the Staff Groups feature (Phase 7c). The server-only service is imported
 * directly by route handlers, never here.
 */
export { StaffGroupsTable } from "./components/staff-groups-table";

export {
  listStaffGroupsAction,
  staffMemberOptionsAction,
  createStaffGroupAction,
  updateStaffGroupAction,
  deleteStaffGroupAction,
  removeStaffMembersAction,
} from "./actions";

export type { StaffGroupItem, StaffGroupMemberItem } from "./types";
