/**
 * Public surface of the Attendance feature. The server-only services
 * (`./services/*`) are imported directly by route handlers/server components, never here.
 */
export { AttendanceView } from "./components/attendance-view";
export { StudentAttendanceTable } from "./components/student-attendance-table";
export { MonthlyAttendanceTable } from "./components/monthly-attendance-table";
export { PresentAttendanceTable } from "./components/present-attendance-table";
export { AbsentAttendanceTable } from "./components/absent-attendance-table";
export { TeacherAttendanceTable } from "./components/teacher-attendance-table";
export { StaffAttendanceView } from "./components/staff-attendance-view";
export { MyAttendanceCalendar } from "./components/my-attendance-calendar";
export {
  SignaturePad,
  type SignaturePadHandle,
} from "./components/signature-pad";

export {
  listStudentAttendanceAction,
  listMonthlyAttendanceAction,
  listPresentAttendanceAction,
  listAbsentAttendanceAction,
  listTeacherAttendanceAction,
  markStudentAttendanceAction,
  markStudentAbsentAction,
  markTeacherAttendanceAction,
  updateAbsentNoteAction,
  deleteAttendanceAction,
} from "./actions";

export { statusLabel } from "./status";
export type {
  StudentAttendanceItem,
  MonthlyAttendanceItem,
  PresentAttendanceItem,
  AbsentAttendanceItem,
  TeacherAttendanceItem,
  StaffCheckInResult,
} from "./types";
