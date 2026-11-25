import "server-only";

import { randomUUID } from "crypto";

/**
 * Staff Groups business logic (CLAUDE.md §6, Phase 7c). Reproduces the legacy
 * `StaffGroupController` / `StaffMessageController`: create a group with a Firestore
 * `conversation_id`, auto-add every School Admin (role 5, deduped by email) as a member, and add
 * the chosen teachers (role 2). Update replaces the teacher members wholesale (admins kept).
 * Member display names resolve from `teachers` (role 2) or `users` (role 5).
 */
import { ROLE } from "@/config/constants";
import { logActivity } from "@/server/audit";
import { auditDiff } from "@/server/audit/diff";
import {
  CHAT_COLLECTION,
  getChatMeta,
  type ChatMeta,
} from "@/server/firebase/firestore";
import * as repo from "@/server/repositories/staff-groups.repository";
import type { SelectOption } from "@/types";

import type { StaffGroupStoreInput, StaffGroupUpdateInput } from "../schemas";
import type { StaffGroupItem, StaffGroupMemberItem } from "../types";

/** Short sender label matching the legacy contact list — Admin · Staff · Parent. */
function senderLabel(role: number | null): string {
  if (role === ROLE.SCHOOL_ADMIN) return "Admin";
  if (role === ROLE.PARENT) return "Parent";
  return "Staff";
}

/** Contact-list status from the doc-level read counters (legacy tick logic). */
function chatStatus(
  meta: ChatMeta | null,
  authId: number,
): StaffGroupItem["status"] {
  if (!meta || !meta.last_message) return "none";
  const count = meta.message_count;
  const myRead = meta.unread_messages[String(authId)] ?? 0;
  if (count - myRead > 0) return "unread";
  const vals = Object.values(meta.unread_messages);
  const seenByAll = vals.length > 0 && vals.every((v) => v === count);
  return seenByAll ? "seen" : "delivered";
}

export async function listGroups(authId: number): Promise<StaffGroupItem[]> {
  const groups = await repo.listGroups();
  const memberMap = await repo.membersForGroups(
    groups.map((g) => Number(g.id)),
  );

  // Resolve member names in batch across all groups.
  const allMembers = [...memberMap.values()].flat();
  const teacherIds = allMembers
    .filter((m) => m.role !== "5")
    .map((m) => m.staff_id);
  const adminIds = allMembers
    .filter((m) => m.role === "5")
    .map((m) => m.staff_id);
  const [teacherNames, userNames] = await Promise.all([
    repo.teacherNames(teacherIds),
    repo.userNames(adminIds),
  ]);

  // Each group chat document's metadata (contact-list preview), read in parallel.
  const collection = CHAT_COLLECTION.staffGroup();
  const metas = await Promise.all(
    groups.map((g) =>
      g.conversation_id
        ? getChatMeta(collection, g.conversation_id)
        : Promise.resolve(null),
    ),
  );
  // Resolve the senders' roles to label them (Admin / Staff).
  const senderIds = metas
    .map((m) => m?.last_message?.sender_id)
    .filter((id): id is number => typeof id === "number");
  const senderRoles = await repo.userRoles(senderIds);

  return groups.map((g, i) => {
    const members = memberMap.get(Number(g.id)) ?? [];
    const mapped: StaffGroupMemberItem[] = members.map((m) => {
      const isAdmin = m.role === "5";
      return {
        staff_id: m.staff_id,
        role: m.role,
        is_admin: isAdmin,
        name: isAdmin
          ? (userNames.get(m.staff_id) ?? null)
          : (teacherNames.get(m.staff_id) ?? null),
      };
    });
    const meta = metas[i] ?? null;
    const last = meta?.last_message ?? null;
    return {
      id: Number(g.id),
      name: g.name,
      conversation_id: g.conversation_id,
      members: mapped,
      last_message: last?.message ?? (last?.file_url ? "Media File" : null),
      last_sender_name: last?.sender_name ?? null,
      last_sender_label: last
        ? senderLabel(
            last.sender_id != null
              ? (senderRoles.get(last.sender_id) ?? null)
              : null,
          )
        : null,
      last_activity: last?.created_at ?? null,
      status: chatStatus(meta, authId),
      unread_count: meta
        ? Math.max(
            meta.message_count - (meta.unread_messages[String(authId)] ?? 0),
            0,
          )
        : 0,
    };
  });
}

export async function createGroup(
  input: StaffGroupStoreInput,
  actorId: number,
): Promise<number> {
  const id = await repo.createGroup(input.name, randomUUID());
  const now = new Date();
  const adminIds = await repo.adminUserIds();
  await repo.addMembers([
    ...adminIds.map((uid) => ({
      staff_group_id: BigInt(id),
      staff_id: BigInt(uid),
      role: "5",
      created_at: now,
      updated_at: now,
    })),
    ...input.teacher_ids.map((tid) => ({
      staff_group_id: BigInt(id),
      staff_id: BigInt(tid),
      role: "2",
      created_at: now,
      updated_at: now,
    })),
  ]);
  await logActivity({
    actorId,
    model: "StaffGroup",
    modelId: id,
    action: "created",
  });
  return id;
}

export async function updateGroup(
  input: StaffGroupUpdateInput,
  actorId: number,
): Promise<boolean> {
  const existing = await repo.findGroup(input.id);
  if (!existing) return false;
  await repo.updateGroupName(input.id, input.name);
  // Replace teacher (role 2) members wholesale; admins (role 5) are kept.
  await repo.softDeleteTeacherMembers(input.id);
  const now = new Date();
  await repo.addMembers(
    input.teacher_ids.map((tid) => ({
      staff_group_id: BigInt(input.id),
      staff_id: BigInt(tid),
      role: "2",
      created_at: now,
      updated_at: now,
    })),
  );
  await logActivity({
    actorId,
    model: "StaffGroup",
    modelId: input.id,
    action: "updated",
    changes: {
      fields: [
        ...auditDiff({ name: existing.name }, { name: input.name }),
        {
          field: "members",
          label: "Staff in group",
          from: null,
          to: String(input.teacher_ids.length),
        },
      ],
    },
  });
  return true;
}

export async function deleteGroup(
  id: number,
  actorId: number,
): Promise<boolean> {
  const existing = await repo.findGroup(id);
  if (!existing) return false;
  await repo.softDeleteGroup(id);
  await logActivity({
    actorId,
    model: "StaffGroup",
    modelId: id,
    action: "deleted",
  });
  return true;
}

export async function removeMembers(
  groupId: number,
  staffIds: number[],
): Promise<void> {
  await repo.removeMembers(groupId, staffIds);
}

/** Teachers as `{ value: teachers.id, label: name }` for the member picker. */
export async function memberOptions(): Promise<SelectOption[]> {
  const rows = await repo.teacherOptions();
  return rows.map((r) => ({ value: String(r.id), label: r.name ?? "—" }));
}
