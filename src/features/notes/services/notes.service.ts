import "server-only";

/**
 * Notes business logic — teacher↔parent notes about a student with a school-admin
 * approve/reject workflow and likes. Reproduces the legacy `NoteController` (web + API,
 * CLAUDE.md §6):
 *  - create derives `title` from the first sentence of the description; school-admin notes are
 *    auto-approved (status 1), everyone else's start Pending (null);
 *  - list is role-scoped — teachers see notes for kids in their rooms, parents/kids see only
 *    approved notes for their own children;
 *  - change-status approves (1) or rejects (2 + reason); likes toggle `note_likes` + `like_count`.
 *
 * Parent FCM on create + creator FCM on approve/reject deliver via the shared `notify()`
 * (in-app row + device push) — Phase 9.
 */
import { OFFICE_ROLES, ROLE, type Role } from "@/config/constants";
import { uploadUrl } from "@/lib/format";
import { dateOnly, iso } from "@/lib/serialize";
import { formatTimeOfDay, parseTimeOfDay } from "@/lib/time";
import { logActivity } from "@/server/audit";
import { auditDiff, namedOnly } from "@/server/audit/diff";
import { canReadStudentUser } from "@/server/auth/kid-access";
import { ApiError } from "@/server/http";
import { kidScopeFor, officeCan } from "@/server/rbac/access";
import { pageResult, type PageResult } from "@/server/repositories/_shared";
import * as repo from "@/server/repositories/notes.repository";
import * as recipients from "@/server/repositories/recipients.repository";
import * as teachersRepo from "@/server/repositories/teachers.repository";
import {
  deleteUpload,
  resolveMediaUrl,
  saveUpload,
  type Uploadable,
} from "@/server/storage";
import {
  SCREEN,
  screenData,
} from "@/features/notifications/lib/notification-screens";
import { notify } from "@/features/notifications/services/notifications.service";
import type { AuthUser } from "@/types";

import {
  mayEditNote,
  mayFileNote,
  mayReadNote,
  type NoteFacts,
} from "../lib/note-audience";
import type {
  NoteChangeStatusInput,
  NoteCreateInput,
  NoteListQuery,
  NoteUpdateInput,
} from "../schemas";
import {
  noteStatusLabel,
  type NoteDetail,
  type NoteListItem,
  type StudentOption,
} from "../types";

type NoteRow = repo.NoteRow;

/** First sentence of a description → note title (legacy `strtok($description, '.')`). */
function deriveTitle(description: string | null | undefined): string | null {
  if (!description) return null;
  const first = description.split(".")[0]?.trim();
  return first ? first : null;
}

/** A `yyyy-MM-dd` string → UTC-midnight Date for the `@db.Date` column. */
function dateAt(d: string | null | undefined): Date | null {
  if (!d) return null;
  return new Date(`${d}T00:00:00.000Z`);
}

/* --------------------------------- scoping --------------------------------- */

/** The office — whoever keeps the school's records, and reads all of them. */
function isOffice(user: AuthUser): boolean {
  return user.role === ROLE.SCHOOL_ADMIN;
}

/** The screen this service answers for, as the Roles page names it. */
const NOTES = "notes";

/**
 * Whether this person decides as the office does — approving, and touching a
 * note about nobody: School Admin, or a written role with Admin on Notes.
 */
async function decidesAsOffice(user: AuthUser): Promise<boolean> {
  return officeCan(user, NOTES, "admin");
}

/**
 * Resolve the attendee-user-id scope for a viewer, or `undefined` for the office.
 *
 * The office was the fallthrough here, so any role this app does not use for
 * notes — a frontend account, a fundraising login — fell into "no restriction"
 * and read the whole school's notes. The office is named now and everybody
 * else is answered with nobody: that is the way round that fails safely.
 */
