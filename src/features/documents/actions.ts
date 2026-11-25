"use server";

/**
 * Server actions for the Documents feature (web UI). Authenticates via the session cookie and
 * enforces the school-portal roles, then delegates to the documents service. Mirrors the legacy
 * `schoolManagement\DocumentsController` (CLAUDE.md §6). Create/sign receive `FormData` so the
 * attachment / signed file uploads.
 */
import { revalidatePath } from "next/cache";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { fileOrKey } from "@/server/http";
import { can, kidScopeFor } from "@/server/rbac/access";
import { officeUser, staffUser } from "@/server/rbac/guards";
import type { PageResult } from "@/server/repositories/_shared";
import type { Uploadable } from "@/server/storage";
import type { AccessLevel } from "@/features/roles/modules";
import type { AuthUser } from "@/types";

import { documentCreateSchema, documentListQuerySchema } from "./schemas";
import {
  createDocument,
  deleteDocument,
  getDocumentDetail,
  kidOptionsFor,
  listDocuments,
  teacherOptions,
} from "./services/documents.service";
import type { DocumentDetail, DocumentListItem } from "./types";

type ActionResult =
  | { ok: true; id?: number }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

const emptyPage = { items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 };

/** Staff — or a written role with `needed` on Documents (Read to look). */
async function requireSchoolUser(
  needed: AccessLevel = "read",
): Promise<AuthUser | null> {
  return staffUser("documents", needed);
}

/**
 * Removing a document is the office's.
 *
 * Reading one is already decided by who it was sent to (`mayOpen`), and a
 * teacher sends documents to their own rooms — none of that changes. The
 * delete was behind the portal role and `deleteDocument` uses its `user` only
 * to stamp the audit row, so any teacher could mark any of the school's
 * documents gone, and with it every signature already collected on it.
 */
/** The office — or a written role with Admin on Documents, which removes them. */
async function requireOfficeUser(): Promise<AuthUser | null> {
  return officeUser("documents", "admin");
}

function fieldErrorsFrom(
  fieldErrors: Record<string, string[]>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(fieldErrors)) if (v[0]) out[k] = v[0];
  return out;
}

/**
 * A file from the form — the bytes, or a key for one already uploaded to S3.
 *
 * The browser uploads straight to the bucket now and sends `<field>_key`; a
 * form that still posts the bytes keeps working unchanged.
 */
async function fileFrom(
  formData: FormData,
  key: string,
): Promise<Uploadable | null> {
  return fileOrKey(formData, key);
}

export async function listDocumentsAction(
  input: unknown,
): Promise<PageResult<DocumentListItem>> {
  const user = await requireSchoolUser();
  if (!user) return emptyPage;
  const query = documentListQuerySchema.parse(input ?? {});
  return listDocuments(query, user);
}

export async function getDocumentDetailAction(
  id: number,
): Promise<DocumentDetail | null> {
  const user = await requireSchoolUser();
  if (!user) return null;
  return getDocumentDetail(id, user);
}

export async function documentRecipientOptionsAction(): Promise<{
  teachers: { value: string; label: string }[];
  kids: { value: string; label: string }[];
}> {
  const user = await requireSchoolUser("write");
  if (!user) return { teachers: [], kids: [] };
  /* A teacher is offered their own students and no staff list at all — they
     may send to children in their rooms and nowhere else. A written role is
     offered the staff list when it sends as the office does. */
  const isOffice =
    user.role === ROLE.SCHOOL_ADMIN ||
    (user.role === ROLE.CUSTOM &&
      (await can(user, "documents", "admin")) &&
      (await kidScopeFor(user, "documents")) === undefined);
  const [teachers, kids] = await Promise.all([
    isOffice ? teacherOptions() : Promise.resolve([]),
    kidOptionsFor(user),
  ]);
  return { teachers, kids };
}

export async function createDocumentAction(
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireSchoolUser("write");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };

  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("payload") ?? "{}"));
  } catch {
    return {
      ok: false,
      error: "We could not read what was sent. Please try again.",
    };
  }
  const parsed = documentCreateSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(
        parsed.error.flatten().fieldErrors as Record<string, string[]>,
      ),
    };
  }
  const attachment = await fileFrom(formData, "attachment");
  if (!attachment) {
    return {
      ok: false,
      error: "An attachment is required.",
      fieldErrors: { attachment: "Choose a file to upload" },
    };
  }

  const id = await createDocument(parsed.data, user, attachment);
  revalidatePath(ROUTES.schoolAdmin.documents);
  return { ok: true, id };
}

export async function deleteDocumentAction(id: number): Promise<ActionResult> {
  const user = await requireOfficeUser();
  if (!user)
    return { ok: false, error: "Only the office can delete a document." };
  const ok = await deleteDocument(id, user);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that document. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.documents);
  return { ok: true };
}
