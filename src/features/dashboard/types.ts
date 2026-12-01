/**
 * Dashboard DTOs — JSON-safe (CLAUDE.md §9a). Aggregated metrics + widgets for the school portal
 * home: metric cards, a weekly attendance series, today's sign-ins, and the pending approval queue.
 */
export interface DashboardMetrics {
  totalStudents: number;
  /** Active students due in today — the register the percentage is read on. */
  expectedToday: number;
  presentToday: number;
  presentPct: number;
  absentToday: number;
  lateToday: number;
  activeStaff: number;
  activeParents: number;
  totalMedia: number;
  totalNotes: number;
  totalIncidents: number;
  totalSkills: number;
  totalGoals: number;
  goalPending: number;
  pendingNotes: number;
  pendingMedia: number;
  pendingProfile: number;
  pendingTotal: number;
}

export interface AttendancePoint {
  date: string;
  /** Short axis label (day-of-month number for the monthly series). */
  label: string;
  /** Full human label for tooltips (e.g. "Mar 5"). */
  full: string;
  present: number;
  /** Students marked absent that day (status 0), the same as "absent today". */
  absent: number;
}

export interface SignInItem {
  kid_id: number;
  name: string | null;
  image_url: string | null;
  status: number;
  status_label: string;
  in_time: string | null;
  out_time: string | null;
}

export interface ApprovalItem {
  id: number;
  type: "note" | "media";
  title: string | null;
  description: string | null;
  student: string | null;
  by: string | null;
  /** Preview thumbnail for media posts (resolved URL). */
  media_url: string | null;
  /** Note attachment URL, if any. */
  attachment_url: string | null;
  created_at: string | null;
}

/** Today's staff attendance, plus the month behind the card's chevron. */
export interface StaffAttendanceSummary {
  /** Staff on the books — the roster the day is read against. */
  total: number;
  presentToday: number;
  /** On the books but not due in today — a part-timer's day off. */
  offToday?: number;
  monthly: AttendancePoint[];
  /**
   * Set for a teacher: the card is their own month — days signed in and
   * weekdays missed — rather than the staff room's day.
   */
  mine?: { present: number; missed: number };
}

export interface DashboardData {
  metrics: DashboardMetrics;
  /** Per-day present/absent for the current calendar month (1st → today). */
  monthly: AttendancePoint[];
  /** The same, for staff — the phone's second attendance card. */
  staff: StaffAttendanceSummary;
  signIns: SignInItem[];
  approvals: ApprovalItem[];
  incidents: DashboardIncidentItem[];
  upcomingEvents: DashboardEventItem[];
  /**
   * Viewer is a plain Teacher — the volume-count cards absent from the legacy teacher
   * dashboard (Total Notes / Incidents / Goal Pending / Type) are hidden for them.
   */
  isTeacher: boolean;
}

export interface DashboardIncidentItem {
  id: number;
  nature_of_injury: string;
  incident_date: string | null;
  incident_time: string | null;
  status: number;
  status_label: string;
  student_names: string[];
}

export interface DashboardEventItem {
  id: number;
  title: string | null;
  description: string | null;
  date: string | null;
  from_time: string | null;
  to_time: string | null;
}
