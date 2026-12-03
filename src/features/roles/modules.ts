/**
 * What a role is granted access to, and at what level.
 *
 * One entry per screen a person reaches from the menu — Students, Parents and
 * Attendance are three decisions, not one "Student Management": a front desk
 * marks attendance without being able to change a child's record. Entries sit
 * under the menu's own headings so the role form reads like the sidebar.
 *
 * The keys are stored against each role, so they never change once shipped; a
 * label can. A module added later is "no access" for every role until somebody
 * grants it, which is the safe way round.
 *
 * Shared by the role form and the server, so nothing here may import from the
 * server.
 */

export const ACCESS = {
  /** Cannot open it at all — the menu entry is not there. */
  NONE: "none",
  /** May look, may not change. */
  READ: "read",
  /** May look and change. */
  WRITE: "write",
  /** Everything, including what only the office does — approvals, deletes. */
  ADMIN: "admin",
} as const;

export type AccessLevel = (typeof ACCESS)[keyof typeof ACCESS];

export const ACCESS_ORDER: AccessLevel[] = [
  ACCESS.NONE,
  ACCESS.READ,
  ACCESS.WRITE,
  ACCESS.ADMIN,
];

export const ACCESS_LABEL: Record<AccessLevel, string> = {
  none: "No access",
  read: "Read",
  write: "Write",
  admin: "Admin",
};

/** Whether `level` reaches at least `needed`. */
export function reaches(level: AccessLevel, needed: AccessLevel): boolean {
  return ACCESS_ORDER.indexOf(level) >= ACCESS_ORDER.indexOf(needed);
}

/**
 * Which children a role's records are about.
 *
 * Levels say what may be done; this says to whom. A role with no scope sees
 * no child at all — a new role starts closed, never open.
 */
export const ROLE_SCOPE = {
  /** Every child in the school. */
  ALL: "all",
  /** Children in the rooms the person is assigned to. */
  ROOMS: "rooms",
  /** Only children assigned to the person by name (a therapist's caseload). */
  ASSIGNED: "assigned",
  /** A parent's own children. */
  OWN_CHILDREN: "own_children",
  /** No child records. */
  NONE: "none",
} as const;

export type RoleScope = (typeof ROLE_SCOPE)[keyof typeof ROLE_SCOPE];

export const ROLE_SCOPE_LABEL: Record<RoleScope, string> = {
  all: "Every student",
  rooms: "Students in their rooms",
  assigned: "Students assigned to them",
  own_children: "Their own children",
  none: "No students",
};

/** Broadest first — when two roles disagree, the broader one wins. */
export const ROLE_SCOPE_ORDER: RoleScope[] = [
  ROLE_SCOPE.ALL,
  ROLE_SCOPE.ROOMS,
  ROLE_SCOPE.ASSIGNED,
  ROLE_SCOPE.OWN_CHILDREN,
  ROLE_SCOPE.NONE,
];

export interface AccessModule {
  key: string;
  label: string;
  group: string;
  /** What Admin adds here beyond Write, when it is something specific. */
  admin?: string;
  /** The levels this screen offers, when not all four. */
  levels?: readonly AccessLevel[];
}

