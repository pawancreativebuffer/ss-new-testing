"use server";

/**
 * Server actions for the Daily Activity feature (web UI) — the unified per-student dashboard
 * over approved activity + the pending Media/Notes approval queues (CLAUDE.md §6, legacy
 * `DailyActivityController`). The three list actions back the three tabs; the count actions feed
 * the "Pending Media (N)" / "Pending Notes (N)" tab labels; the student-options action feeds the
 * shared "Search Student" filter. Per-item approve/reject and the bulk "approve all for a
 * student" reuse the Notes/Media actions/services.
 */
import { revalidatePath } from "next/cache";

import { ROUTES } from "@/config/routes";
import { canReadKid, canReadStudentUser } from "@/server/auth/kid-access";
import { officeUser, staffUser } from "@/server/rbac/guards";
import type { PageResult } from "@/server/repositories/_shared";
import { approveAllMediaForKid } from "@/features/media/services/media.service";
import { noteListQuerySchema } from "@/features/notes/schemas";
import {
  approveAllNotesForStudent,
  listPendingNotes as listPendingNotesPerNote,
  studentOptions,
} from "@/features/notes/services/notes.service";
import type { NoteListItem, StudentOption } from "@/features/notes/types";
import type { AuthUser } from "@/types";

import { dailyActivityQuerySchema } from "./schemas";
import {
  approvedMediaCount,
  approvedNotesCount,
  listApprovedMedia,
  listApprovedNotes,
  listPendingMedia,
  listPendingNotes,
  pendingMediaCount,
  pendingNotesCount,
} from "./services/daily-activity.service";
import type { DailyActivityRow } from "./types";

type ActionResult = { ok: true } | { ok: false; error: string };

const emptyPage: PageResult<DailyActivityRow> = {
  items: [],
  page: 1,
  pageSize: 10,
  total: 0,
  totalPages: 1,
};

/** Staff — or a written role with Read on Daily activity. */
async function requireSchoolUser(): Promise<AuthUser | null> {
  return staffUser("daily_activity", "read");
}

/**
 * Reading the queue is everybody's; clearing it is the office's.
 *
 * A teacher keeps this screen — their own uploads and notes wait on it, and
 * they need to see what is still outstanding on their room. The decision at the
 * end of the queue is not theirs, and "approve all for this child" is that
 * decision taken in one press.
 */
/** The office — or a written role with Admin on Daily activity, which approves. */
async function requireOfficeUser(): Promise<AuthUser | null> {
  return officeUser("daily_activity", "admin");
}

/** What a teacher is told when they reach for the decision. */
const OFFICE_ONLY = "Only the office can approve or reject.";

/* ------------------------------- list tables ------------------------------- */

export async function listApprovedMediaStudentsAction(
  input: unknown,
): Promise<PageResult<DailyActivityRow>> {
  const user = await requireSchoolUser();
  if (!user) return emptyPage;
  return listApprovedMedia(dailyActivityQuerySchema.parse(input ?? {}), user);
}

export async function listApprovedNotesStudentsAction(
  input: unknown,
): Promise<PageResult<DailyActivityRow>> {
  const user = await requireSchoolUser();
  if (!user) return emptyPage;
  return listApprovedNotes(dailyActivityQuerySchema.parse(input ?? {}), user);
}

export async function listPendingMediaStudentsAction(
  input: unknown,
): Promise<PageResult<DailyActivityRow>> {
  const user = await requireSchoolUser();
  if (!user) return emptyPage;
  return listPendingMedia(dailyActivityQuerySchema.parse(input ?? {}), user);
}

export async function listPendingNotesStudentsAction(
  input: unknown,
): Promise<PageResult<DailyActivityRow>> {
  const user = await requireSchoolUser();
  if (!user) return emptyPage;
  return listPendingNotes(dailyActivityQuerySchema.parse(input ?? {}), user);
}

/* ------------------------------- tab counts -------------------------------- */

export async function pendingMediaCountAction(input: unknown): Promise<number> {
  const user = await requireSchoolUser();
  if (!user) return 0;
  return pendingMediaCount(dailyActivityQuerySchema.parse(input ?? {}), user);
}

export async function pendingNotesCountAction(input: unknown): Promise<number> {
  const user = await requireSchoolUser();
  if (!user) return 0;
  return pendingNotesCount(dailyActivityQuerySchema.parse(input ?? {}), user);
}

export async function approvedMediaCountAction(
  input: unknown,
): Promise<number> {
  const user = await requireSchoolUser();
  if (!user) return 0;
  return approvedMediaCount(dailyActivityQuerySchema.parse(input ?? {}), user);
}

export async function approvedNotesCountAction(
  input: unknown,
): Promise<number> {
  const user = await requireSchoolUser();
  if (!user) return 0;
  return approvedNotesCount(dailyActivityQuerySchema.parse(input ?? {}), user);
}

/* ------------------------------ filter options ----------------------------- */

/** Student "Search Student" filter options (kids.user_id + name), role-scoped. */
export async function dailyActivityStudentOptionsAction(): Promise<
  StudentOption[]
> {
  const user = await requireSchoolUser();
  if (!user) return [];
  return studentOptions(user);
}

/* ------------------------- per-student pending notes ----------------------- */

/** Pending notes for one student — feeds the Pending-Notes approval dialog. */
export async function listStudentPendingNotesAction(
  input: unknown,
): Promise<PageResult<NoteListItem>> {
  const user = await requireSchoolUser();
  if (!user)
    return { items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 };
  const query = noteListQuerySchema.parse(input ?? {});
  return listPendingNotesPerNote(query, user);
}

/* -------------------------------- approve all ------------------------------ */

export async function approveAllNotesAction(
  studentUserId: number,
): Promise<ActionResult> {
  const user = await requireOfficeUser();
  if (!user) return { ok: false, error: OFFICE_ONLY };
  /* The office reaches every child, so this is what refuses an id that stands
     for no child at all. */
  if (!(await canReadStudentUser(user, studentUserId, "daily_activity"))) {
    return { ok: false, error: "This student isn't in your rooms." };
  }
  await approveAllNotesForStudent(studentUserId, user);
  revalidatePath(ROUTES.schoolAdmin.dailyActivity);
  return { ok: true };
}

export async function approveAllMediaAction(
  kidId: number,
): Promise<ActionResult> {
  const user = await requireOfficeUser();
  if (!user) return { ok: false, error: OFFICE_ONLY };
  if (!(await canReadKid(user, kidId, "daily_activity"))) {
    return { ok: false, error: "This student isn't in your rooms." };
  }
  await approveAllMediaForKid(kidId, user);
  revalidatePath(ROUTES.schoolAdmin.dailyActivity);
  return { ok: true };
}
