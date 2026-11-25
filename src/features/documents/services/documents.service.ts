import "server-only";

/**
 * Documents business logic — upload Forms & Requests (type 1) / Documents (type 0), assign
 * recipients (`document_users`), list role-scoped, view the per-document signer/approval list,
 * and record signatures. Reproduces the legacy `DocumentsController` (web + API, CLAUDE.md §6).
 *
 * `signDocument` stamps the user's signature image onto the document PDF via the shared pdf-lib
 * infra (the legacy FPDI flow), recording the combined file in `user_sign_documents`; it falls
 * back to storing the uploaded file when no signature image / base PDF is available — Phase 9.
 */
import { ROLE } from "@/config/constants";
import { formatDateTime, uploadUrl } from "@/lib/format";
import { logActivity } from "@/server/audit";
import { ApiError } from "@/server/http";
import { loadUploadImage } from "@/server/pdf";
import { can, kidScopeFor } from "@/server/rbac/access";
import { pageResult, type PageResult } from "@/server/repositories/_shared";
import * as attendanceRepo from "@/server/repositories/attendance.repository";
import { roomTeacherUserIdsForKid } from "@/server/repositories/attendance.repository";
import * as repo from "@/server/repositories/documents.repository";
import * as recipients from "@/server/repositories/recipients.repository";
import {
  readUpload,
  resolveMediaUrl,
  saveBytes,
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
  documentAudience,
  needsOwnKidIds,
  type DocumentAudience,
} from "../lib/document-audience";
import type {
  DocumentCreateInput,
  DocumentListQuery,
  SignDocumentInput,
} from "../schemas";
import {
  audienceLabel,
  type DocumentDetail,
  type DocumentListItem,
  type DocumentSignItem,
} from "../types";

type DocumentRow = repo.DocumentRow;

/** Bytes → "X.XX MB" (legacy `formatFileSize`). */
function formatFileSize(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let size = bytes;
  let i = 0;
  while (size >= 1024 && i < units.length - 1) {
    size /= 1024;
    i += 1;
  }
  return `${Math.round(size * 100) / 100} ${units[i]}`;
}

async function mapDocument(
  row: DocumentRow,
  signedCount: number,
): Promise<DocumentListItem> {
  const audienceRole =
    row.type === 1
      ? row.send_to != null
        ? Number(row.send_to)
        : null
      : row.assign_to != null
        ? Number(row.assign_to)
        : null;
  const attachmentUrl = await resolveMediaUrl(row.attachment, {
    category: "documents",
    expiresIn: 3600,
  });
  return {
    id: Number(row.id),
    type: row.type ?? 0,
    attachment: row.attachment,
    attachment_url: attachmentUrl ?? uploadUrl(row.attachment),
    attachment_size: row.attachment_size,
    audience: audienceLabel(audienceRole),
    student_name: null,
    signed_count: signedCount,
    created_at: row.created_at ? formatDateTime(row.created_at) : null,
  };
}

/* --------------------------------- scoping --------------------------------- */

/**
 * The role a person is treated as on Documents.
 *
 * Staff under a written role read and send documents as the office does when
 * they hold Admin on Documents and reach every student, and as a member of
 * staff — a teacher — otherwise. Everybody else is their own role.
 */
async function documentsRole(user: AuthUser): Promise<number | null> {
  if (user.role !== ROLE.CUSTOM) return user.role;
  const office =
    (await can(user, "documents", "admin")) &&
    (await kidScopeFor(user, "documents")) === undefined;
  return office ? ROLE.SCHOOL_ADMIN : ROLE.TEACHER;
}

/** The children a written role sends to: its reach, every child when unlimited. */
async function writtenRoleKids(user: AuthUser): Promise<number[]> {
  const reach = await kidScopeFor(user, "documents");
  if (reach !== undefined) return reach;
  return (await repo.kidOptions()).map((o) => Number(o.value));
}

