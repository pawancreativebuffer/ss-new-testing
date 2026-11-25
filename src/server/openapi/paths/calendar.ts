/**
 * School Calendar endpoints (`/api/school-calendar/*`). Read-only views over the
 * `calendars` table (a JSON `data` blob per calendar) and the custom-event legend
 * (`custom_calendar_events`). Each `calendars.data` holds
 * `{ title, session, first_day_of_school, specialDays: { "YYYY-MM-DD": [types] } }`;
 * special-day `types` reference the predefined `CALENDAR_LEGEND` slugs plus any active
 * custom events (CLAUDE.md §6).
 *
 * Every operation is guarded by `getBearerUser` — a valid **Bearer token** is required;
 * a request without (or with an invalid) token receives `401`.
 */
import { BEARER, ERR, ok, pathParam } from "../kit";
import type { PathsObject } from "../types";

const TAG = "School Calendar";

/** A special day within a calendar's `data.specialDays` map. */
const specialDaySchema = {
  type: "object",
  properties: {
    date: { type: "string", format: "date", example: "2024-11-28" },
    types: {
      type: "array",
      description:
        "Legend slugs for this day (predefined `CALENDAR_LEGEND` types " +
        "`firstDay` · `lastDay` · `closed` · `newQuarter` · `reportsIssued` · `party` · " +
        "`employeePlanning` · `noAftercare`, plus any active custom-event `type` slugs).",
      items: { type: "string" },
      example: ["closed", "party"],
    },
  },
} as const;

/** Full calendar detail (`CalendarDetail`) returned by `latest` and `show`. */
const calendarDetailSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 3 },
    status: {
      type: "integer",
      description: "1 Active · 0 Inactive.",
      example: 1,
    },
    title: { type: "string", nullable: true, example: "2024–2025 School Year" },
    session: { type: "string", nullable: true, example: "2024-2025" },
    first_day_of_school: {
      type: "string",
      format: "date",
      nullable: true,
      example: "2024-08-12",
    },
    special_days: {
      type: "array",
      description:
        "Flattened `data.specialDays` map (one entry per calendar date).",
      items: specialDaySchema,
    },
    data: {
      type: "object",
      description:
        "The raw `calendars.data` JSON — `{ title, session, first_day_of_school, " +
        "specialDays }` plus any unknown keys from the legacy builder (round-tripped on save).",
      additionalProperties: true,
      example: {
        title: "2024–2025 School Year",
        session: "2024-2025",
        first_day_of_school: "2024-08-12",
        specialDays: {
          "2024-08-12": ["firstDay"],
          "2024-11-28": ["closed", "party"],
          "2025-05-30": ["lastDay"],
        },
      },
    },
  },
} as const;

const calendarDetailExample = {
  data: {
    id: 3,
    status: 1,
    title: "2024–2025 School Year",
    session: "2024-2025",
    first_day_of_school: "2024-08-12",
    special_days: [
      { date: "2024-08-12", types: ["firstDay"] },
      { date: "2024-11-28", types: ["closed", "party"] },
      { date: "2025-05-30", types: ["lastDay"] },
    ],
    data: {
      title: "2024–2025 School Year",
      session: "2024-2025",
      first_day_of_school: "2024-08-12",
      specialDays: {
        "2024-08-12": ["firstDay"],
        "2024-11-28": ["closed", "party"],
        "2025-05-30": ["lastDay"],
      },
    },
  },
  message: "OK",
  status: 200,
};

/** One active custom-event legend entry (`CustomEventItem`). */
const customEventItemSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 5 },
    label: { type: "string", example: "Field Trip" },
    color: { type: "string", description: "CSS color.", example: "#2f80ed" },
    type: {
      type: "string",
      description:
        "camelCase slug derived from the label; matches `specialDays` type keys.",
      example: "fieldTrip",
    },
    is_deleted: { type: "boolean", example: false },
  },
} as const;

const calendarIdParam = pathParam("id", "Calendar id.", { type: "integer" }, 3);

export const calendarPaths: PathsObject = {
  "/api/school-calendar/latest": {
    get: {
      tags: [TAG],
      summary: "Get the active calendar",
      description:
        "Return the current **active** school calendar (the first `status = 1` calendar; " +
        "legacy `getLatestCalendar`) as full detail with its flattened special days and raw " +
        "`data` JSON. Returns `null` when no active calendar exists. **Requires a Bearer " +
        "token**; other callers receive `401`.",
      security: BEARER,
      responses: {
        "200": ok(
          "The active calendar (or `null`).",
          { ...calendarDetailSchema, nullable: true },
          { example: calendarDetailExample },
        ),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "500": ERR.serverError,
      },
    },
  },

  "/api/school-calendar/legend": {
    get: {
      tags: [TAG],
      summary: "List the custom-event legend",
      description:
        "Return the active **custom** calendar events (legacy `getLegend`) — the reusable, " +
        "school-defined legend entries stored in `custom_calendar_events`. These complement " +
        "the predefined `CALENDAR_LEGEND` slugs used in each calendar's `specialDays`. " +
        "**Requires a Bearer token**; other callers receive `401`.",
      security: BEARER,
      responses: {
        "200": ok(
          "The active custom-event legend entries.",
          { type: "array", items: customEventItemSchema },
          {
            example: {
              data: [
                {
                  id: 5,
                  label: "Field Trip",
                  color: "#2f80ed",
                  type: "fieldTrip",
                  is_deleted: false,
                },
                {
                  id: 8,
                  label: "Picture Day",
                  color: "#eb5757",
                  type: "pictureDay",
                  is_deleted: false,
                },
              ],
              message: "OK",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "500": ERR.serverError,
      },
    },
  },

  "/api/school-calendar/show/{id}": {
    get: {
      tags: [TAG],
      summary: "Get calendar detail",
      description:
        "Return one calendar by id (legacy `show`) as full detail with its flattened special " +
        "days and raw `data` JSON. **Requires a Bearer token**; other callers receive `401`. " +
        "An invalid id returns `422`; an unknown id returns `404`.",
      security: BEARER,
      parameters: [calendarIdParam],
      responses: {
        "200": ok("The calendar.", calendarDetailSchema, {
          example: calendarDetailExample,
        }),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "404": ERR.notFound,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },
};
