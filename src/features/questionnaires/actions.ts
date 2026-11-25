"use server";

/**
 * Server actions for the Questionnaires feature (web UI). Authenticates via the session cookie
 * and enforces the school-portal roles, then delegates to the service. Mirrors the legacy
 * `schoolManagement\QuestionnaireController` (CLAUDE.md §6).
 */
import { revalidatePath } from "next/cache";

import { ROLE } from "@/config/constants";
import { ROUTES } from "@/config/routes";
import { kidScopeFor } from "@/server/rbac/access";
import { officeUser, staffUser } from "@/server/rbac/guards";
import type { PageResult } from "@/server/repositories/_shared";
import type { AuthUser } from "@/types";

import {
  questionListQuerySchema,
  questionStoreSchema,
  questionUpdateSchema,
  responseListQuerySchema,
} from "./schemas";
import {
  createQuestion,
  deleteQuestion,
  getUserAnswers,
  listQuestions,
  listQuestionsPage,
  listResponseUsers,
  updateQuestion,
} from "./services/questionnaires.service";
import type { QuestionItem, ResponseUserItem, UserAnswerItem } from "./types";

type ActionResult =
  | { ok: true; id?: number }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

/** Staff — or a written role with Read on Questionnaire. */
async function requireSchoolUser(): Promise<AuthUser | null> {
  return staffUser("questionnaire", "read");
}

/**
 * Writing a question is the office's.
 *
 * Reading is everyone's — the questions are asked of a parent at the gate — but
 * what is asked, and of whom, is set by the school. Every one of these actions
 * accepted any portal role, teachers included: the link is hidden from them in
 * the sidebar, which is not the same as being refused. The app's own endpoints
 * have always been admin-only; this is the same rule on this side.
 */
/**
 * The office — or a written role with Admin on Questionnaire, which writes the
 * questions. Reading families' answers also needs every student; the service
 * asks that.
 */
async function requireOfficeUser(): Promise<AuthUser | null> {
  return officeUser("questionnaire", "admin");
}

/** The word a refusal uses, whether it is a lost session or the wrong role. */
const OFFICE_ONLY = "Only the school office can change the questionnaire.";

function fieldErrorsFrom(
  fieldErrors: Record<string, string[]>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(fieldErrors)) if (v[0]) out[k] = v[0];
  return out;
}

export async function listQuestionsAction(): Promise<QuestionItem[]> {
  const user = await requireSchoolUser();
  if (!user) return [];
  return listQuestions();
}

export async function listQuestionsPageAction(
  input: unknown,
): Promise<PageResult<QuestionItem>> {
  const user = await requireSchoolUser();
  if (!user)
    return { items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 };
  const query = questionListQuerySchema.parse(input ?? {});
  return listQuestionsPage(query);
}

export async function createQuestionAction(
  input: unknown,
): Promise<ActionResult> {
  const user = await requireOfficeUser();
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const parsed = questionStoreSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(
        parsed.error.flatten().fieldErrors as Record<string, string[]>,
      ),
    };
  }
  const id = await createQuestion(parsed.data, user.id);
  revalidatePath(ROUTES.schoolAdmin.questionnaire);
  return { ok: true, id };
}

export async function updateQuestionAction(
  input: unknown,
): Promise<ActionResult> {
  const user = await requireOfficeUser();
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const parsed = questionUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the highlighted fields.",
      fieldErrors: fieldErrorsFrom(
        parsed.error.flatten().fieldErrors as Record<string, string[]>,
      ),
    };
  }
  const ok = await updateQuestion(parsed.data, user.id);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that question. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.questionnaire);
  return { ok: true, id: parsed.data.id };
}

export async function deleteQuestionAction(id: number): Promise<ActionResult> {
  const user = await requireOfficeUser();
  if (!user) return { ok: false, error: OFFICE_ONLY };
  const ok = await deleteQuestion(id, user.id);
  if (!ok)
    return {
      ok: false,
      error: "We could not find that question. It may have been removed.",
    };
  revalidatePath(ROUTES.schoolAdmin.questionnaire);
  return { ok: true };
}

/*
 * The answers are the office's to read, not the portal's.
 *
 * What the school asks is already office-only here; what a family answered is
 * the more private half of the same screen — whether a child slept, whether
 * they have a temperature — and these two asked only for a portal role, which
 * is any teacher in the school.
 */
export async function listResponseUsersAction(
  input: unknown,
): Promise<PageResult<ResponseUserItem>> {
  const user = await requireOfficeUser();
  if (!user)
    return { items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 };
  const query = responseListQuerySchema.parse(input ?? {});
  return listResponseUsers(query, user);
}

export async function getUserAnswersAction(
  userId: number,
): Promise<{ user: ResponseUserItem; answers: UserAnswerItem[] } | null> {
  const user = await requireOfficeUser();
  if (!user) return null;
  /* One family's answers: a written role reads them only with every student
     in reach, as the list of who answered asks. */
  if (
    user.role === ROLE.CUSTOM &&
    (await kidScopeFor(user, "questionnaire")) !== undefined
  ) {
    return null;
  }
  return getUserAnswers(userId);
}
