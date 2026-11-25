/**
 * Domain constants ported from the legacy Laravel app (`config/constants.php`).
 * See CLAUDE.md §5 (roles) and §14 (enums). Keep this as the single source of truth
 * for enum-like values so features never hardcode magic numbers.
 */

/**
 * User roles — integer `users.role` in the legacy schema (CLAUDE.md §5).
 *
 * The app has three people-facing roles: School Admin (the top), Staff and
 * Parent. Kid, Frontend User and Fundraising are kinds of account record, not
 * roles anybody works in. The legacy Admin (1) ran the old website panel; it is
 * not part of this app and does not sign in to it.
 *
 * Custom (8) is a member of staff working under a role the office wrote on the
 * Roles page: what they may do comes from that role alone, never from the
 * Teacher checks in code. The old dashboard does not know the number, so it
 * does not let them in.
 */
export const ROLE = {
  TEACHER: 2,
  KID: 3,
  FRONTEND_USER: 4,
  SCHOOL_ADMIN: 5,
  FUNDRAISING: 6,
  PARENT: 7,
  CUSTOM: 8,
} as const;

export type Role = (typeof ROLE)[keyof typeof ROLE];

export const ROLE_LABEL: Record<Role, string> = {
  [ROLE.TEACHER]: "Staff",
  [ROLE.KID]: "Kid",
  [ROLE.FRONTEND_USER]: "Frontend User",
  [ROLE.SCHOOL_ADMIN]: "School Admin",
  [ROLE.FUNDRAISING]: "Fundraising",
  [ROLE.PARENT]: "Parent",
  [ROLE.CUSTOM]: "Custom role",
};

/**
 * The office — whoever keeps the school's records.
 *
 * A student's own details, their family, their room and whether they are on the
 * roll are theirs to write; a teacher works with the children on their roster
 * and the day's care. The phone app draws the same line (`isAdminRole`).
 *
 * School Admin is the top of the app. The legacy Admin (role 1) ran the old
 * website panel and has no place here: it does not sign in to this app.
 */
export const OFFICE_ROLES: readonly Role[] = [ROLE.SCHOOL_ADMIN];

/** Roles allowed into the school-management portal (legacy `schoolManagementAccess`). */
export const SCHOOL_PORTAL_ROLES: readonly Role[] = [
  ROLE.TEACHER,
  ROLE.SCHOOL_ADMIN,
];

/** Disease / disability taxonomy (legacy `disease_type`). */
export const DISEASE_TYPE: Record<number, string> = {
  1: "Hearing Impairment",
  2: "Locomotor disability",
  3: "Leprosy cured person",
  4: "Mental illness",
  5: "Learning Disabilities",
  6: "Person with low vision",
  7: "Blindness",
  8: "Occupational therapy",
};

/** Assessment codes (legacy `assessments`). */
export const ASSESSMENT_CODES = ["IND", "GP", "PP", "VP", "FP"] as const;

/** Attendance status (legacy `attendances.status`). */
export const ATTENDANCE_STATUS = {
  ABSENT: 0,
  PRESENT: 1,
  HALF_DAY: 2,
  LATE: 3,
  /** Reports-only bucket (never stored directly). */
  LEAVE: 4,
} as const;

/** Attendance row discriminator (legacy `attendances.type`). */
export const ATTENDANCE_TYPE = {
  TEACHER: 1,
  STUDENT: 2,
} as const;

/**
 * QR + GPS check-in rules (legacy `AttendanceQrService` + `config/constants.php`).
 * Production defaults: Fort Lauderdale campus, 100 m radius, 60 s QR freshness. The legacy
 * service hardcoded a relaxed test location/radius (CLAUDE.md §13, plan D1–D3); set
 * `ATTENDANCE_GEOFENCE_RELAXED=1` to widen the radius/accuracy gate for testing.
 */
const GEOFENCE_RELAXED = process.env.ATTENDANCE_GEOFENCE_RELAXED === "1";

