"use server";

/**
 * Server actions for the Notes feature (web UI). Authenticates via the session cookie and
 * enforces the school-portal roles, then delegates to the notes service. Mirrors the legacy
 * `schoolManagement\NoteController` (CLAUDE.md §6). Create/update receive `FormData` so the
 * optional attachment uploads.
 */
import { revalidatePath } from "next/cache";

import { ROUTES } from "@/config/routes";
import { fileOrKey } from "@/server/http";
import { officeUser, staffUser } from "@/server/rbac/guards";
import type { PageResult } from "@/server/repositories/_shared";
import type { Uploadable } from "@/server/storage";
import type { AccessLevel } from "@/features/roles/modules";
import type { AuthUser } from "@/types";

import {
  noteChangeStatusSchema,
  noteCreateSchema,
  noteListQuerySchema,
  noteUpdateSchema,
} from "./schemas";
import {
  changeStatus,
  createNote,
  deleteNote,
  getNote,
  listNotes,
  studentOptions,
  toggleLike,
  updateNote,
} from "./services/notes.service";
import type { NoteDetail, NoteListItem, StudentOption } from "./types";

type ActionResult =
  | { ok: true; id?: number }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

/** The heart's answer: what it is now, and how many people have tapped it. */
type LikeResult =
  | { ok: true; liked: boolean; like_count: number }
  | { ok: false; error: string };

const emptyPage = { items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 };

/** Staff — or a written role with `needed` on Notes (Read to look). */
async function requireSchoolUser(
  needed: AccessLevel = "read",
): Promise<AuthUser | null> {
  return staffUser("notes", needed);
}

/**
 * Deciding a note is the office's, and only the office's.
 *
 * A teacher writes the notes and watches the queue they are waiting in — that
 * much they need. Approving one, or sending it back, is somebody else's answer
 * about their work: the school-portal role alone let any teacher clear the
 * queue, their own notes included, which makes the queue decorative.
 */
/** The office — or a written role with Admin on Notes, which approves. */
async function requireOfficeUser(): Promise<AuthUser | null> {
  return officeUser("notes", "admin");
}

/** What a teacher is told when they reach for the decision. */
const OFFICE_ONLY = "Only the office can approve or reject a note.";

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

function parsePayload(formData: FormData): unknown {
  try {
    return JSON.parse(String(formData.get("payload") ?? "{}"));
  } catch {
    return null;
  }
}

export async function listNotesAction(
  input: unknown,
): Promise<PageResult<NoteListItem>> {
  const user = await requireSchoolUser();
  if (!user) return emptyPage;
  const query = noteListQuerySchema.parse(input ?? {});
  return listNotes(query, user);
}

export async function exportNotesAction(
  input: unknown,
): Promise<NoteListItem[]> {
  const user = await requireSchoolUser();
  if (!user) return [];
  const base = noteListQuerySchema.parse(input ?? {});
  const result = await listNotes({ ...base, page: 1, pageSize: 5000 }, user);
  return result.items;
}

export async function getNoteAction(id: number): Promise<NoteDetail | null> {
  const user = await requireSchoolUser();
  if (!user) return null;
  return getNote(id, user);
}

export async function studentOptionsAction(): Promise<StudentOption[]> {
  const user = await requireSchoolUser();
  if (!user) return [];
  return studentOptions(user);
}

export async function createNoteAction(
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireSchoolUser("write");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  const parsed = noteCreateSchema.safeParse(parsePayload(formData));
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(
        parsed.error.flatten().fieldErrors as Record<string, string[]>,
      ),
    };
  }
  const id = await createNote(
    parsed.data,
    user,
    await fileFrom(formData, "file"),
  );
  revalidatePath(ROUTES.schoolAdmin.notes);
  return { ok: true, id };
}

export async function updateNoteAction(
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireSchoolUser("write");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  const parsed = noteUpdateSchema.safeParse(parsePayload(formData));
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(
        parsed.error.flatten().fieldErrors as Record<string, string[]>,
      ),
    };
  }
  const ok = await updateNote(
    parsed.data,
    user,
    await fileFrom(formData, "file"),
  );
  if (!ok)
    return {
      ok: false,
      error: "We could not find that note. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.notes);
  return { ok: true, id: parsed.data.id };
}

export async function changeNoteStatusAction(
  input: unknown,
): Promise<ActionResult> {
  const user = await requireOfficeUser();
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const parsed = noteChangeStatusSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(
        parsed.error.flatten().fieldErrors as Record<string, string[]>,
      ),
    };
  }
  const ok = await changeStatus(parsed.data, user);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that note. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.notes);
  revalidatePath(ROUTES.schoolAdmin.noteDetail(parsed.data.id));
  return { ok: true, id: parsed.data.id };
}

export async function deleteNoteAction(id: number): Promise<ActionResult> {
  const user = await requireSchoolUser("write");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  const ok = await deleteNote(id, user);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that note. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.notes);
  return { ok: true };
}

export async function toggleNoteLikeAction(
  id: number,
  like?: boolean,
): Promise<LikeResult> {
  const user = await requireSchoolUser("write");
  if (!user)
    return {
      ok: false,
      error: "Your role does not allow this. Ask the office if you need it.",
    };
  const result = await toggleLike(id, like, user);
  if (!result)
    return {
      ok: false,
      error: "We could not find that note. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.notes);
  /* The note's own page too — it is where the heart actually is, and without
     this a refresh handed back the cached copy with the old count. */
  revalidatePath(ROUTES.schoolAdmin.noteDetail(id));
  return { ok: true, ...result };
}
