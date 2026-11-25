/**
 * Public surface of the Payroll feature. The server-only service
 * (`./services/payroll.service`) is imported directly by route handlers, never here.
 */
export { PayrollTable } from "./components/payroll-table";

export {
  listPayrollAction,
  exportPayrollAction,
  getPayrollDetailAction,
  listTeacherOptionsAction,
  deletePayrollDayAction,
  storePayrollDayAction,
  updatePayrollPunchAction,
  deletePayrollPunchAction,
} from "./actions";

export {
  payrollListQuerySchema,
  payrollDetailQuerySchema,
  deletePayrollDaySchema,
  deletePayrollPunchSchema,
  storePayrollSchema,
  updatePayrollSchema,
} from "./schemas";
export type {
  PayrollListQuery,
  PayrollDetailQuery,
  DeletePayrollDayInput,
  DeletePayrollPunchInput,
  StorePayrollInput,
  UpdatePayrollInput,
} from "./schemas";
export type { PayrollItem, PayrollDetailRow, TeacherOption } from "./types";
export { MyPayrollCalendar } from "./components/my-payroll-calendar";