/**
 * An environment number, or the default when it is not a usable one.
 *
 * `Number()` alone was dangerous here. A typo such as `26,138` (a comma for the
 * dot) becomes `NaN`, and the server's guard is `distance > RADIUS_METERS` —
 * which is `false` for `NaN`. So one wrong character in a config file did not
 * crash anything; it silently switched the geofence off and let a check-in
 * through from anywhere on earth. A geofence that fails open is worse than one
 * that fails loudly.
 *
 * `min`/`max` catch the other half of the same mistake: swapped latitude and
 * longitude, or degrees pasted where metres belong.
 */
function envNumber(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    console.warn(
      `[config] ignoring out-of-range value ${JSON.stringify(raw)}; using ${fallback}`,
    );
    return fallback;
  }
  return value;
}

export const ATTENDANCE_QR = {
  /** Campus centre (Fort Lauderdale, FL — legacy `config/constants.php`). */
  CAMPUS_LAT: envNumber(process.env.ATTENDANCE_CAMPUS_LAT, 26.1224, -90, 90),
  CAMPUS_LON: envNumber(process.env.ATTENDANCE_CAMPUS_LON, -80.1373, -180, 180),
  /**
   * Allowed distance from campus (metres).
   *
   * 5000 to match what the live app actually enforces. The legacy portal ships
   * two numbers and it is easy to pick the wrong one: `IDEAL_DISTANCE` (100) is
   * only used inside the PHP, while the app is handed `SUPER_SCHOOL_RADIUS`
   * (5000) as `dashboard.radius` and checks against that
   * (RN-Super-School/src/utils/location.utils.js → `isPointInsideQuadrilateral`,
   * `is_in_area = inArea || minDistance <= radius`). This side was set to 100,
   * fifty times stricter than the app parents are using today.
   */
  RADIUS_METERS: envNumber(
    process.env.ATTENDANCE_CAMPUS_RADIUS_M,
    GEOFENCE_RELAXED ? 10000 : 5000,
    1,
    50_000,
  ),
  /** Reject GPS fixes worse than this accuracy (metres). */
  ACCURACY_MAX_METERS: envNumber(
    process.env.ATTENDANCE_ACCURACY_MAX_M,
    GEOFENCE_RELAXED ? 5000 : 100,
    1,
    50_000,
  ),
  /**
   * The last hour a child may be dropped off, on the school's own clock.
   *
   * Ten in the morning: the register is taken, the rooms are settled, and a
   * child arriving after it is a conversation with the office rather than a tap
   * on a phone. Only drop-offs — a child can be collected at any hour, for a
   * temperature or an early afternoon, and that must never be in the way.
   */
  DROP_CUTOFF_HOUR: 10,
} as const;

/**
 * Timezone attendance times are written in.
 *
 * Legacy `config('app.attendance_timezone')`. The server's own clock is used,
 * never the client's, so changing a device's clock cannot forge a time.
 */
export const ATTENDANCE_TIMEZONE =
  process.env.ATTENDANCE_TIMEZONE ?? "America/New_York";

/** Default shift envelope used when a teacher/attendance row has no shift (legacy fallbacks). */
export const SHIFT_DEFAULTS = {
  START_TIME: "07:50",
  END_TIME: "15:50",
  HOURS: 8,
} as const;

/** Staff leave types (legacy `leaveType`). */
export const LEAVE_TYPES = [
  { value: "Regular", label: "Regular" },
  { value: "EL", label: "Earned Leave" },
  { value: "SL", label: "Sick Leave" },
  { value: "HL", label: "Half-day Leave" },
  { value: "WFH", label: "Work From Home" },
  { value: "Un-Approved", label: "Un-Approved" },
] as const;

