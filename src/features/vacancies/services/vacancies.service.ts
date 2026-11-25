import "server-only";

/**
 * Vacancies (jobs) + Candidates business logic — legacy
 * `schoolManagement\{VacancyController,CandidateController}` + `Api\VacancyController`
 * (CLAUDE.md §4, Phase 10). Portal CRUD for jobs, view/delete for candidates, and the public
 * job board + application flow (create candidate, store resume, email the hiring inbox).
 */
import { env } from "@/config/env";
import { normalizePhone, uploadUrl } from "@/lib/format";
import { iso } from "@/lib/serialize";
import { logActivity } from "@/server/audit";
import { auditDiff } from "@/server/audit/diff";
import { sendMail } from "@/server/email";
import { jobApplicationEmail } from "@/server/email/templates";
import { pageResult, type PageResult } from "@/server/repositories/_shared";
import * as repo from "@/server/repositories/vacancies.repository";
import { saveUpload, type Uploadable } from "@/server/storage";

import type {
  ApplyJobInput,
  CandidateListQuery,
  VacancyFormInput,
  VacancyListQuery,
} from "../schemas";
import type {
  CandidateDetail,
  CandidateListItem,
  VacancyDetail,
  VacancyListItem,
} from "../types";

/** Default hiring inbox (legacy `applyJob` mailed teena@ + caitlyn@superschool.org). */
const JOB_RECIPIENTS = (
  env.JOB_APPLICATION_RECIPIENTS ??
  "teena@superschool.org,caitlyn@superschool.org"
)
  .split(",")
  .map((e) => e.trim())
  .filter(Boolean);

/* ------------------------------- vacancies ------------------------------- */

export async function listVacancies(
  query: VacancyListQuery,
): Promise<PageResult<VacancyListItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const { rows, total } = await repo.listVacancies(query.search, page, {
    sortBy: query.sortBy,
    sortDir: query.sortDir,
  });
  const counts = await repo.countCandidatesByJob(rows.map((r) => r.id));
  const countByJob = new Map(
    counts.map((c) => [c.job_id, c._count._all] as const),
  );
  const items: VacancyListItem[] = rows.map((r) => ({
    id: r.id,
    title: r.title,
    location: r.location,
    contract: r.contract,
    schedule_info: r.schedule_info,
    pay_info: r.pay_info,
    expected_hours_info: r.expected_hours_info,
    description: r.description,
    status: r.status,
    candidate_count: countByJob.get(r.id) ?? 0,
    created_at: iso(r.created_at),
  }));
  return pageResult(items, total, page);
}

function toDetail(
  r: NonNullable<Awaited<ReturnType<typeof repo.findVacancy>>>,
): VacancyDetail {
  return {
    id: r.id,
    title: r.title,
    location: r.location,
    contract: r.contract,
    schedule_info: r.schedule_info,
    pay_info: r.pay_info,
    expected_hours_info: r.expected_hours_info,
    description: r.description,
    status: r.status,
    created_at: iso(r.created_at),
    updated_at: iso(r.updated_at),
  };
}

export async function getVacancy(id: number): Promise<VacancyDetail | null> {
  const r = await repo.findVacancy(id);
  return r ? toDetail(r) : null;
}

/** Public job board — all active vacancies (legacy `allJobList`). */
export async function listAllJobs(): Promise<VacancyDetail[]> {
  const rows = await repo.allVacancies();
  return rows.map(toDetail);
}

export async function createVacancy(
  input: VacancyFormInput,
  actorId: number,
): Promise<number> {
  const now = new Date();
  const id = await repo.createVacancy({
    title: input.title,
    location: input.location ?? "",
    contract: input.contract ?? "",
    schedule_info: input.schedule_info ?? "",
    pay_info: input.pay_info ?? "",
    expected_hours_info: input.expected_hours_info ?? "",
    description: input.description ?? "",
    status: 1,
    created_at: now,
    updated_at: now,
  });
  await logActivity({
    actorId,
    model: "Vacancy",
    modelId: id,
    action: "created",
  });
  return id;
}

