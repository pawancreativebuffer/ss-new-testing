/** Logs viewer DTOs — JSON-safe (no Prisma `BigInt`/`Date`). All read-only. */
export interface ErrorLogRow {
  id: number;
  user_id: number | null;
  user_name: string | null;
  url: string | null;
  method: string | null;
  message: string | null;
  status_code: number | null;
  created_at: string | null;
}

export interface ErrorLogDetail extends ErrorLogRow {
  exception: string | null;
  stack_trace: string | null;
  payload: string | null;
  response: string | null;
  info: string | null;
}

export interface ActivityLogRow {
  id: number;
  user_id: number | null;
  user_name: string | null;
  model: string | null;
  model_id: number | null;
  action: string;
  changes: string | null;
  created_at: string | null;
}

export interface AuthLogRow {
  id: number;
  user_id: number | null;
  user_name: string | null;
  action: string;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string | null;
}

/**
 * One line of the audit log.
 *
 * Four things and nothing else: what was done, to what, by whom, when. The
 * three tables underneath it are the system's business, not the reader's.
 */
export interface AuditLogRow {
  /** `activity-457` / `auth-98` — the two tables number their rows separately. */
  id: string;
  /** The stored verb, for the filter. */
  action: string;
  /** "Added", "Approved", "Signed in". */
  action_label: string;
  /** "Student", "Incident", "Account". */
  module: string;
  record_id: number | null;
  /** A plain line on what exactly — "Progress report (PDF) · Aditi". */
  details: string | null;
  by: string;
  when: string | null;
}

/** One audit line opened: every field it changed, and the record either side. */
export interface AuditLogDetail extends AuditLogRow {
  fields: {
    field: string;
    label: string;
    from?: string | null;
    to?: string | null;
  }[];
  /** The whole record before and after, masked: `•••` where a value is not kept. */
  before: Record<string, string | null> | null;
  after: Record<string, string | null> | null;
  /** Anything else the line carried (what a report was, ids). */
  other: Record<string, unknown>;
  /** The line as stored, for the raw view — masked the same way. */
  raw: string | null;
}