export const ACCESS_MODULES: readonly AccessModule[] = [
  {
    key: "dashboard",
    label: "Dashboard",
    group: "Main",
    /* A page to look at: nothing on it is written, so there is no Write or
       Admin. Approving a note or an upload from it is Admin on Notes, Media
       or Daily activity - the module the queue belongs to. */
    levels: [ACCESS.NONE, ACCESS.READ],
  },

  {
    key: "students",
    label: "Students",
    group: "Student Management",
    admin: "Add, deactivate and delete students",
  },
  {
    key: "student_health",
    label: "Medications & physicians",
    group: "Student Management",
    admin: "Remove medications and physicians",
  },
  {
    key: "parents",
    label: "Parents",
    group: "Student Management",
    admin: "Remove parents",
  },
  {
    key: "student_attendance",
    label: "Attendance",
    group: "Student Management",
    admin: "Delete attendance records",
  },

  {
    key: "staff",
    label: "Staff list",
    group: "Staff Management",
    admin: "Add, activate, deactivate and delete staff",
  },
  {
    key: "staff_attendance",
    label: "Staff attendance",
    group: "Staff Management",
    admin: "Delete staff punches",
    /* Nobody writes another person's punches here: each member of staff
       checks in for themselves. So there is no Write. */
    levels: [ACCESS.NONE, ACCESS.READ, ACCESS.ADMIN],
  },
  {
    key: "payroll",
    label: "Payroll",
    group: "Staff Management",
    admin: "Add and delete payroll entries",
  },
  {
    key: "shifts",
    label: "Shifts",
    group: "Staff Management",
    admin: "Add, activate, deactivate and delete shifts",
  },

  {
    key: "messages",
    label: "Messages",
    group: "Messages",
    admin: "Office chats, broadcast to staff, delete own messages",
  },

  {
    key: "media",
    label: "Media",
    group: "Media",
    admin: "Approve and reject posts, delete posts and comments",
  },

  {
    key: "daily_activity",
    label: "Daily activity",
    group: "Daily Activity",
    admin: "Approve media and notes",
    /* Nothing is written here: posts come from Media and notes from Notes.
       So there is no Write. */
    levels: [ACCESS.NONE, ACCESS.READ, ACCESS.ADMIN],
  },

  {
    key: "seizures",
    label: "Seizures",
    group: "Seizures & Incidents",
    admin: "Delete seizure logs",
  },
  {
    key: "incidents",
    label: "Incidents",
    group: "Seizures & Incidents",
    admin: "Approve, decline and sign as the office, delete reports",
  },

  {
    key: "rooms",
    label: "Rooms",
    group: "School Office",
    admin: "Add, deactivate and activate rooms",
  },
  {
    key: "documents",
    label: "Documents",
    group: "School Office",
    admin: "Send to staff, see every document, delete documents",
  },
  {
    key: "notes",
    label: "Notes",
    group: "School Office",
    admin: "Approve and delete notes",
  },
  {
    key: "questionnaire",
    label: "Questionnaire",
    group: "School Office",
    admin: "Write and delete questions, read every answer",
    /* Answering is everybody's; writing the questions is Admin. So there is
       no Write. */
    levels: [ACCESS.NONE, ACCESS.READ, ACCESS.ADMIN],
  },

  {
    key: "goal_week",
    label: "Weekly sheet",
    group: "Goals & Assessment",
    admin: "Change days in a closed quarter",
  },
  {
    key: "goal_assessments",
    label: "Assessments",
    group: "Goals & Assessment",
    admin:
      "Add, duplicate, deactivate, reactivate and delete assessments and goals",
  },
  {
    key: "goal_setup",
    label: "Goal setup",
    group: "Goals & Assessment",
    admin: "Manage school years, delete templates, skills and tasks",
  },

  {
    key: "calendar",
    label: "School calendar",
    group: "Events & Schedule",
    admin: "Activate, deactivate and delete calendars",
  },
  {
    key: "custom_events",
    label: "Custom events",
    group: "Events & Schedule",
    admin: "Deactivate and activate events",
  },

  { key: "campaigns", label: "Campaigns", group: "Campaigns" },

  {
    key: "fundraising",
    label: "Fundraising",
    group: "Admin",
    admin: "Add events, activate and deactivate them, delete sponsor images",
  },
  {
    key: "jobs",
    label: "Jobs & candidates",
    group: "Admin",
    admin: "Post and delete jobs, delete candidates",
  },
  {
    key: "logs",
    label: "Logs",
    group: "Admin",
    /* Logs are only read. So there is no Write or Admin. */
    levels: [ACCESS.NONE, ACCESS.READ],
  },
];

export const ACCESS_MODULE_KEYS = new Set(ACCESS_MODULES.map((m) => m.key));

/**
 * The pages each module opens — the menu entry and everything under it.
 *
 * Read by the sidebar to hide what a role cannot reach and by the proxy to
 * turn away a typed-in address. The longest match wins, so `/staff/attendance`
 * is Staff attendance, not Staff list. A module with no page of its own (a tab
 * inside a student's record) is absent here.
 */
const MODULE_PATHS: Record<string, string[]> = {
  dashboard: ["/dashboard"],
  students: ["/students"],
  parents: ["/parents"],
  student_attendance: ["/attendance"],
  staff: ["/staff"],
  staff_attendance: ["/staff/attendance"],
  payroll: ["/payroll"],
  shifts: ["/shifts"],
  messages: ["/messages", "/conversations"],
  media: ["/media"],
  daily_activity: ["/daily-activity"],
  notes: ["/notes"],
  campaigns: ["/campaigns"],
  seizures: ["/seizures"],
  incidents: ["/incidents"],
  rooms: ["/rooms"],
  documents: ["/documents"],
  questionnaire: ["/questionnaire"],
  goal_week: ["/goal-assessment/week"],
  goal_assessments: ["/goal-assessment", "/assessments"],
  goal_setup: ["/goal-assessment/setup", "/goals", "/types"],
  calendar: ["/calendar"],
  custom_events: ["/custom-events"],
  logs: ["/logs"],
  fundraising: ["/fundraising"],
  jobs: ["/jobs", "/candidates"],
};

/**
 * Pages everybody signed in may open whatever their role: their own settings
 * and password, their notifications, and their own staff file — profile and
 * attendance, which the server answers for the person asking and nobody else.
 */
