"use server";

/**
 * Server actions for the Logs viewers (web UI). Read-only; restricted to admins and
 * school-admins (error logs carry stack traces / payloads — not for teachers).
 */
import { officeUser } from "@/server/rbac/guards";
import type { PageResult } from "@/server/repositories/_shared";
import type { AuthUser } from "@/types";

import { auditQuerySchema, logQuerySchema } from "./schemas";
import {
  auditFilterOptions,
  getAuditDetail,
  getErrorLog,
  listActivityLogs,
  listAuditLog,
  listAuthLogs,
  listErrorLogs,
} from "./services/logs.service";
import type {
  ActivityLogRow,
  AuditLogDetail,
  AuditLogRow,
  AuthLogRow,
  ErrorLogDetail,
  ErrorLogRow,
} from "./types";

/** The office — or a written role with Read on Logs. */
async function requireAdminUser(): Promise<AuthUser | null> {
  return officeUser("logs", "read");
}

const EMPTY = { items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 };

export async function listErrorLogsAction(
  input: unknown,
): Promise<PageResult<ErrorLogRow>> {
  const user = await requireAdminUser();
  if (!user) return EMPTY;
  return listErrorLogs(logQuerySchema.parse(input ?? {}));
}

export async function showErrorLogAction(
  id: number,
): Promise<ErrorLogDetail | null> {
  const user = await requireAdminUser();
  if (!user) return null;
  return getErrorLog(id);
}

export async function listActivityLogsAction(
  input: unknown,
): Promise<PageResult<ActivityLogRow>> {
  const user = await requireAdminUser();
  if (!user) return EMPTY;
  return listActivityLogs(logQuerySchema.parse(input ?? {}));
}

export async function listAuthLogsAction(
  input: unknown,
): Promise<PageResult<AuthLogRow>> {
  const user = await requireAdminUser();
  if (!user) return EMPTY;
  return listAuthLogs(logQuerySchema.parse(input ?? {}));
}

/* --------------------------------- audit log -------------------------------- */

/** Everything that happened — the one list the Logs page shows. */
export async function listAuditLogAction(
  input: unknown,
): Promise<PageResult<AuditLogRow>> {
  const user = await requireAdminUser();
  if (!user) return EMPTY;
  const query = auditQuerySchema.parse(input ?? {});
  return listAuditLog(query);
}

/** What the filter can offer — only what the log actually holds. */
export async function auditFilterOptionsAction(): Promise<{
  modules: { value: string; label: string }[];
  actions: { value: string; label: string }[];
}> {
  const user = await requireAdminUser();
  if (!user) return { modules: [], actions: [] };
  return auditFilterOptions();
}

/** One audit line opened — admins and school admins only, like the list. */
export async function auditLogDetailAction(
  id: string,
): Promise<AuditLogDetail | null> {
  const user = await requireAdminUser();
  if (!user) return null;
  return getAuditDetail(id);
}