async function listFilters(
  query: DocumentListQuery,
  user: AuthUser,
): Promise<repo.DocumentListFilters> {
  const base: repo.DocumentListFilters = {
    type: query.type,
    orderBy: query.orderBy,
    search: query.search,
    startDate: query.start_date?.trim() || undefined,
    endDate: query.end_date?.trim() || undefined,
    signed: query.signed === undefined ? undefined : query.signed === 1,
  };
  const role = await documentsRole(user);
  if (role === ROLE.TEACHER) {
    /*
     * What was addressed to them, plus the school's unaddressed staff papers.
     *
     * Leaving the recipient picker empty means "everyone in the chosen
     * audience", and neither client offers a staff picker at all — so a
     * document the office sends to staff carries no recipient rows and reached
     * no teacher whatsoever. Nobody could open one, nobody could sign it, and
     * the office's approval list for it was empty for good. Families already
     * read the school's unaddressed papers this way.
     *
     * And what they uploaded themselves: one sent to students lists the
     * families as recipients, not the teacher, so it vanished from the list of
     * the person who sent it.
     */
    const [mine, noticeboard, uploaded] = await Promise.all([
      repo.documentIdsForRecipient(user.id),
      repo.documentIdsWithoutRecipients([ROLE.TEACHER]),
      repo.documentIdsUploadedBy(user.id),
    ]);
    base.ids = [...new Set([...mine, ...noticeboard, ...uploaded])];
  } else if (role === ROLE.PARENT || role === ROLE.KID) {
    /*
     * A family reads what was sent to them, and nothing else.
     *
     * It used to filter on the audience — "sent to parents" — which handed
     * every family every other family's forms, and left the Documents tab
     * unscoped altogether. `student_id` narrows it further to the child on the
     * switcher; rows written before the child was recorded have no child on
     * them and are shown either way.
     */
    const [mine, noticeboard] = await Promise.all([
      repo.documentIdsForRecipient(user.id, query.student_id),
      /* Audience 3 = Student, 7 = Parent — the two a family is part of. */
      repo.documentIdsWithoutRecipients([ROLE.KID, ROLE.PARENT]),
    ]);
    base.ids = [...new Set([...mine, ...noticeboard])];
  }
  // ADMIN / SCHOOL_ADMIN are unscoped.
  return base;
}

/* ----------------------------------- reads ---------------------------------- */

export async function listDocuments(
  query: DocumentListQuery,
  user: AuthUser,
): Promise<PageResult<DocumentListItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const filters = await listFilters(query, user);
  // A teacher with no assigned documents sees nothing.
  if (filters.ids && filters.ids.length === 0) {
    return pageResult<DocumentListItem>([], 0, page);
  }
  const { rows, total } = await repo.listDocuments(filters, page, {
    sortBy: query.sortBy,
    sortDir: query.sortDir,
  });
  const counts = await repo.signedCountByDocIds(rows.map((r) => Number(r.id)));
  const items = await Promise.all(
    rows.map((r) => mapDocument(r, counts.get(Number(r.id)) ?? 0)),
  );

  /*
   * Whose form is this? — the family's question, and only theirs.
   *
   * Two children means two forms that otherwise look identical in one list, so
   * each row says the child it was sent about. Rows written before the child
   * was recorded have nothing to say and stay blank.
   */
  if (user.role === ROLE.PARENT || user.role === ROLE.KID) {
    const byDoc = await repo.kidIdsByDocumentForRecipient(
      user.id,
      items.map((i) => i.id),
    );
    const kidIds = [...new Set([...byDoc.values()].flat())];
    const names = await repo.kidNames(kidIds);
    for (const item of items) {
      const kids = byDoc.get(item.id) ?? [];
      const named = kids
        .map((kid) => names.get(kid))
        .filter((name): name is string => Boolean(name));
      item.student_name = named.length > 0 ? named.join(", ") : null;
    }
  }

  return pageResult(items, total, page);
}

