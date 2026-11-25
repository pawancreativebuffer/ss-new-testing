import "server-only";

/**
 * What an update changed, written so the audit log can say it — and no more.
 *
 * The office reading the log needs "what was it, what is it now". A child's
 * health details are a different matter: copying them into a log puts them in
 * one more place to protect and, one day, to erase (HIPAA's minimum-necessary
 * rule; COPPA's keep-as-little-as-you-can). So a field is one of three kinds:
 *
 * - **open** — ordinary details (a name, a status, a room, a time): the log
 *   keeps the old and the new value.
 * - **named** — everything else, and anything not listed: the log says only
 *   that it changed. This is the default, so a field added later is safe until
 *   somebody decides otherwise.
 * - **never** — secrets: not even their name is written.
 */

export interface FieldChange {
  /** The column as stored. */
  field: string;
  /** What the office calls it. */
  label: string;
  /** Present only for open fields. */
  from?: string | null;
  to?: string | null;
}

/** Not even named. */
const NEVER =
  /(password|remember_token|token|secret|ssn|social_security|otp|pin_code|api_key)/i;

/**
 * Fields whose values are plain, everyday details — shown old → new.
 *
 * Deliberately short. Health, identity (date of birth, address, photo) and
 * free text (notes, descriptions) are not here and are only ever named.
 */
const OPEN = new Set([
  "name",
  "first_name",
  "last_name",
  "title",
  "status",
  "role",
  "room",
  "room_id",
  "part_time_room_id",
  "phone",
  "email",
  "guardian_name",
  "type",
  "date",
  "start_time",
  "end_time",
  "intime",
  "outtime",
  "start_date",
  "end_date",
  "due_date",
  "capacity",
  "is_active",
  "is_default",
  "frequency",
  "target",
  "target_default",
  "unit",
  "mastery_threshold",
  "mastery_days",
  "quarter_id",
  "year_id",
  "shift_id",
  "label",
  "location",
  "approved",
  "published",
  "color",
  "session",
  "first_day_of_school",
  "salary",
  "amount",
  "goal_amount",
  "pay_rate",
  "hourly_rate",
  "question",
  "option",
  "description_title",
  "task_name",
  "skill_name",
  /* A role's screens and reach — the point of reading its log line. */
  "access",
  "scope",
]);

/** Bookkeeping columns that change on every save and say nothing. */
const IGNORE = new Set([
  "updated_at",
  "created_at",
  "deleted_at",
  "updated_by",
  "modified_by",
  "created_by",
  "added_by",
  "deleted_by",
  "id",
]);

