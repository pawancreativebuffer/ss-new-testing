/**
 * Calendar feature DTOs — JSON-safe. Mirror the legacy `calendars` (JSON `data`),
 * `custom_calendar_events` (the legend / reusable event types), and `app_events`
 * (CLAUDE.md §6). A calendar's `data` JSON holds `{ title, session, first_day_of_school,
 * specialDays: { "YYYY-MM-DD": [types] } }`. `status`: 1 = Active, 0 = Inactive.
 */

/** Parsed `calendars.data` JSON. Extra keys from the legacy builder are preserved on save. */
export interface CalendarData {
  title?: string;
  session?: string;
  first_day_of_school?: string;
  specialDays?: Record<string, string[]>;
  [key: string]: unknown;
}

export interface CalendarListItem {
  id: number;
  title: string | null;
  session: string | null;
  event_count: number;
  status: number;
  last_modified: string | null;
}

export interface SpecialDay {
  date: string;
  types: string[];
}

export interface CalendarDetail {
  id: number;
  status: number;
  title: string | null;
  session: string | null;
  first_day_of_school: string | null;
  special_days: SpecialDay[];
  /** The raw JSON, so an edit round-trips unknown keys. */
  data: CalendarData;
}

export interface CustomEventItem {
  id: number;
  label: string;
  color: string;
  type: string;
  is_deleted: boolean;
}