/**
 * May this person open this document at all?
 *
 * The same reach the list gives them, asked one row at a time: the office sees
 * everything, a teacher sees what was sent to them or what they sent, and a
 * family sees the forms addressed to families. Legacy answered this endpoint to
 * SCHOOL_ADMIN alone, which left a teacher able to see a form in the list and
 * unable to open it — so there was nowhere for them to sign it either.
 */
async function mayOpen(
  row: {
    user_id: bigint | number | null;
    send_to: unknown;
    assign_to: unknown;
    type: unknown;
  },
  user: AuthUser,
  id: number,
): Promise<boolean> {
  const role = await documentsRole(user);
  if (role === ROLE.SCHOOL_ADMIN) return true;

  const uploadedByMe = row.user_id != null && Number(row.user_id) === user.id;
  if (uploadedByMe) return true;

  if (role === ROLE.TEACHER) {
    const mine = await repo.documentIdsForRecipient(user.id);
    if (mine.includes(id)) return true;
    /* And the staff papers nobody was named on, exactly as the list hands
       them over — otherwise a teacher sees one and cannot open or sign it. */
    if (await repo.hasRecipients(id)) return false;
    const audience = Number(row.type) === 1 ? row.send_to : row.assign_to;
    return audience != null && Number(audience) === ROLE.TEACHER;
  }
  if (user.role === ROLE.PARENT || user.role === ROLE.KID) {
    /*
     * Exactly what their list shows them, and nothing more.
     *
     * It used to answer on the audience alone — "this was sent to parents" —
     * which let one family open another family's form, and refused a form sent
     * to Students that their own list had just handed them. The recipient rows
     * are the truth; the school's older, unaddressed papers are the exception,
     * as they are in the list.
     */
    if (await repo.isRecipient(id, user.id)) return true;
    if (await repo.hasRecipients(id)) return false;
    const audience = Number(row.type) === 1 ? row.send_to : row.assign_to;
    return audience == null || Number(audience) === user.role;
  }
  return false;
}

/** Per-document signer/approval list (legacy `documentDetail`). */
export async function getDocumentDetail(
  id: number,
  user: AuthUser,
): Promise<DocumentDetail | null> {
  const row = await repo.findDocument(id);
  if (!row) return null;
  if (!(await mayOpen(row, user, id))) return null;
  const counts = await repo.signedCountByDocIds([id]);
  const base = await mapDocument(row, counts.get(id) ?? 0);

  const { signs, kidByParent, signerById } = await repo.signersForDocument(id);
  /*
   * The child each signer was sent this about. A parent of two children has a
   * kid row per child, and `kidByParent` picks whichever one comes back.
   */
  const sentAbout = await repo.kidIdsByRecipientForDocument(id);
  const sentAboutNames = await repo.kidNames([
    ...new Set([...sentAbout.values()].flat()),
  ]);
  /*
   * The office reads the approval list — who has returned it and who has not —
   * which is the whole point of the page for them. Everyone else is shown only
   * their own signature: the rest are other people, and on a phone a teacher
   * reading their own name back tells them nothing.
   */
  const isOffice = (await documentsRole(user)) === ROLE.SCHOOL_ADMIN;
  const visibleSigns = isOffice
    ? signs
    : signs.filter((s) => s.user_id != null && Number(s.user_id) === user.id);
  const signers: DocumentSignItem[] = await Promise.all(
    visibleSigns.map(async (s) => {
      const signerId = s.user_id != null ? Number(s.user_id) : null;
      const kid = signerId != null ? kidByParent.get(signerId) : undefined;
      /*
       * Who signed is the account that signed — never the child's record.
       *
       * The name used to come from the child's `guardian_name` first. That
       * column is a copy, and it goes stale: a parent replaced on the Parents
       * tab left the old name behind, and the list said "Abhishek" for a form
       * Navneet signed. The child's record is only the fallback for a signer
       * whose account carries no name.
       */
      const account = signerId != null ? signerById.get(signerId) : undefined;
      const sentFor = signerId != null ? sentAbout.get(signerId) : undefined;
      const studentName =
        sentFor
          ?.map((kidId) => sentAboutNames.get(kidId))
          .filter((name): name is string => Boolean(name))
          .join(", ") || null;
      const photo = kid?.image ?? account?.image ?? null;
      const [signedUrl, imgUrl] = await Promise.all([
        resolveMediaUrl(s.signed_file_name, {
          category: "documents",
          expiresIn: 3600,
        }),
        resolveMediaUrl(photo, { category: "images", expiresIn: 3600 }),
      ]);
      return {
        id: Number(s.id),
        signed_file_name: s.signed_file_name,
        signed_url: signedUrl ?? uploadUrl(s.signed_file_name),
        size: s.size,
        signer_user_id: signerId,
        student_name: studentName ?? kid?.name ?? null,
        guardian_name: account?.name ?? kid?.guardian_name ?? null,
        guardian_email: account?.email ?? kid?.guardian_email ?? null,
        image_url: imgUrl ?? uploadUrl(photo),
        created_at: s.created_at ? formatDateTime(s.created_at) : null,
      };
    }),
  );

  return {
    ...base,
    send_to: row.send_to != null ? Number(row.send_to) : null,
    assign_to: row.assign_to != null ? Number(row.assign_to) : null,
    signers,
  };
}

