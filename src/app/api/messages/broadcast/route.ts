import { ROLE } from "@/config/constants";
import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, fileOrKey, jsonError, jsonOk } from "@/server/http";
import { can, kidScopeFor } from "@/server/rbac/access";
import * as attendanceRepo from "@/server/repositories/attendance.repository";
import type { Uploadable } from "@/server/storage";
import { broadcastMessage } from "@/features/conversations/services/conversations.service";
import { broadcastToStaff } from "@/features/messaging/services/chat-thread.service";
import { listChatContacts } from "@/features/messaging/services/messaging.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/messages/broadcast — send one message into many students' group chats.
 *
 * Accepts `multipart/form-data` (so an attachment can ride along) or JSON:
 *   - `audience`: "students" (default) or "staff"
 *   - `chat_type`: "school" or "office" — students only
 *   - `kid_ids`: repeated field, a JSON array, or "all" — students only
 *   - `targets`: chat refs (`staff:777`, `admin:324`) or "all" — staff only
 *   - `message` and/or `file`
 *
 * Staff broadcasts land in each person's existing 1:1 chat rather than a
 * separate "broadcast" thread, so the reply comes back where the sender is
 * already looking. Only admins may broadcast to staff — a teacher messaging
 * every colleague at once is not something the school hierarchy allows for.
 *
 * A teacher may only reach students in their own rooms, and only the school
 * side — office groups have no teacher members at all, so broadcasting into
 * them would put a teacher's message somewhere they cannot even read. The scope
 * is applied here rather than trusted from the request: the caller sends *what*
 * to say, never *who is allowed to hear it*.
 */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, {
    module: "messages",
    needed: "write",
  });
  if (auth.response) return auth.response;
  const user = auth.user;

  const isAdmin = user.role === ROLE.SCHOOL_ADMIN;
  const isTeacher = user.role === ROLE.TEACHER;
  /* A written role broadcasts as a teacher does, with Write on Messages. */
  const isWritten = user.role === ROLE.CUSTOM;
  if (!isAdmin && !isTeacher && !isWritten) {
    return jsonError(
      "Broadcasts can be sent by teachers and by the office.",
      403,
    );
  }

  const contentType = request.headers.get("content-type") ?? "";
  let audience = "students";
  let chatType = "school";
  let message: string | null = null;
  let file: Uploadable | null = null;
  let kidIds: number[] | "all" = "all";
  /** Staff broadcast targets — chat refs (`staff:777`), not bare ids. */
  let targets: string[] | "all" = "all";

  /** Chat refs — ya alag-alag fields, ya ek JSON array, ya "all". */
  const parseTargets = (raw: string[]): string[] | "all" => {
    if (raw.length === 1 && raw[0]?.trim().toLowerCase() === "all")
      return "all";
    const out = raw.flatMap((v) => {
      try {
        const parsed: unknown = JSON.parse(v);
        return Array.isArray(parsed) ? parsed.map(String) : [v];
      } catch {
        return [v];
      }
    });
    return [...new Set(out.map((v) => v.trim()).filter(Boolean))];
  };

  const parseKidIds = (raw: string[]): number[] | "all" => {
    if (raw.length === 1 && raw[0]?.trim().toLowerCase() === "all")
      return "all";
    const ids = raw
      .flatMap((v) => {
        // Apart from "all", these are either repeated fields or a JSON array.
        try {
          const parsed: unknown = JSON.parse(v);
          return Array.isArray(parsed) ? parsed : [v];
        } catch {
          return [v];
        }
      })
      .map((v) => Number(v))
      .filter((n) => Number.isFinite(n) && n > 0);
    return ids.length > 0 ? [...new Set(ids)] : [];
  };

  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    audience = String(form.get("audience") ?? "students");
    chatType = String(form.get("chat_type") ?? "school");
    const raw = form.get("message");
    message = typeof raw === "string" ? raw : null;
    file = await fileOrKey(form, "file");
    kidIds = parseKidIds(
      [...form.getAll("kid_ids"), ...form.getAll("kid_ids[]")].map(String),
    );
    const rawTargets = [
      ...form.getAll("targets"),
      ...form.getAll("targets[]"),
    ].map(String);
    targets = rawTargets.length > 0 ? parseTargets(rawTargets) : "all";
  } else {
    const body = (await request.json().catch(() => ({}))) as {
      audience?: string;
      chat_type?: string;
      message?: string;
      kid_ids?: number[] | string;
      targets?: string[] | string;
    };
    audience = body.audience ?? "students";
    chatType = body.chat_type ?? "school";
    message = body.message ?? null;
    targets =
      body.targets === undefined
        ? "all"
        : parseTargets(
            Array.isArray(body.targets)
              ? body.targets.map(String)
              : [String(body.targets)],
          );
    kidIds =
      body.kid_ids === undefined
        ? "all"
        : parseKidIds(
            Array.isArray(body.kid_ids)
              ? body.kid_ids.map(String)
              : [String(body.kid_ids)],
          );
  }

  const trimmed = message?.trim() || null;
  if (!trimmed && !file) {
    return jsonError("Type a message or attach a file.", 422);
  }

  // ---- Broadcast to teachers and admins ----
  if (audience === "staff") {
    if (!isAdmin) {
      return jsonError("Only the office can send a broadcast to staff.", 403);
    }
    if (Array.isArray(targets) && targets.length === 0) {
      return jsonError("Choose at least one person.", 422);
    }

    /**
     * "all" means everyone this admin can already message — both teachers and
     * other admins.
     *
     * It is the same list the chat list is built from, so a broadcast never
     * reaches someone who is otherwise out of this admin's reach.
     */
    let refs: string[];
    if (targets === "all") {
      const [staff, admins] = await Promise.all([
        listChatContacts(user, "staff"),
        listChatContacts(user, "admin"),
      ]);
      refs = [
        ...staff.filter((c) => c.user_id > 0).map((c) => `staff:${c.user_id}`),
        ...admins.filter((c) => c.user_id > 0).map((c) => `admin:${c.user_id}`),
      ];
    } else {
      refs = targets;
    }

    const sent = await broadcastToStaff(user, refs, trimmed, file);
    return jsonOk(
      { sent },
      sent === 1 ? "Message sent to 1 chat." : `Message sent to ${sent} chats.`,
    );
  }

  if (Array.isArray(kidIds) && kidIds.length === 0) {
    return jsonError("Choose at least one student.", 422);
  }

  // A teacher's scope is decided on the server, never from the request.
  const restrictKidIds = isTeacher
    ? await attendanceRepo.roomKidIdsForTeacherUser(user.id)
    : isWritten
      ? await kidScopeFor(user, "messages")
      : undefined;
  if (isTeacher && chatType === "office") {
    return jsonError("Teachers can broadcast to school chats only.", 403);
  }
  /* Office chats are a written role's with Admin on Messages, as it reads them. */
  if (
    isWritten &&
    chatType === "office" &&
    !(await can(user, "messages", "admin"))
  ) {
    return jsonError("Your role can broadcast to school chats only.", 403);
  }

  const sent = await broadcastMessage(
    user,
    {
      chat_type: chatType === "office" ? "office" : "school",
      kid_ids: kidIds,
      message: trimmed,
      file,
    },
    restrictKidIds,
  );

  return jsonOk(
    { sent },
    sent === 1 ? "Message sent to 1 chat." : `Message sent to ${sent} chats.`,
  );
});
