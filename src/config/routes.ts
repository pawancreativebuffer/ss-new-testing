/**
 * Centralized, type-safe route definitions. Never hardcode path strings in components —
 * import from here so routes are refactor-safe and discoverable.
 *
 * Mirrors the four app tiers documented in CLAUDE.md §4.
 */
export const ROUTES = {
  home: "/",

  auth: {
    login: "/login",
    // The school-management portal lives at the root; its login is `/login`.
    schoolAdminLogin: "/login",
  },

  // School-management portal — lives at the application root (no `/school-admin` segment).
  schoolAdmin: {
    root: "/dashboard",
    dashboard: "/dashboard",
    students: "/students",
    studentNew: "/students/new",
    studentDetail: (id: string | number) => `/students/${id}`,
    studentEdit: (id: string | number) => `/students/${id}/edit`,
    studentMedicationLog: (id: string | number) =>
      `/students/${id}/medication-log`,
    staff: "/staff",
    staffAttendance: "/staff/attendance",
    staffNew: "/staff/new",
    staffDetail: (id: string | number) => `/staff/${id}`,
    staffEdit: (id: string | number) => `/staff/${id}/edit`,
    parents: "/parents",
    parentDetail: (id: string | number) => `/parents/${id}`,
    rooms: "/rooms",
    roomNew: "/rooms/new",
    roomDetail: (id: string | number) => `/rooms/${id}`,
    roomEdit: (id: string | number) => `/rooms/${id}/edit`,
    roomHistory: "/rooms/history",
    roomHistoryFor: (id: string | number) => `/rooms/history?room=${id}`,
    attendance: "/attendance",
    payroll: "/payroll",
    /* A teacher's own file, the three pages the app gives them. */
    myProfile: "/my-profile",
    /* The code on the wall, for staff to scan with the app. */
    myAttendance: "/my-attendance",
    shifts: "/shifts",
    shiftNew: "/shifts/new",
    shiftDetail: (id: string | number) => `/shifts/${id}`,
    shiftEdit: (id: string | number) => `/shifts/${id}/edit`,
    // Assessments (Skill/Type → Task/Goal → KidsAssessment → Trial) — Phase 5a.
    assessments: "/assessments",
    assessmentDetail: (id: string | number) => `/assessments/${id}`,
    assessmentEdit: (id: string | number) => `/assessments/${id}/edit`,
    // Goals & Assessment — the new module: assessments, the weekly sheet and
    // the goals the school writes. The legacy `/goals` below is the old one.
    goalAssessment: "/goal-assessment",
    goalWeek: "/goal-assessment/week",
    goalSetup: "/goal-assessment/setup",
    skills: "/types", // legacy "Skills" == new-design "Types"
    goals: "/goals", // legacy "Tasks" == new-design "Goals"
    goalNew: "/goals/new",
    goalDetail: (id: string | number) => `/goals/${id}`,
    goalEdit: (id: string | number) => `/goals/${id}/edit`,

    // Incidents (multi-party e-signature workflow) — Phase 5b.
    incidents: "/incidents",
    incidentNew: "/incidents/new",
    incidentDetail: (id: string | number) => `/incidents/${id}`,
    incidentEdit: (id: string | number) => `/incidents/${id}/edit`,

    // Track Seizures — Phase 5c.
    seizures: "/seizures",
    seizureNew: "/seizures/new",
    seizureEdit: (id: string | number) => `/seizures/${id}/edit`,
    seizureLogs: (kidId: string | number) => `/seizures/${kidId}/logs`,

    dailyActivity: "/daily-activity",
    dailyActivityApprovedNotes: "/daily-activity/approved-notes",
    dailyActivityMedia: "/daily-activity/pending-media",
    dailyActivityNotes: "/daily-activity/pending-notes",
    notes: "/notes",
    noteNew: "/notes/new",
    noteDetail: (id: string | number) => `/notes/${id}`,
    noteEdit: (id: string | number) => `/notes/${id}/edit`,
    questionnaire: "/questionnaire",
    questionnaireNew: "/questionnaire/new",
    questionnaireEdit: (id: string | number) => `/questionnaire/${id}/edit`,
    questionnaireResponse: (userId: string | number) =>
      `/questionnaire/responses/${userId}`,
    calendar: "/calendar",
    calendarNew: "/calendar/new",
    calendarDetail: (id: string | number) => `/calendar/${id}`,
    calendarEdit: (id: string | number) => `/calendar/${id}/edit`,
    customEvents: "/custom-events",
    documents: "/documents",
    media: "/media",
    mediaWaiting: "/media/waiting",
    mediaRejected: "/media/rejected",
    /*
     * A child's own gallery sits under `student`, not directly under `media`.
     *
     * `/media/<id>` shared its shape with `/media/waiting` and
     * `/media/rejected`: opening either pile from the tabs was read as a child
     * with the id "waiting", and the office got a 404 where the pile should be.
     */
    mediaGallery: (kidId: string | number) => `/media/student/${kidId}`,
    messages: "/messages",
    conversations: "/conversations",
    fundraising: "/fundraising",
    // Fundraising sub-menu (legacy `schoolManagement.fundraising.*`).
    fundraisingLiveEvents: "/fundraising/live-events",
    fundraisingPastEvents: "/fundraising/past-events",
    fundraisingWebsite: "/fundraising/website",
    fundraisingEventNew: "/fundraising/events/new",
    fundraisingEventDetail: (slug: string) => `/fundraising/events/${slug}`,
    fundraisingEventEdit: (slug: string) => `/fundraising/events/${slug}/edit`,
    jobs: "/jobs",
    jobNew: "/jobs/new",
    jobDetail: (id: string | number) => `/jobs/${id}`,
    jobEdit: (id: string | number) => `/jobs/${id}/edit`,
    candidates: "/candidates",
    candidateDetail: (id: string | number) => `/candidates/${id}`,
    notifications: "/notifications",
    /*
     * Campaigns, Roles and the AI score card exist in the phone app as screens
     * with no backend behind them yet — argued over before anything is built.
     * The portal carries the same three so the two products read alike.
     */
    campaigns: "/campaigns",
    roles: "/roles",
    goalAi: "/goal-assessment/ai",
    settings: "/settings",
    logs: "/logs",
  },

  user: {
    root: "/user",
    profile: "/user/profile",
    pledges: "/user/pledges",
  },

  public: {
    giftCards: "/gift-cards",
    cardDetail: (id: string | number) => `/card-detail/${id}`,
    checkout: "/checkout",
    cart: "/cart",
    pledgeThankYou: (id: string | number) => `/thank-you/pledge/${id}`,
    donate: "/donate",
    donationThankYou: "/thank-you/donation",
    summerCamp: "/summer-camp",
    campThankYou: "/thank-you/camp",
    jobList: "/job-list",
    jobDetail: (id: string | number) => `/job-detail/${id}`,
    event: (pagename: string) => `/${pagename}`,
    aboutUs: "/about-us",
    privacyPolicy: "/privacy-policy",
    faq: "/faq",
    contactUs: "/contact-us",
    terms: "/terms-and-conditions",
  },

  api: {
    base: "/api",
  },
} as const;