/** A school-calendar legend entry (legacy `config/constants.php` `legend`). */
export interface CalendarLegendEntry {
  /** Matches the `type` keys stored in `calendars.data.specialDays`. */
  type: string;
  label: string;
  /** CSS color, or "transparent" for shape-only markers (first/last day). */
  color: string;
  /** Marker shape for the first/last day of school. */
  shape?: "circle" | "triangle";
}

/**
 * Predefined calendar legend (legacy `config/constants.php` `legend`). The detail/builder
 * views merge this with the active custom events from `custom_calendar_events`.
 */
export const CALENDAR_LEGEND: readonly CalendarLegendEntry[] = [
  {
    type: "firstDay",
    label: "FIRST DAY OF SCHOOL",
    color: "transparent",
    shape: "circle",
  },
  {
    type: "lastDay",
    label: "LAST DAY OF SCHOOL",
    color: "transparent",
    shape: "triangle",
  },
  { type: "closed", label: "SCHOOL IS CLOSED", color: "#37751c" },
  { type: "newQuarter", label: "NEW QUARTER STARTS", color: "#01ffff" },
  { type: "reportsIssued", label: "PROGRESS REPORTS ISSUED", color: "#ffff01" },
  { type: "party", label: "SCHOOL PARTY", color: "#fe0000" },
  { type: "employeePlanning", label: "EMPLOYEE PLANNING", color: "#fe9901" },
  { type: "noAftercare", label: "NO AFTERCARE", color: "#9a01ff" },
];

/** Pagination defaults used across data tables. */
export const PAGINATION = {
  DEFAULT_PAGE: 1,
  DEFAULT_PAGE_SIZE: 20,
  PAGE_SIZE_OPTIONS: [10, 20, 50, 100],
} as const;

/** Local-storage / cookie keys. */
export const STORAGE_KEYS = {
  THEME: "ss-theme",
  AUTH_TOKEN: "ss-auth-token",
  SIDEBAR_STATE: "ss-sidebar",
} as const;

/* ------------------------------- Summer Camp ------------------------------ */

/**
 * Summer-camp registration fee (legacy `Api\CampController`: hardcoded `(95 + 2.85)` = the
 * recorded `amount = 97.85`). The legacy app charged this flat fee regardless of how many
 * sessions were selected; per-session prices appear in the session labels for information only.
 */
export const CAMP_FEE = 97.85;

/**
 * Camp sessions the registrant chooses among (legacy `config/constants.php` `sessions`). Keys are
 * the ids stored in `camp_registrations_sessions.sessions`. Update this list each season — these
 * are the most recent (2025) sessions from the legacy config.
 */
export const CAMP_SESSIONS: readonly { id: number; label: string }[] = [
  { id: 1, label: "June 23rd - June 27th ($450)" },
  { id: 2, label: "June 30th - July 3rd ($360)" },
  { id: 3, label: "July 7th - July 11th ($450)" },
  { id: 4, label: "July 14th - July 18th ($450)" },
];

/** Camp t-shirt sizes (legacy `config/constants.php` `tShirts`). Keys map to `camp_registrations.tshirt`. */
export const CAMP_TSHIRT_SIZES: readonly { id: number; label: string }[] = [
  { id: 1, label: "Youth Small" },
  { id: 2, label: "Youth Medium" },
  { id: 3, label: "Youth Large" },
  { id: 4, label: "Youth X-Large" },
  { id: 5, label: "Adult Small" },
  { id: 6, label: "Adult Medium" },
  { id: 7, label: "Adult Large" },
  { id: 8, label: "Adult X-Large" },
];

/** Camp registration `type` (legacy comment `1 => Summer`). */
export const CAMP_TYPE_SUMMER = 1;

/**
 * `rooms.room_type` — the two kinds of room a school runs.
 *
 * A child is *in* one full-time room, and may also attend one part-time room —
 * a therapy or an after-school group they go to from it. The two assignments
 * are separate: setting one never replaces the other.
 */
export const ROOM_TYPE = {
  PART_TIME: 0,
  FULL_TIME: 1,
} as const;