export const OPEN_PATHS = [
  "/settings",
  "/notifications",
  "/my-profile",
  "/my-attendance",
  /* Payroll is two pages at one address: the office's list with Read on
     Payroll, and anybody else's own punches, which the page and the server
     answer for the person asking and nobody else. */
  "/payroll",
];

/** Pages that are the office's work inside a module: they ask for Admin. */
const ADMIN_PAGES = ["/goal-assessment/ai"];

function under(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/** The module a page belongs to, or null when no module claims it. */
export function moduleForPath(pathname: string): string | null {
  let best: { key: string; length: number } | null = null;
  for (const [key, prefixes] of Object.entries(MODULE_PATHS)) {
    for (const prefix of prefixes) {
      if (under(pathname, prefix) && (!best || prefix.length > best.length)) {
        best = { key, length: prefix.length };
      }
    }
  }
  return best?.key ?? null;
}

/**
 * A page that is a form for adding or changing a record — `/notes/new`,
 * `/rooms/4/edit` — rather than one for reading.
 */
function isFormPage(pathname: string): boolean {
  return /\/(new|edit)$/.test(pathname);
}

/**
 * The level a page asks for: Admin for the office's own pages, Write for a
 * form that adds or changes a record, Read for everything else.
 *
 * The save behind each form is refused on the server below Write already; this
 * keeps a Read role from opening the form at all and filling it in for nothing.
 */
export function pageNeeds(pathname: string): AccessLevel {
  if (ADMIN_PAGES.some((prefix) => under(pathname, prefix))) {
    return ACCESS.ADMIN;
  }
  return isFormPage(pathname) ? ACCESS.WRITE : ACCESS.READ;
}

/**
 * Whether a page opens for somebody with these levels.
 *
 * A page no module claims stays shut unless it is one of the open ones — a
 * screen added later is closed to a written role until somebody maps it.
 */
export function pageAllowed(
  pathname: string,
  levels: Record<string, AccessLevel>,
): boolean {
  if (OPEN_PATHS.some((prefix) => under(pathname, prefix))) return true;
  const key = moduleForPath(pathname);
  return (
    key !== null && reaches(levels[key] ?? ACCESS.NONE, pageNeeds(pathname))
  );
}

/**
 * Where to send somebody a page turned away.
 *
 * A form the role may read but not fill in goes back to what it was opened
 * from — `/notes/12/edit` to the note, `/notes/new` to the list — and anything
 * else to the first page the role reaches.
 */
export function pageFallback(
  pathname: string,
  levels: Record<string, AccessLevel>,
): string {
  const key = moduleForPath(pathname);
  if (
    isFormPage(pathname) &&
    key !== null &&
    (levels[key] ?? ACCESS.NONE) !== ACCESS.NONE
  ) {
    return pathname.replace(/\/(new|edit)$/, "");
  }
  return firstAllowedPath(levels);
}

/** The first page of the first module these levels reach — where to land. */
export function firstAllowedPath(levels: Record<string, AccessLevel>): string {
  for (const m of ACCESS_MODULES) {
    const paths = MODULE_PATHS[m.key];
    if (paths && (levels[m.key] ?? ACCESS.NONE) !== ACCESS.NONE) {
      return paths[0]!;
    }
  }
  return OPEN_PATHS[0]!;
}

/** The headings, in menu order, each with its modules. */
export function accessGroups(): { group: string; modules: AccessModule[] }[] {
  const groups: { group: string; modules: AccessModule[] }[] = [];
  for (const entry of ACCESS_MODULES) {
    const found = groups.find((g) => g.group === entry.group);
    if (found) found.modules.push(entry);
    else groups.push({ group: entry.group, modules: [entry] });
  }
  return groups;
}

/** The levels a module offers on the role form. */
export function levelsOf(
  module: AccessModule | undefined,
): readonly AccessLevel[] {
  return module?.levels ?? ACCESS_ORDER;
}

/**
 * `level`, brought down to the nearest one this module offers.
 *
 * "All: Write" on a role sets the Dashboard to Read, and a role saved with
 * Write there before Write was taken off it reads as Read.
 */
export function fitLevel(
  module: AccessModule | undefined,
  level: AccessLevel,
): AccessLevel {
  const offered = levelsOf(module);
  for (let i = ACCESS_ORDER.indexOf(level); i >= 0; i--) {
    if (offered.includes(ACCESS_ORDER[i]!)) return ACCESS_ORDER[i]!;
  }
  return ACCESS.NONE;
}

/** The module with this key, if there is one. */
export function moduleByKey(key: string): AccessModule | undefined {
  return ACCESS_MODULES.find((m) => m.key === key);
}

/** Every module at one level — the start of a new role, or a group's button. */
export function everything(
  level: AccessLevel,
  modules: readonly AccessModule[] = ACCESS_MODULES,
): Record<string, AccessLevel> {
  return Object.fromEntries(modules.map((m) => [m.key, fitLevel(m, level)]));
}
