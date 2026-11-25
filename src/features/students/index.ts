/**
 * Public surface of the Students feature. App pages and other features import from here.
 * NOTE: the server-only service (`./services/students.service`) is intentionally NOT
 * re-exported — server components import it directly so it never reaches a client bundle.
 */
export { StudentsTable } from "./components/students-table";
export { StudentForm } from "./components/student-form";
export { StudentDetailView } from "./components/student-detail-view";
export { MedicationLogTable } from "./components/medication-log-table";
export {
  StudentStatusBadge,
  FormStatusBadge,
} from "./components/student-status-badge";

export {
  listStudentsAction,
  exportStudentsAction,
  createStudentAction,
  updateStudentAction,
  deleteStudentAction,
  setStudentStatusAction,
  markMedicationLogAction,
} from "./actions";

export {
  studentFormSchema,
  studentListQuerySchema,
  guardianSchema,
} from "./schemas";
export type {
  StudentFormInput,
  GuardianInput,
  StudentListQuery,
} from "./schemas";
export type {
  StudentListItem,
  StudentDetail,
  StudentGuardian,
  MedicationLogItem,
} from "./types";
