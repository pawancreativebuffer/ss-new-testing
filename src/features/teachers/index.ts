/**
 * Public surface of the Teachers / Staff feature. The server-only service
 * (`./services/teachers.service`) is imported directly by server components, never here.
 */
export { TeachersTable } from "./components/teachers-table";
export { TeacherForm } from "./components/teacher-form";
export { TeacherDetailView } from "./components/teacher-detail-view";
export { TeacherStatusBadge } from "./components/teacher-status-badge";

export {
  listTeachersAction,
  createTeacherAction,
  updateTeacherAction,
  deleteTeacherAction,
  setTeacherStatusAction,
} from "./actions";

export { teacherFormSchema, teacherListQuerySchema } from "./schemas";
export type { TeacherFormInput, TeacherListQuery } from "./schemas";
export type { TeacherListItem, TeacherDetail, StaffFormOptions } from "./types";