export async function updateVacancy(
  id: number,
  input: VacancyFormInput,
  actorId: number,
): Promise<boolean> {
  const existing = await repo.findVacancy(id);
  if (!existing) return false;
  const update = {
    title: input.title || existing.title,
    location: input.location ?? existing.location,
    contract: input.contract ?? existing.contract,
    schedule_info: input.schedule_info ?? existing.schedule_info,
    pay_info: input.pay_info ?? existing.pay_info,
    expected_hours_info:
      input.expected_hours_info ?? existing.expected_hours_info,
    description: input.description ?? existing.description,
    updated_at: new Date(),
  };
  await repo.updateVacancy(id, update);
  await logActivity({
    actorId,
    model: "Vacancy",
    modelId: id,
    action: "updated",
    changes: {
      fields: auditDiff(
        existing as unknown as Record<string, unknown>,
        update as Record<string, unknown>,
      ),
    },
  });
  return true;
}

export async function deleteVacancy(
  id: number,
  actorId: number,
): Promise<boolean> {
  const existing = await repo.findVacancy(id);
  if (!existing) return false;
  await repo.softDeleteVacancy(id, actorId);
  await logActivity({
    actorId,
    model: "Vacancy",
    modelId: id,
    action: "deleted",
  });
  return true;
}

/* ------------------------------- candidates ------------------------------ */

function toCandidateItem(
  r: NonNullable<Awaited<ReturnType<typeof repo.findCandidate>>>,
): CandidateListItem {
  return {
    id: r.id,
    name: r.name,
    email: r.email,
    phone: r.phone,
    position: r.position,
    job_id: r.job_id,
    resume: r.resume,
    resume_url: uploadUrl(r.resume),
    created_at: iso(r.created_at),
  };
}

export async function listCandidates(
  query: CandidateListQuery,
): Promise<PageResult<CandidateListItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const { rows, total } = await repo.listCandidates(
    { search: query.search, jobId: query.job_id },
    page,
    { sortBy: query.sortBy, sortDir: query.sortDir },
  );
  return pageResult(rows.map(toCandidateItem), total, page);
}

export async function getCandidate(
  id: number,
): Promise<CandidateDetail | null> {
  const r = await repo.findCandidate(id);
  if (!r) return null;
  const job = r.job_id ? await repo.findVacancy(r.job_id) : null;
  return {
    ...toCandidateItem(r),
    tell_us_about_experience: r.tell_us_about_experience,
    job_title: job?.title ?? null,
  };
}

export async function deleteCandidate(id: number): Promise<boolean> {
  const existing = await repo.findCandidate(id);
  if (!existing) return false;
  await repo.softDeleteCandidate(id);
  return true;
}

/**
 * Public job application (legacy `applyJob`): store the optional resume, create the candidate,
 * and email the hiring inbox. Returns the new candidate id. Never throws on email failure.
 */
export async function applyJob(
  input: ApplyJobInput,
  resume: Uploadable | null,
): Promise<number> {
  // Resume: prefer a freshly-uploaded file; else the pre-uploaded filename (mobile two-step).
  let resumePath: string | null = input.resume ?? null;
  if (resume) resumePath = (await saveUpload(resume, "resumes")).path;

  const now = new Date();
  const id = await repo.createCandidate({
    name: input.name,
    email: input.email,
    phone: input.phone ? normalizePhone(input.phone) : null,
    position: input.position,
    job_id: input.job_id ?? null,
    tell_us_about_experience: input.tell_us_about_experience ?? null,
    resume: resumePath,
    status: 1,
    created_at: now,
    updated_at: now,
  });

  // Notify the hiring inbox (legacy JobApplicationReceivedAdminEmail).
  try {
    const mail = jobApplicationEmail({
      name: input.name,
      email: input.email,
      phone: input.phone ? normalizePhone(input.phone) : null,
      position: input.position,
      experience: input.tell_us_about_experience ?? null,
      resumeUrl: resumePath
        ? `${env.NEXT_PUBLIC_APP_URL}${uploadUrl(resumePath) ?? ""}`
        : null,
    });
    for (const to of JOB_RECIPIENTS) {
      await sendMail({
        to,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
      });
    }
  } catch (err) {
    console.error("[vacancies] application email failed", err);
  }

  return id;
}

/** Resolve job titles for a set of job ids (candidate list hydration). */
export async function jobTitlesByIds(
  ids: number[],
): Promise<Map<number, string | null>> {
  const map = new Map<number, string | null>();
  for (const id of [...new Set(ids.filter(Boolean))]) {
    const job = await repo.findVacancy(id);
    map.set(id, job?.title ?? null);
  }
  return map;
}
