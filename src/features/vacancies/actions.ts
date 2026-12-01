"use server";

/**
 * Server actions for Vacancies (jobs) + Candidates. Portal CRUD authenticates via the session
 * cookie (school-portal roles); the public job-application action (`applyJobAction`) is
 * unauthenticated (the storefront apply form).
 */
import { revalidatePath } from "next/cache";

import { ROUTES } from "@/config/routes";
import { officeUser, staffUser } from "@/server/rbac/guards";
import type { PageResult } from "@/server/repositories/_shared";
import type { AccessLevel } from "@/features/roles/modules";
import type { AuthUser } from "@/types";

import {
  applyJobSchema,
  candidateListQuerySchema,
  vacancyFormSchema,
  vacancyListQuerySchema,
} from "./schemas";
import {
  applyJob,
  createVacancy,
  deleteCandidate,
  deleteVacancy,
  listCandidates,
  listVacancies,
  updateVacancy,
} from "./services/vacancies.service";
import type { CandidateListItem, VacancyListItem } from "./types";

type ActionResult =
  | { ok: true; id?: number }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

/** Staff — or a written role with Read on Jobs & candidates. */
async function requireSchoolUser(): Promise<AuthUser | null> {
  return staffUser("jobs", "read");
}

/**
 * Hiring is the office's.
 *
 * A job post is published on the public careers page, and a candidate row
 * holds somebody's name, phone, email and CV — people who applied to the
 * school, not people the school teaches. Both Jobs List and Candidate List sit
 * behind the office in the sidebar and `/jobs` and `/candidates` are
 * office-only in `src/proxy.ts`; these actions were the way round it.
 */
async function requireOfficeUser(
  needed: AccessLevel = "write",
): Promise<AuthUser | null> {
  /* The office — or a written role with `needed` on Jobs & candidates: Read
     to look at who applied, Write to post and remove. */
  return officeUser("jobs", needed);
}

/** What a teacher is told when they reach for hiring. */
const OFFICE_ONLY = "Only the office can manage jobs and applicants.";

function fieldErrorsFrom(
  issues: readonly { path: PropertyKey[]; message: string }[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of issues) {
    const key = i.path.map(String).join(".");
    if (key && !out[key]) out[key] = i.message;
  }
  return out;
}

/* ------------------------------- vacancies ------------------------------- */

export async function listVacanciesAction(
  input: unknown,
): Promise<PageResult<VacancyListItem>> {
  const user = await requireSchoolUser();
  if (!user)
    return { items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 };
  return listVacancies(vacancyListQuerySchema.parse(input ?? {}));
}

export async function saveVacancyAction(
  id: number | null,
  input: unknown,
): Promise<ActionResult> {
  /* Editing a job is Write on Jobs; posting a new one is Admin. */
  const user = await requireOfficeUser(id ? "write" : "admin");
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const parsed = vacancyFormSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }
  if (id) {
    const ok = await updateVacancy(id, parsed.data, user.id);
    if (!ok)
      return {
        ok: false,
        error: "We could not find that job. It may have been removed.",
      };
    revalidatePath(ROUTES.schoolAdmin.jobs);
    revalidatePath(ROUTES.schoolAdmin.jobDetail(id));
    return { ok: true, id };
  }
  const newId = await createVacancy(parsed.data, user.id);
  revalidatePath(ROUTES.schoolAdmin.jobs);
  return { ok: true, id: newId };
}

export async function deleteVacancyAction(id: number): Promise<ActionResult> {
  const user = await requireOfficeUser("admin");
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const ok = await deleteVacancy(id, user.id);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that job. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.jobs);
  return { ok: true };
}

/* ------------------------------- candidates ------------------------------ */

export async function listCandidatesAction(
  input: unknown,
): Promise<PageResult<CandidateListItem>> {
  const user = await requireOfficeUser("read");
  if (!user)
    return { items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 };
  return listCandidates(candidateListQuerySchema.parse(input ?? {}));
}

export async function deleteCandidateAction(id: number): Promise<ActionResult> {
  const user = await requireOfficeUser("admin");
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const ok = await deleteCandidate(id);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that candidate. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.candidates);
  return { ok: true };
}

/* ------------------------------ public apply ----------------------------- */

/** Public job application (no auth) — the storefront apply form posts FormData here. */
export async function applyJobAction(
  formData: FormData,
): Promise<ActionResult> {
  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("payload") ?? "{}"));
  } catch {
    return {
      ok: false,
      error: "We could not read what was sent. Please try again.",
    };
  }
  const parsed = applyJobSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
    };
  }
  /*
   * The CV, under the name the form actually sends it by.
   *
   * This read a `resume` file out of the form, and the form has not sent one
   * for as long as it has uploaded straight to S3: it puts the key it was
   * given under `resume_key`, the way every other upload in this app does.
   * Nothing read that, and `payload.resume` — the pre-uploaded path the phone
   * app sends — was empty too, so every application made through the careers
   * page uploaded a résumé to the bucket and then recorded the candidate
   * without one. The file was there; nobody could ever find it.
   *
   * A file posted directly is still accepted, because the phone app's
   * two-step flow and older clients may send one.
   */
  const key = formData.get("resume_key");
  if (typeof key === "string" && key.trim()) {
    parsed.data.resume = key.trim();
  }
  const file = formData.get("resume");
  const resume = file instanceof File && file.size > 0 ? file : null;
  const id = await applyJob(parsed.data, resume);
  return { ok: true, id };
}