/* ----------------------------------- writes --------------------------------- */

/**
 * Whether this person may send this, and to whom — `documentAudience`, with the
 * sender's own roster read for them.
 *
 * Only a teacher is scoped, so only a teacher's rooms are looked up; the office
 * never pays for a query it would ignore.
 */
async function resolveAudience(
  input: DocumentCreateInput,
  user: AuthUser,
): Promise<DocumentAudience> {
  const role = await documentsRole(user);
  /* A written role's own children are the ones its role reaches. */
  const ownKidIds =
    user.role === ROLE.CUSTOM && role === ROLE.TEACHER
      ? await writtenRoleKids(user)
      : needsOwnKidIds(role)
        ? await attendanceRepo.roomKidIdsForTeacherUser(user.id)
        : undefined;
  return documentAudience({
    role,
    audience: input.type === 1 ? input.send_to : input.assign_to,
    kidIds: input.kid_ids,
    ownKidIds,
  });
}

export async function createDocument(
  input: DocumentCreateInput,
  user: AuthUser,
  attachment: Uploadable,
): Promise<number> {
  const audience = await resolveAudience(input, user);
  if (audience.kind === "refuse") throw new ApiError(audience.message, 422);
  /*
   * Whom it is actually addressed to, which is not always what was picked.
   *
   * A teacher who names nobody is sending to their own rooms, so the children
   * of those rooms are the recipients from here on — the picker's empty state
   * says as much. For the office an empty picker still means the school, and
   * stays empty all the way down: no recipient rows, which is how a family
   * reads the school's unaddressed papers.
   */
  const kidIds = audience.kidIds;

  const now = new Date();
  const saved = await saveUpload(attachment, "documents");
  /*
   * The size is read back from the bucket for a file that never came through
   * here — it is what the list shows beside the name, and "0 B" beside a real
   * document reads as a broken upload.
   */
  const size = formatFileSize(
    attachment instanceof File
      ? attachment.size
      : ((await readUpload(attachment.key))?.byteLength ?? 0),
  );

  const id = await repo.createDocument({
    user_id: user.id,
    type: input.type,
    assign_to: input.assign_to != null ? BigInt(input.assign_to) : null,
    send_to: input.send_to != null ? BigInt(input.send_to) : null,
    attachment: saved.path,
    attachment_size: size,
    status: 0,
    created_at: now,
    updated_at: now,
  });

  /*
   * Explicit recipients → `document_users`.
   *
   * A teacher is sent to as themselves; a family is sent to about a child, and
   * that child is written down with them. Without it a parent of two children
   * was handed two rows that said only "you", and neither the app nor they
   * could tell which form belonged to which child.
   */
  const [staffUserIds, parentRecipients] = await Promise.all([
    repo.teacherUserIds(input.teacher_ids),
    repo.parentRecipientsForKids(kidIds),
  ]);
  await repo.addRecipients(id, [
    ...staffUserIds.map((userId) => ({ userId, kidId: null })),
    ...parentRecipients,
  ]);
  const parentUserIds = [...new Set(parentRecipients.map((r) => r.userId))];

  await logActivity({
    actorId: user.id,
    model: "Document",
    modelId: id,
    action: "created",
  });
  /*
   * Who hears about it depends on who sent it.
   *
   * The school sending a document tells the people it was addressed to. A
   * family sending one tells the school — otherwise it sits in a list nobody
   * has been asked to look at, which is how a signed form goes missing.
   */
  try {
    const isForm = input.type === 1;
    const screen = screenData(SCREEN.documents(id, isForm));

    if (user.role === ROLE.PARENT) {
      const [admins, kidTeachers] = await Promise.all([
        recipients.schoolAdminUserIds(),
        Promise.all(kidIds.map((kidId) => roomTeacherUserIdsForKid(kidId))),
      ]);
      await notify({
        receiverUserIds: [...new Set([...admins, ...kidTeachers.flat()])],
        title: "New document received",
        body: `Document sent from ${user.name ?? "a parent"}.`,
        studentId: kidIds[0] ?? null,
        data: screen,
        senderUserId: user.id,
      });
    } else {
      /*
       * Staff named nobody: the whole staff room. Neither client has a staff
       * picker, so every document the office sent to staff carried no names,
       * every teacher could read it — and not one was told it had arrived.
       */
      const toStaff =
        Number(input.type === 1 ? input.send_to : input.assign_to) ===
        ROLE.TEACHER;
      const staff =
        toStaff && staffUserIds.length === 0
          ? await recipients.staffUserIds()
          : staffUserIds;
      await notify({
        receiverUserIds: [...new Set([...staff, ...parentUserIds])],
        title: "New document has been added",
        body: null,
        studentId: null,
        data: screen,
        senderUserId: user.id,
      });
    }
  } catch (err) {
    console.error("[documents] notify failed", err);
  }
  return id;
}

