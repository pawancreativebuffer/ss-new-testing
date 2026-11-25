import "server-only";

import { db } from "@/server/db";
/**
 * Data access for Vacancies (jobs) + Candidates (applications) — legacy
 * `schoolManagement\{VacancyController,CandidateController}` + `Api\VacancyController`
 * (CLAUDE.md §4, Phase 10). Both tables soft-delete (`deleted_at`). `candidates.job_id`
 * links an application to a vacancy (no FK constraint).
 */
import type { Prisma } from "@/generated/prisma/client";

import {
  resolveOrderBy,
  skipTake,
  type PageParams,
  type SortParams,
} from "./_shared";

/* ------------------------------- vacancies ------------------------------- */

export async function listVacancies(
  search: string | undefined,
  page: PageParams,
  sort?: SortParams,
) {
  const where: Prisma.vacanciesWhereInput = {
    deleted_at: null,
    ...(search
      ? {
          OR: [
            { title: { contains: search } },
            { location: { contains: search } },
            { contract: { contains: search } },
          ],
        }
      : {}),
  };
  const orderBy = resolveOrderBy<Prisma.vacanciesOrderByWithRelationInput>(
    sort,
    {
      title: (dir) => ({ title: dir }),
      location: (dir) => ({ location: dir }),
      contract: (dir) => ({ contract: dir }),
      created_at: (dir) => ({ created_at: dir }),
    },
    { id: "desc" },
  );
  const [rows, total] = await Promise.all([
    db.vacancies.findMany({
      where,
      orderBy,
      ...skipTake(page),
    }),
    db.vacancies.count({ where }),
  ]);
  return { rows, total };
}

/** All active vacancies (public job board — newest first). */
export async function allVacancies() {
  return db.vacancies.findMany({
    where: { deleted_at: null, status: 1 },
    orderBy: { id: "desc" },
  });
}

export function findVacancy(id: number) {
  return db.vacancies.findFirst({ where: { id, deleted_at: null } });
}

export async function createVacancy(
  data: Prisma.vacanciesUncheckedCreateInput,
) {
  const row = await db.vacancies.create({ data, select: { id: true } });
  return row.id;
}

export function updateVacancy(
  id: number,
  data: Prisma.vacanciesUncheckedUpdateInput,
) {
  return db.vacancies.update({ where: { id }, data });
}

export function softDeleteVacancy(id: number, actorId: number | null) {
  return db.vacancies.update({
    where: { id },
    data: {
      deleted_at: new Date(),
      deleted_by: actorId === null ? null : BigInt(actorId),
    },
  });
}

export function countCandidatesByJob(jobIds: number[]) {
  return db.candidates.groupBy({
    by: ["job_id"],
    where: { job_id: { in: jobIds }, deleted_at: null },
    _count: { _all: true },
  });
}

/* ------------------------------- candidates ------------------------------ */

export async function listCandidates(
  filters: { search?: string; jobId?: number },
  page: PageParams,
  sort?: SortParams,
) {
  const where: Prisma.candidatesWhereInput = {
    deleted_at: null,
    ...(filters.jobId ? { job_id: filters.jobId } : {}),
    ...(filters.search
      ? {
          OR: [
            { name: { contains: filters.search } },
            { email: { contains: filters.search } },
            { position: { contains: filters.search } },
          ],
        }
      : {}),
  };
  const orderBy = resolveOrderBy<Prisma.candidatesOrderByWithRelationInput>(
    sort,
    {
      name: (dir) => ({ name: dir }),
      email: (dir) => ({ email: dir }),
      phone: (dir) => ({ phone: dir }),
      position: (dir) => ({ position: dir }),
      created_at: (dir) => ({ created_at: dir }),
    },
    { id: "desc" },
  );
  const [rows, total] = await Promise.all([
    db.candidates.findMany({
      where,
      orderBy,
      ...skipTake(page),
    }),
    db.candidates.count({ where }),
  ]);
  return { rows, total };
}

export function findCandidate(id: number) {
  return db.candidates.findFirst({ where: { id, deleted_at: null } });
}

export async function createCandidate(
  data: Prisma.candidatesUncheckedCreateInput,
) {
  const row = await db.candidates.create({ data, select: { id: true } });
  return row.id;
}

export function softDeleteCandidate(id: number) {
  return db.candidates.update({
    where: { id },
    data: { deleted_at: new Date() },
  });
}
