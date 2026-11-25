/**
 * Public surface of the Medical & Seizures feature (Phase 5c). The server-only services
 * (`./services/*`) are imported directly by server components / route handlers, never
 * re-exported here.
 */
export { SeizureStudentsTable } from "./components/seizure-students-table";
export { SeizureForm } from "./components/seizure-form";
export { SeizureLogsTable } from "./components/seizure-logs-table";
export { AssignMedicineAdminDialog } from "./components/assign-medicine-admin-dialog";

export {
  listSeizureStudentsAction,
  listStudentSeizuresAction,
  createSeizureAction,
  updateSeizureAction,
  deleteSeizureAction,
  assignMedicineAdminAction,
} from "./actions";

export {
  seizureSchema,
  seizureListQuerySchema,
  seizureStudentsQuerySchema,
  medicineAdminSchema,
  physicianSchema,
  medicationSchema,
  markLogSchema,
} from "./schemas";
export type {
  SeizureInput,
  SeizureListQuery,
  SeizureStudentsQuery,
  MedicineAdminInput,
  PhysicianInput,
  MedicationInput,
  MarkLogInput,
} from "./schemas";
export type {
  SeizureItem,
  SeizureStudentRow,
  MedicationItem,
  PhysicianItem,
  MedicationLogItem,
  MedicineAdminResult,
} from "./types";