async function listScope(
  user: AuthUser,
): Promise<{ attendeeUserIds?: number[]; approvedOnly?: boolean }> {
  if (isOffice(user)) return {};
  /* Staff under a written role read the notes of the children their role
     reaches on Notes, at every stage, as a teacher reads their rooms'. */
  if (user.role === ROLE.CUSTOM) {
    const kidIds = await kidScopeFor(user, NOTES);
    return kidIds === undefined
      ? {}
      : { attendeeUserIds: await repo.attendeeUserIdsForKids(kidIds) };
  }
  if (user.role === ROLE.TEACHER) {
    const teacher = await repo.teacherByUserId(user.id);
    if (!teacher) return { attendeeUserIds: [] };
    const kidIds = await repo.kidIdsInTeacherRooms(Number(teacher.id));
    return { attendeeUserIds: await repo.attendeeUserIdsForKids(kidIds) };
  }
  if (user.role === ROLE.PARENT) {
    const kidIds = await repo.kidIdsForParent(user.id);
    return {
      attendeeUserIds: await repo.attendeeUserIdsForKids(kidIds),
      approvedOnly: true,
    };
  }
  if (user.role === ROLE.KID) {
    // A kid's own linked user id is the attendee id (kids.user_id = their user id).
    return { attendeeUserIds: [user.id], approvedOnly: true };
  }
  /* Nobody's notes, approved or not — a role with no place in this queue. */
  return { attendeeUserIds: [], approvedOnly: true };
}

/** A note as the audience rule needs to see it. */
function noteFacts(row: NoteRow): NoteFacts {
  return {
    attendeeUserId:
      row.note_attendee_user_id != null
        ? Number(row.note_attendee_user_id)
        : null,
    status: row.status,
    createdByUserId:
      row.note_created_user_id != null
        ? Number(row.note_created_user_id)
        : null,
  };
}

/** What a refusal says when a note is about a child this person cannot see. */
const NOT_THEIR_STUDENT =
  "This student's records are open to their family and their own teachers only.";

/**
 * The child a note is about has to be a child this person may go near.
 *
 * A teacher writes about the children on their own roster; the office about
 * anybody. Filing a note against a child notifies that child's parents, so an
 * unchecked `note_attendee_user_id` was both a way into another family's
 * records and a way to put words in front of them.
 *
 * A note about nobody — no attendee on the row at all — is the office's to
 * touch and no one else's.
 */
async function requireStudentInReach(
  user: AuthUser,
  attendeeUserId: number | null,
): Promise<void> {
  const allowed =
    attendeeUserId != null
      ? await canReadStudentUser(user, attendeeUserId, NOTES)
      : await decidesAsOffice(user);
  if (!allowed) throw new ApiError(NOT_THEIR_STUDENT, 403);
}

/* ----------------------------------- reads ---------------------------------- */

export async function listNotes(
  query: NoteListQuery,
  user: AuthUser,
): Promise<PageResult<NoteListItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const scope = await listScope(user);

  /*
   * "Written by" is asked with a `teachers.id`, because that is what every
   * staff picker in the app carries; the note itself remembers the account that
   * wrote it. A staff member with no login can be picked but has written
   * nothing, so an id that resolves to nobody narrows the list to nothing
   * rather than being quietly ignored.
   */
  const createdByUserId = query.teacher_id
    ? ((await teachersRepo.findTeacher(query.teacher_id))?.user_id ?? -1)
    : undefined;

  const { rows, total } = await repo.listNotes(
    {
      ...scope,
      attendeeUserId: query.student_id,
      startDate: query.start_date?.trim() || undefined,
      endDate: query.end_date?.trim() || undefined,
      createdByUserId:
        query.written_by === "me"
          ? user.id
          : createdByUserId == null
            ? undefined
            : Number(createdByUserId),
      /* "The office" is several people, so it is a set rather than an id. */
      createdByUserIds:
        query.written_by === "office" ? await repo.officeUserIds() : undefined,
      /* A family is only ever shown approved notes, whatever they ask for. */
      status: scope.approvedOnly ? undefined : query.status,
      search: query.search,
    },
    page,
    { sortBy: query.sortBy, sortDir: query.sortDir },
  );

  const items = await mapNotes(rows, user.id);
  return pageResult(items, total, page);
}

