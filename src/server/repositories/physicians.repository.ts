import "server-only";

/**
 * Data access for student physicians (`kid_physicians`) — per-kid prescribing physicians
 * (CLAUDE.md §4, Phase 5c). Soft-delete via `deleted_at`. In the legacy app these are
 * managed inside the Student create/edit flow; this repo exposes the CRUD primitives the
 * medical service uses.
 */
import { db } from "@/server/db";
import type { Prisma } from "@/generated/prisma/client";

/** All (non-deleted) physicians for a kid, ordered by id ASC. */
export function physiciansByKid(kidId: number) {
  return db.kid_physicians.findMany({
    where: { kid_id: kidId, deleted_at: null },
    orderBy: { id: "asc" },
  });
}

export function findPhysician(id: number) {
  return db.kid_physicians.findFirst({
    where: { id: BigInt(id), deleted_at: null },
  });
}

export async function createPhysician(
  data: Prisma.kid_physiciansUncheckedCreateInput,
) {
  const row = await db.kid_physicians.create({ data, select: { id: true } });
  return Number(row.id);
}

export function updatePhysician(
  id: number,
  data: Prisma.kid_physiciansUncheckedUpdateInput,
) {
  return db.kid_physicians.update({ where: { id: BigInt(id) }, data });
}

export function softDeletePhysician(id: number, actorId: number | null) {
  return db.kid_physicians.update({
    where: { id: BigInt(id) },
    data: {
      deleted_at: new Date(),
      deleted_by: actorId,
    },
  });
}