function labelOf(field: string): string {
  const words = field.replace(/_id$/, "").replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function show(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date)
    return value.toISOString().slice(0, 16).replace("T", " ");
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function same(a: unknown, b: unknown): boolean {
  return show(a) === show(b);
}

/** Shown in a snapshot instead of a value the log does not keep. */
export const MASK = "•••";

/**
 * A whole record as the log keeps it: everyday fields as they are, every
 * other value replaced by `•••`, secrets and bookkeeping left out.
 *
 * `hideAll` masks even the everyday fields — for records that are health
 * information through and through (a seizure, a note).
 */
export function maskSnapshot(
  row: Record<string, unknown> | null | undefined,
  hideAll = false,
): Record<string, string | null> | null {
  if (!row) return null;
  const out: Record<string, string | null> = {};
  for (const [field, value] of Object.entries(row)) {
    if (IGNORE.has(field) || NEVER.test(field)) continue;
    const shown = show(value);
    out[field] =
      shown === null ? null : !hideAll && OPEN.has(field) ? shown : MASK;
  }
  return out;
}

/*
 * The two versions a change list was worked out from.
 *
 * `auditDiff` notes them here against the list it returns, and `logActivity`
 * looks them up when that list is logged — so every caller that already says
 * `fields: auditDiff(before, after)` also leaves the record as it was and as it
 * became, masked, without having to pass them again. A list rebuilt with
 * `.map()` is a new list and carries no snapshot.
 */
const snapshots = new WeakMap<
  FieldChange[],
  {
    before: Record<string, unknown>;
    after: Record<string, unknown>;
    hideAll: boolean;
  }
>();

/** The masked before/after for a change list, when it came from `auditDiff`. */
export function snapshotsFor(fields: unknown): {
  before: Record<string, string | null> | null;
  after: Record<string, string | null> | null;
} | null {
  if (!Array.isArray(fields)) return null;
  const found = snapshots.get(fields as FieldChange[]);
  if (!found) return null;
  return {
    before: maskSnapshot(found.before, found.hideAll),
    after: maskSnapshot({ ...found.before, ...found.after }, found.hideAll),
  };
}

/**
 * The fields that differ between two versions of a record.
 *
 * Only keys present in `after` are compared — an update that does not mention
 * a field did not change it. `before` is the row as it was read before saving.
 */
export function auditDiff(
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown> | null | undefined,
): FieldChange[] {
  if (!after) return [];
  const old = before ?? {};
  const changes: FieldChange[] = [];
  for (const [field, value] of Object.entries(after)) {
    if (value === undefined || IGNORE.has(field) || NEVER.test(field)) continue;
    if (same(old[field], value)) continue;
    const change: FieldChange = { field, label: labelOf(field) };
    if (OPEN.has(field)) {
      change.from = show(old[field]);
      change.to = show(value);
    }
    changes.push(change);
  }
  snapshots.set(changes, { before: old, after, hideAll: false });
  return changes;
}

/**
 * Everything a log line holds, read the same way whatever wrote it — for the
 * detail view. Snapshots from the old application were stored whole, so they
 * are masked here, on the way out, by the same rules.
 */
export function readChanges(raw: string | null): {
  fields: FieldChange[];
  before: Record<string, string | null> | null;
  after: Record<string, string | null> | null;
  /** Anything else the line carried — "what" a report was, ids. */
  other: Record<string, unknown>;
} {
  const empty = { fields: [], before: null, after: null, other: {} };
  if (!raw) return empty;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return empty;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    return empty;
  const data = parsed as Record<string, unknown>;
  const asRecord = (value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;

  if (Array.isArray(data.fields)) {
    const { fields, before, after, ...other } = data;
    return {
      fields: fields as FieldChange[],
      /* Written by this app: already masked. Run through again in case. */
      before: maskSnapshotKeepMask(asRecord(before)),
      after: maskSnapshotKeepMask(asRecord(after)),
      other,
    };
  }
  const after = asRecord(data.after);
  if (after) {
    const before = asRecord(data.before);
    return {
      fields: auditDiff(before, after),
      before: maskSnapshot(before),
      after: maskSnapshot({ ...(before ?? {}), ...after }),
      other: {},
    };
  }
  const fields: FieldChange[] = [];
  const other: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(data)) {
    if (IGNORE.has(field) || NEVER.test(field)) continue;
    if (value === true || !OPEN.has(field)) {
      if (
        typeof value === "boolean" ||
        OPEN.has(field) ||
        typeof value !== "object"
      )
        fields.push(namedChange(field));
      else other[field] = value;
    } else {
      fields.push({
        field,
        label: labelOf(field),
        from: null,
        to: show(value),
      });
    }
  }
  return { fields, before: null, after: null, other };
}

/** A snapshot this app already masked: secrets dropped again, values kept. */
function maskSnapshotKeepMask(
  row: Record<string, unknown> | null,
): Record<string, string | null> | null {
  if (!row) return null;
  const out: Record<string, string | null> = {};
  for (const [field, value] of Object.entries(row)) {
    if (NEVER.test(field)) continue;
    out[field] = show(value);
  }
  return out;
}

/**
 * A log line's details, as a sentence the office can read.
 *
 * Reads every shape the log holds: this app's `{ fields }`, the old
 * application's full `{ before, after }` (shown through the same rules, so a
 * health value stored there is still only named), and older one-word flags
 * such as `{ phone: true }`.
 */
export function describeChanges(
  action: string,
  raw: string | null,
): string | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    return null;
  const data = parsed as Record<string, unknown>;

  let changes: FieldChange[];
  if (Array.isArray(data.fields)) {
    changes = data.fields as FieldChange[];
  } else if (
    data.after &&
    typeof data.after === "object" &&
    !Array.isArray(data.after)
  ) {
    changes = auditDiff(
      (data.before as Record<string, unknown> | undefined) ?? null,
      data.after as Record<string, unknown>,
    );
  } else {
    /* Flags (`{ phone: true }`) and plain snapshots (`{ name: "…" }`). */
    changes = Object.entries(data)
      .filter(([field]) => !IGNORE.has(field) && !NEVER.test(field))
      .map(([field, value]) =>
        value === true || !OPEN.has(field)
          ? namedChange(field)
          : { field, label: labelOf(field), from: null, to: show(value) },
      );
  }
  if (changes.length === 0) return null;

  const MAX = 6;
  const parts = changes.slice(0, MAX).map((change) => {
    const hasValues = "from" in change || "to" in change;
    if (!hasValues) return `${change.label} changed`;
    if (action === "created" || change.from == null) {
      return `${change.label}: ${change.to ?? "—"}`;
    }
    return `${change.label}: ${change.from ?? "—"} → ${change.to ?? "—"}`;
  });
  if (changes.length > MAX) parts.push(`and ${changes.length - MAX} more`);
  return parts.join(" · ");
}

/**
 * A field that changed but whose values are not kept (free text, health
 * details) — for callers that only know *that* something changed.
 */
export function namedChange(field: string, label?: string): FieldChange {
  return { field, label: label ?? labelOf(field) };
}

/**
 * The same changes with every value dropped — for records that are health
 * information through and through (a seizure, an incident), where even the
 * time or the type says something about the child.
 */
export function namedOnly(changes: FieldChange[]): FieldChange[] {
  const named = changes.map(({ field, label }) => ({ field, label }));
  const found = snapshots.get(changes);
  if (found) snapshots.set(named, { ...found, hideAll: true });
  return named;
}