export async function deleteDocument(
  id: number,
  user: AuthUser,
): Promise<boolean> {
  const existing = await repo.findDocument(id);
  if (!existing) return false;
  await repo.softDeleteDocument(id);
  await logActivity({
    actorId: user.id,
    model: "Document",
    modelId: id,
    action: "deleted",
  });
  return true;
}

/**
 * Record a signature against a document (legacy `signedDocument`). Faithful to the legacy FPDI
 * flow: stamp the user's stored `sign` image onto the last page of the base PDF (the uploaded
 * `file` if a PDF, otherwise the document's original attachment) and store the combined PDF.
 * Falls back to storing the uploaded file as-is when no signature image / base PDF is available.
 * Replaces any previous signature by the same user.
 */
export async function signDocument(
  input: SignDocumentInput,
  user: AuthUser,
  file: Uploadable,
): Promise<{ ok: boolean; url: string | null; error?: string }> {
  const document = await repo.findDocument(input.document_id);
  if (!document)
    return {
      ok: false,
      url: null,
      error: "We could not find that document. It may have been removed.",
    };

  /*
   * Signing is reading, with a name put to it.
   *
   * `mayOpen` guarded every way of *looking* at a document and nothing guarded
   * this, so an id was the whole of the permission: any signed-in person could
   * put their signature on any form in the school by asking for its number —
   * a consent form for a child they have nothing to do with, a staff paper a
   * parent was never sent. The same question that decides whether they may
   * open it decides whether they may sign it, and the answer a refusal gives
   * is the one a missing document gives, so nothing here confirms that a
   * document exists to somebody who may not see it.
   */
  const allowed = await mayOpen(document, user, input.document_id);
  if (!allowed)
    return {
      ok: false,
      url: null,
      error: "We could not find that document. It may have been removed.",
    };

  const saved = await stampOrStore(document.attachment, user.id, file);

  const existing = await repo.findUserSignDocument(input.document_id, user.id);
  if (existing) {
    await repo.updateUserSignDocument(existing.id, saved.path, saved.size);
  } else {
    await repo.createUserSignDocument(
      input.document_id,
      user.id,
      saved.path,
      saved.size,
    );
  }
  await logActivity({
    actorId: user.id,
    model: "Document",
    modelId: input.document_id,
    action: "updated",
    changes: {
      fields: [
        {
          field: "signature",
          label: "Signed copy",
          from: null,
          to: existing ? "Signed again" : "Signed",
        },
      ],
    },
  });
  return { ok: true, url: saved.url };
}