/**
 * One note, if it is this person's to read.
 *
 * `user` was only ever used for the like flag, so this answered with any note
 * in the school to anybody holding a token — a waiting note among them, which
 * the list keeps from a family until the office has read it. The scope the list
 * resolves decides it here too, and the answer is the same "we could not find
 * that note" whether the row is missing or simply not theirs.
 */
export async function getNote(
  id: number,
  user: AuthUser,
): Promise<NoteDetail | null> {
  const row = await repo.findNote(id);
  if (!row) return null;
  const scope = await listScope(user);
  const reader = {
    id: user.id,
    attendeeUserIds: scope.attendeeUserIds,
    approvedOnly: scope.approvedOnly ?? false,
  };
  if (!mayReadNote(reader, noteFacts(row))) return null;
  const [item] = await mapNotes([row], user.id);
  if (!item) return null;
  return {
    ...item,
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
  };
}

/** Resolve sender/receiver/like data and shape DTOs for a batch of note rows. */
async function mapNotes(
  rows: NoteRow[],
  currentUserId: number,
): Promise<NoteListItem[]> {
  const senderIds = rows
    .map((r) =>
      r.note_created_user_id != null ? Number(r.note_created_user_id) : null,
    )
    .filter((n): n is number => n != null);
  const attendeeIds = rows
    .map((r) =>
      r.note_attendee_user_id != null ? Number(r.note_attendee_user_id) : null,
    )
    .filter((n): n is number => n != null);

  const [senders, kids, liked, likeCounts] = await Promise.all([
    repo.usersByIds(senderIds),
    repo.kidsByUserIds(attendeeIds),
    repo.likedNoteIds(
      rows.map((r) => Number(r.id)),
      currentUserId,
    ),
    // Counted from the likes, not from the column somebody has to remember to
    // keep in step — the app and the web then read the same number.
    repo.likeCountMap(rows.map((r) => Number(r.id))),
  ]);

  return Promise.all(
    rows.map(async (r) => {
      const sender =
        r.note_created_user_id != null
          ? senders.get(Number(r.note_created_user_id))
          : undefined;
      const kid =
        r.note_attendee_user_id != null
          ? kids.get(Number(r.note_attendee_user_id))
          : undefined;

      const [fileUrl, studentImgUrl, senderImgUrl] = await Promise.all([
        resolveMediaUrl(r.file_name, { category: "notes", expiresIn: 3600 }),
        resolveMediaUrl(kid?.image, { category: "images", expiresIn: 3600 }),
        resolveMediaUrl(sender?.image, { category: "images", expiresIn: 3600 }),
      ]);

      return {
        id: Number(r.id),
        title: r.title,
        description: r.description,
        /*
         * The child the note is about — not the parent it will reach.
         *
         * The legacy query read `receiver.guardian_name`, so a note about
         * Bhawyanoor was listed under "Aditi", her mother. Everything else in
         * this app — the roster, attendance, media, goals, and the very picker
         * the note form uses — names the child, so a note opened for editing
         * showed a different name than the row it was opened from. The guardian
         * is still the account the note is sent to; it is simply not what the
         * row is called.
         */
        student_name: kid?.name ?? kid?.guardian_name ?? null,
        student_user_id:
          r.note_attendee_user_id != null
            ? Number(r.note_attendee_user_id)
            : null,
        student_image_url: studentImgUrl ?? uploadUrl(kid?.image),
        created_by_name: sender?.name ?? null,
        created_by_image_url: senderImgUrl ?? uploadUrl(sender?.image),
        file_url: fileUrl ?? uploadUrl(r.file_name),
        note_date: dateOnly(r.note_date),
        note_time: formatTimeOfDay(r.note_time),
        status: r.status,
        status_label: noteStatusLabel(r.status),
        reject_reason: r.reject_reason,
        like_count: likeCounts.get(Number(r.id)) ?? 0,
        is_liked: liked.has(Number(r.id)),
      };
    }),
  );
}

