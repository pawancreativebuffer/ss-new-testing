import "server-only";

/**
 * Activity logging — the Next.js equivalent of the legacy `LogsActivity` trait
 * (CLAUDE.md §8). Writes a row to `activity_logs` for create/update/delete/restore
 * mutations so the audit trail is preserved during migration.
 *
 * Best-effort: a failed audit write must never break the primary operation, so the
 * write is wrapped in a try/catch.
 */
import { bigintReplacer } from "@/lib/serialize";
import { db } from "@/server/db";

import { snapshotsFor } from "./diff";

/**
 * What a line of the log says was done.
 *
 * Approving and sending back are their own verbs rather than "updated": the
 * office reads this page to see who let a thing through, and a decision that
 * reads as an edit answers nothing.
 */
export type AuditAction =
  | "created"
  | "updated"
  | "deleted"
  | "restored"
  | "approved"
  | "rejected"
  /* Reading a child's records, not changing them — who opened a report and
     who took a copy away. */
  | "viewed"
  | "downloaded";

interface LogActivityInput {
  /** The acting user's id (added_by/updated_by/deleted_by), or null for system actions. */
  actorId: number | null;
  /** Logical model name, e.g. "Kid", "Teacher", "Room". */
  model: string;
  /** Primary key of the affected row. */
  modelId: number | bigint;
  action: AuditAction;
  /** Optional diff/snapshot; sensitive keys should be stripped by the caller. */
  changes?: unknown;
}

const SENSITIVE_KEYS = new Set(["password", "remember_token"]);

export async function logActivity({
  actorId,
  model,
  modelId,
  action,
  changes,
}: LogActivityInput): Promise<void> {
  try {
    await db.activity_logs.create({
      data: {
        user_id: actorId === null ? null : BigInt(actorId),
        model,
        model_id: BigInt(modelId),
        action,
        changes:
          changes === undefined
            ? null
            : JSON.stringify(
                stripSensitive(withSnapshots(changes)),
                bigintReplacer,
              ),
      },
    });
  } catch {
    // Swallow — audit logging is non-critical and must not fail the request.
  }
}

function stripSensitive(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(stripSensitive);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = SENSITIVE_KEYS.has(k) ? "[redacted]" : v;
  }
  return out;
}

/**
 * Adds the record as it was and as it became (masked) to a change list that
 * was worked out by `auditDiff`, so the log's detail view can show the whole
 * record — not only the fields that moved.
 */
function withSnapshots(changes: unknown): unknown {
  if (!changes || typeof changes !== "object" || Array.isArray(changes))
    return changes;
  const record = changes as Record<string, unknown>;
  if ("before" in record || "after" in record) return changes;
  const found = snapshotsFor(record.fields);
  return found ? { ...record, ...found } : changes;
}