/**
 * Stamp the user's `sign` image onto the base PDF (FPDI port), or store the upload unchanged.
 * Base PDF = the uploaded file when it is a PDF, else the document's original attachment.
 */
async function stampOrStore(
  attachment: string | null,
  userId: number,
  file: Uploadable,
): Promise<{ path: string; url: string; size: string }> {
  const signPath = await repo.userSignPath(userId);

  /*
   * The upload may be bytes, or a key for something already on S3.
   *
   * Stamping needs the bytes either way, so a key is read back from the bucket
   * — the one place a direct upload still costs a round trip, and it is
   * unavoidable: a signature cannot be drawn onto a file this server has never
   * seen. Everything else on this path is unchanged.
   */
  const isRef = !(file instanceof File);
  const key = isRef ? (file as { key: string }).key : null;
  const isPdfUpload = isRef
    ? (key ?? "").toLowerCase().endsWith(".pdf")
    : file.type === "application/pdf";

  const uploadBytes = async (): Promise<Uint8Array | null> =>
    isRef
      ? await readUpload(key)
      : new Uint8Array(await (file as File).arrayBuffer());

  if (signPath) {
    const [signImg, basePdf] = await Promise.all([
      loadUploadImage(signPath),
      isPdfUpload ? uploadBytes() : readUpload(attachment),
    ]);
    if (signImg && basePdf) {
      try {
        const { stampSignatureOnPdf } = await import("@/server/pdf/stamp");
        const mime = signImg.dataUri.slice(5, signImg.dataUri.indexOf(";"));
        const imgBytes = Uint8Array.from(
          Buffer.from(signImg.dataUri.split(",")[1] ?? "", "base64"),
        );
        const stamped = await stampSignatureOnPdf(basePdf, imgBytes, mime);
        const out = await saveBytes(stamped, "documents", ".pdf");
        return { ...out, size: formatFileSize(stamped.byteLength) };
      } catch (err) {
        console.error("[documents] PDF stamp failed; storing upload", err);
      }
    }
  }

  // Fallback: store the uploaded file unchanged.
  const saved = await saveUpload(file, "documents");
  const size = isRef
    ? ((await readUpload(key))?.byteLength ?? 0)
    : (file as File).size;
  return { ...saved, size: formatFileSize(size) };
}

/* --------------------------------- options --------------------------------- */

export function teacherOptions() {
  return repo.teacherOptions();
}

/** The children this person may send to — a teacher's own, or everybody. */
export async function kidOptionsFor(user: AuthUser) {
  const scope =
    user.role === ROLE.CUSTOM
      ? await kidScopeFor(user, "documents")
      : user.role === ROLE.TEACHER
        ? await attendanceRepo.roomKidIdsForTeacherUser(user.id)
        : undefined;
  return repo.kidOptions(scope);
}