/* ----------------------------------- writes --------------------------------- */

export async function createNote(
  input: NoteCreateInput,
  user: AuthUser,
  file?: Uploadable | null,
): Promise<number> {
  /* A note is written by the school about a child in its care. The API asked
     only for a token, so any account could file one against any child. */
  if (!mayFileNote(user.role) && user.role !== ROLE.CUSTOM) {
    throw new ApiError("Only school staff can write a note.", 403);
  }
  await requireStudentInReach(user, input.note_attendee_user_id);
  const now = new Date();
  const fileName = file ? (await saveUpload(file, "notes")).path : null;
  const id = await repo.createNote({
    note_created_user_id: BigInt(user.id),
    note_attendee_user_id: BigInt(input.note_attendee_user_id),
    title: deriveTitle(input.description),
    description: input.description ?? null,
    file_name: fileName,
    note_date: dateAt(input.note_date),
    note_time: parseTimeOfDay(input.note_time),
    // School-admin notes are auto-approved; everyone else's await approval.
    status: OFFICE_ROLES.includes(user.role as Role) ? 1 : null,
    created_by: BigInt(user.id),
    created_at: now,
    updated_at: now,
  });
  await logActivity({
    actorId: user.id,
    model: "Note",
    modelId: id,
    action: "created",
  });
  // FCM (legacy NoteController@store): teacher create ⇒ school-admins get "New Note Request.";
  // school-admin create ⇒ the student's parents get "New Note".
  const kidId = await recipients.kidIdByAttendeeUserId(
    input.note_attendee_user_id,
  );
  try {
    if (!OFFICE_ROLES.includes(user.role as Role)) {
      await notify({
        receiverUserIds: await recipients.schoolAdminUserIds(),
        title: "New Note Request",
        /* Who it is from, so the office knows without opening it; nothing
           about the child, which is for the screen to show. */
        body: `${user.name ?? "A teacher"} sent a note for approval.`,
        studentId: kidId,
        data: screenData(SCREEN.notes(id, kidId)),
        senderUserId: user.id,
      });
    } else if (kidId != null) {
      const studentName =
        (
          await recipients.userNamesByIds([Number(input.note_attendee_user_id)])
        ).get(Number(input.note_attendee_user_id)) ?? "Childs.";
      await notify({
        /* The whole family. This asked for second parents only, so a note the
           office wrote never reached the parent who enrolled the child. */
        receiverUserIds: await recipients.allParentUserIdsForKid(kidId),
        title: "New Note",
        body: `You have received a new note from ${user.name} regarding ${studentName}`,
        studentId: kidId,
        data: screenData(SCREEN.notes(id, kidId)),
        senderUserId: user.id,
      });
    }
  } catch (err) {
    console.error("[notes] notify failed", err);
  }
  return id;
}

/**
 * Editing a note — the office's, or the writer's own.
 *
 * This checked that the note existed and nothing else, and `description` is
 * optional, so `{ id, note_attendee_user_id }` alone kept a teacher's words and
 * their attachment, moved the note onto a child of the caller's choosing and
 * put the caller's name on it as the author — with the office's approval still
 * on the row. Three doors are shut here: who may edit at all, which child a
 * note may be moved between, and whose name stays on it as the writer.
 */
