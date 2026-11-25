import "server-only";

/**
 * Physician business logic (legacy `kid_physicians`, managed inside the Student wizard —
 * CLAUDE.md §4, Phase 5c). Maps rows to JSON-safe DTOs and orchestrates per-kid CRUD with
 * the audit log. No standalone portal routes; consumed by the Student medical tab.
 */
import { num } from "@/lib/serialize";
import { logActivity } from "@/server/audit";
import { auditDiff, namedChange } from "@/server/audit/diff";
import * as repo from "@/server/repositories/physicians.repository";

import type { PhysicianInput } from "../schemas";
import type { PhysicianItem } from "../types";

type PhysicianRow = NonNullable<Awaited<ReturnType<typeof repo.findPhysician>>>;

const clean = (v: string | null | undefined): string | null => {
  const t = (v ?? "").trim();
  return t === "" ? null : t;
};

function toItem(row: PhysicianRow): PhysicianItem {
  return {
    id: Number(row.id),
    kid_id: num(row.kid_id),
    name: row.name,
    email: row.email,
    phone: row.phone,
    type: row.type,
  };
}

export async function listByKid(kidId: number): Promise<PhysicianItem[]> {
  const rows = await repo.physiciansByKid(kidId);
  return rows.map(toItem);
}

export async function createPhysician(
  kidId: number,
  input: PhysicianInput,
  actorId: number | null,
): Promise<number> {
  const id = await repo.createPhysician({
    kid_id: kidId,
    name: input.name.trim(),
    type: clean(input.type),
    email: clean(input.email),
    phone: clean(input.phone),
    status: 1,
    added_by: actorId,
  });
  await logActivity({
    actorId,
    model: "KidPhysician",
    modelId: id,
    action: "created",
  });
  return id;
}

export async function updatePhysician(
  id: number,
  input: PhysicianInput,
  actorId: number | null,
): Promise<boolean> {
  const existing = await repo.findPhysician(id);
  if (!existing) return false;
  const update = {
    name: input.name.trim(),
    type: clean(input.type),
    email: clean(input.email),
    phone: clean(input.phone),
  };
  await repo.updatePhysician(id, { ...update, modified_by: actorId });
  /* The doctor's contact details are shown; their speciality would say what
     the child is treated for, so it is only named. */
  const { type, ...contact } = update;
  const fields = auditDiff(
    existing as unknown as Record<string, unknown>,
    contact,
  );
  if ((existing.type ?? null) !== (type ?? null))
    fields.push(namedChange("type", "Speciality"));
  await logActivity({
    actorId,
    model: "KidPhysician",
    modelId: id,
    action: "updated",
    changes: { fields },
  });
  return true;
}

export async function deletePhysician(
  id: number,
  actorId: number | null,
): Promise<boolean> {
  const existing = await repo.findPhysician(id);
  if (!existing) return false;
  await repo.softDeletePhysician(id, actorId);
  await logActivity({
    actorId,
    model: "KidPhysician",
    modelId: id,
    action: "deleted",
  });
  return true;
}
