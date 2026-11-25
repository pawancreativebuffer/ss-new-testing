/**
 * Public surface of the Incidents feature. The server-only service
 * (`./services/incidents.service`) is imported directly by server components.
 */
export { IncidentsTable } from "./components/incidents-table";
export { IncidentForm } from "./components/incident-form";
export { IncidentDetailView } from "./components/incident-detail-view";
export { StudentIncidents } from "./components/student-incidents";
export { ApproveDialog } from "./components/approve-dialog";
export { DeclineDialog } from "./components/decline-dialog";
export { SignaturePad } from "./components/signature-pad";

export {
  listIncidentsAction,
  getStudentIncidentsAction,
  exportIncidentsAction,
  createIncidentAction,
  updateIncidentAction,
  deleteIncidentAction,
  declineIncidentAction,
  approveIncidentAction,
  teacherSignIncidentAction,
} from "./actions";

export {
  incidentCreateSchema,
  incidentUpdateSchema,
  incidentDeclineSchema,
  incidentApproveSchema,
  incidentTeacherSignSchema,
  incidentListQuerySchema,
  incidentApiListQuerySchema,
} from "./schemas";
export type {
  IncidentCreateInput,
  IncidentUpdateInput,
  IncidentDeclineInput,
  IncidentApproveInput,
  IncidentTeacherSignInput,
  IncidentListQuery,
  IncidentApiListQuery,
} from "./schemas";
export { INCIDENT_STATUS, INCIDENT_STATUS_LABEL } from "./types";
export type {
  IncidentListItem,
  IncidentDetail,
  IncidentStudent,
} from "./types";