export async function updateNote(
  input: NoteUpdateInput,
  user: AuthUser,
  file?: Uploadable | null,
): Promise<boolean> {
  const existing = await repo.findNote(input.id);
  if (!existing) return false;

  if (!mayFileNote(user.role) && user.role !== ROLE.CUSTOM) {
    throw new ApiError("Only school staff can edit a note.", 403);
  }
  const facts = noteFacts(existing);
  if (
    !mayEditNote({ id: user.id, role: user.role }, facts) &&
    !(await decidesAsOffice(user))
  ) {
    throw new ApiError(
      "A note can only be edited by the person who wrote it.",
      403,
    );
  }
  /* The child it is about now, and the child it would be about after. Both,
     or an edit becomes a way to reach into another family's record. */
  await requireStudentInReach(user, facts.attendeeUserId);
  if (input.note_attendee_user_id !== facts.attendeeUserId) {
    await requireStudentInReach(user, input.note_attendee_user_id);
  }

  let fileName = existing.file_name;
  if (file) {
    fileName = (await saveUpload(file, "notes")).path;
    if (existing.file_name) await deleteUpload(existing.file_name);
  }
  const update = {
    /* Whoever wrote it stays its author — an edit is recorded in `updated_by`.
       Overwriting this put the editor's name on somebody else's words. */
    note_created_user_id: existing.note_created_user_id ?? BigInt(user.id),
    note_attendee_user_id: BigInt(input.note_attendee_user_id),
    title:
      input.title?.trim() || deriveTitle(input.description) || existing.title,
    description: input.description ?? existing.description,
    file_name: fileName,
    note_date: input.note_date ? dateAt(input.note_date) : existing.note_date,
    /* A time left out is untouched; a time sent empty is cleared. Reading an
       explicit `null` as "untouched" meant a time put on a note by mistake
       could never be taken off again. */
    note_time:
      input.note_time === undefined
        ? existing.note_time
        : parseTimeOfDay(input.note_time),
    updated_by: BigInt(user.id),
    updated_at: new Date(),
  };
  await repo.updateNote(input.id, update);
  await logActivity({
    actorId: user.id,
    model: "Note",
    modelId: input.id,
    action: "updated",
    // A note is free text about a child: which parts changed, not what it says.
    changes: {
      fields: namedOnly(
        auditDiff(
          existing as unknown as Record<string, unknown>,
          update as Record<string, unknown>,
        ),
      ),
    },
  });
  return true;
}

/**
 * Approving is the office's, and only the office's.
 *
 * The note side was behind `schoolManagementAccess` — roles 1, 2 and 5 — so a
 * teacher could approve their own note and anybody else's. The point of the
 * queue is that somebody other than the person who wrote the note decides
 * whether a family reads it; the media side already draws this line, and the
 * notes side is the same decision about the same child.
 */
async function requireOffice(user: AuthUser, action: string): Promise<void> {
  if (!(await decidesAsOffice(user))) {
    throw new ApiError(`Only the school office can ${action}.`, 403);
  }
}

export async function changeStatus(
  input: NoteChangeStatusInput,
  user: AuthUser,
): Promise<boolean> {
  await requireOffice(user, "approve or reject a note");
  const existing = await repo.findNote(input.id);
  if (!existing) return false;
  await repo.setStatus(
    input.id,
    input.status,
    input.status === 2 ? (input.reject_reason ?? null) : null,
    user.id,
  );
  await logActivity({
    actorId: user.id,
    model: "Note",
    modelId: input.id,
    /* Approving or sending back is a decision, not an edit — the log says
       which one it was. */
    action: input.status === 2 ? "rejected" : "approved",
  });
  // FCM (legacy NoteController@changeStatus): reject ⇒ the creator gets "Note Request Rejected";
  // approve ⇒ the student's parents get "New Note".
  try {
    const attendeeId = existing.note_attendee_user_id
      ? Number(existing.note_attendee_user_id)
      : null;
    const creatorId = existing.note_created_user_id
      ? Number(existing.note_created_user_id)
      : null;
    const kidId =
      attendeeId != null
        ? await recipients.kidIdByAttendeeUserId(attendeeId)
        : null;
    if (input.status === 2 && creatorId) {
      await notify({
        receiverUserIds: [creatorId],
        title: "Note Request Rejected",
        body: existing.title ?? null,
        studentId: kidId,
        data: screenData(SCREEN.notes(input.id, kidId)),
        senderUserId: user.id,
      });
    } else if (input.status === 1 && kidId != null) {
      const names = await recipients.userNamesByIds([creatorId, attendeeId]);
      const teacher = (creatorId && names.get(creatorId)) || "teacher";
      const student = (attendeeId && names.get(attendeeId)) || "childs";
      await notify({
        receiverUserIds: await recipients.allParentUserIdsForKid(kidId),
        title: "New Note",
        body: `You have received a new note from ${teacher} regarding ${student}`,
        studentId: kidId,
        data: screenData(SCREEN.notes(input.id, kidId)),
        senderUserId: user.id,
      });
    }
  } catch (err) {
    console.error("[notes] notify failed", err);
  }
  return true;
}

