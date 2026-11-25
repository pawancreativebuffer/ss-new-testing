/**
 * Public surface of the Calendar feature. The server-only service
 * (`./services/calendar.service`) is imported directly by route handlers/pages, never here.
 */
export { CalendarsTable } from "./components/calendars-table";
export { CalendarForm } from "./components/calendar-form";
export { CalendarDetailView } from "./components/calendar-detail-view";
export { CustomEventsTable } from "./components/custom-events-table";

export {
  listCalendarsAction,
  createCalendarAction,
  updateCalendarAction,
  setCalendarStatusAction,
  deleteCalendarAction,
  listCustomEventsAction,
  listCustomEventsPageAction,
  listLegendAction,
  createCustomEventAction,
  updateCustomEventAction,
  deleteCustomEventAction,
  restoreCustomEventAction,
} from "./actions";

export type {
  CalendarListItem,
  CalendarDetail,
  CustomEventItem,
  SpecialDay,
} from "./types";
