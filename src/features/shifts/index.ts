/**
 * Public surface of the Shifts feature. The server-only service
 * (`./services/shifts.service`) is imported directly by server components, never here.
 */
export { ShiftsTable } from "./components/shifts-table";
export { ShiftForm } from "./components/shift-form";
export { ShiftDetailView } from "./components/shift-detail-view";

export {
  listShiftsAction,
  exportShiftsAction,
  createShiftAction,
  updateShiftAction,
  deactivateShiftAction,
  activateShiftAction,
  deleteShiftAction,
} from "./actions";

export {
  shiftFormSchema,
  shiftUpdateSchema,
  shiftListQuerySchema,
} from "./schemas";
export type { ShiftFormInput, ShiftListQuery } from "./schemas";
export type { ShiftListItem, ShiftDetail, ShiftTeacher } from "./types";