/** Pending notes (status NULL) for the Daily Activity approval queue, role-scoped. */
export async function listPendingNotes(
  query: NoteListQuery,
  user: AuthUser,
): Promise<PageResult<NoteListItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const scope = await listScope(user);
  const { rows, total } = await repo.listNotes(
    {
      ...scope,
      pendingOnly: true,
      attendeeUserId: query.student_id,
      search: query.search,
    },
    page,
    { sortBy: query.sortBy, sortDir: query.sortDir },
  );
  return pageResult(await mapNotes(rows, user.id), total, page);
}

/** Approve every pending note for a student (legacy DailyActivity `approveAllNotes`). */
export async function approveAllNotesForStudent(
  attendeeUserId: number,
  user: AuthUser,
): Promise<void> {
  await requireOffice(user, "approve a note");
  await repo.bulkApproveForAttendee(attendeeUserId, user.id);
  await logActivity({
    actorId: user.id,
    model: "Note",
    modelId: attendeeUserId,
    action: "updated",
    changes: {
      fields: [
        {
          field: "status",
          label: "Pending notes",
          from: "Pending",
          to: "Approved",
        },
      ],
    },
  });
}

export async function deleteNote(id: number, user: AuthUser): Promise<boolean> {
  const existing = await repo.findNote(id);
  if (!existing) return false;

  /* The same rule as editing one: the office, or whoever wrote it. Removing a
     note said nothing about who was asking, so any member of staff could take
     away a colleague's record of something that happened to a child. */
  if (
    !mayEditNote({ id: user.id, role: user.role }, noteFacts(existing)) &&
    !(await decidesAsOffice(user))
  ) {
    throw new ApiError(
      "A note can only be removed by the person who wrote it.",
      403,
    );
  }

  await repo.softDeleteNote(id, user.id);
  await logActivity({
    actorId: user.id,
    model: "Note",
    modelId: id,
    action: "deleted",
  });
  return true;
}

/** Toggle a like (legacy `noteLike`): status 1 = like, 0 = unlike. Idempotent. */
/**
 * Like or unlike a note, and say what the count is now.
 *
 * `like` left out toggles — and the toggle is decided inside the write rather
 * than from a state the caller read a moment ago, the way a post's heart
 * already works. The answer carries the truth back so neither surface has to
 * do the arithmetic.
 */
export async function toggleLike(
  noteId: number,
  like: boolean | undefined,
  user: AuthUser,
): Promise<{ liked: boolean; like_count: number } | null> {
  const note = await repo.findNote(noteId);
  if (!note) return null;
  return repo.setNoteLike(noteId, user.id, like);
}

/* --------------------------------- options --------------------------------- */

/** Student attendee options for the note form/filter, role-scoped (legacy index dropdown). */
export async function studentOptions(user: AuthUser): Promise<StudentOption[]> {
  if (user.role === ROLE.CUSTOM) {
    const kidIds = await kidScopeFor(user, NOTES);
    if (kidIds === undefined) return repo.attendeeOptions();
    return kidIds.length === 0 ? [] : repo.attendeeOptions(kidIds);
  }
  if (user.role === ROLE.TEACHER) {
    const teacher = await repo.teacherByUserId(user.id);
    if (!teacher) return [];
    const kidIds = await repo.kidIdsInTeacherRooms(Number(teacher.id));
    if (kidIds.length === 0) return [];
    return repo.attendeeOptions(kidIds);
  }
  return repo.attendeeOptions();
}
