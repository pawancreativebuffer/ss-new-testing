/**
 * Public surface of the Dashboard feature (Phase 8). The server-only service
 * (`./services/dashboard.service`) is imported directly by the page (a server component).
 */
export { MetricCards } from "./components/metric-cards";
export { AttendanceCards } from "./components/attendance-cards";
export { PendingPanels } from "./components/pending-panels";

export type {
  DashboardData,
  DashboardMetrics,
  StaffAttendanceSummary,
  ApprovalItem,
  SignInItem,
  AttendancePoint,
  DashboardIncidentItem,
  DashboardEventItem,
} from "./types";
