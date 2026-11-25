import "server-only";

import { ROLE } from "@/config/constants";
/**
 * Questionnaires business logic — question CRUD (with Multiple Choice options), response
 * submission, and the response viewer. Reproduces the legacy `QuestionnaireController`
 * (web + API, CLAUDE.md §6): editing a Multiple Choice question re-creates its options; an
 * Input answer is stored by creating an option row holding the text and pointing
 * `questionnaires.options_ids` at that option id.
 */
import { uploadUrl } from "@/lib/format";
import { logActivity } from "@/server/audit";
import { auditDiff, namedChange } from "@/server/audit/diff";
import { ApiError } from "@/server/http";
import { can, kidScopeFor } from "@/server/rbac/access";
import { pageResult, type PageResult } from "@/server/repositories/_shared";
import * as repo from "@/server/repositories/questionnaires.repository";
import type { AuthUser } from "@/types";

import {
  mayListResponders,
  mayReadResponses,
  mayWriteResponses,
} from "../lib/response-access";
import type {
  QuestionStoreInput,
  QuestionUpdateInput,
  ResponseListQuery,
  StoreAnswersInput,
  UpdateUserAnswersInput,
} from "../schemas";
import {
  QUESTION_INPUT_TYPE,
  type QuestionItem,
  type ResponseUserItem,
  type UserAnswerItem,
} from "../types";

/* --------------------------------- questions -------------------------------- */

export async function listQuestions(): Promise<QuestionItem[]> {
  const questions = await repo.listQuestions();
  const optionsMap = await repo.optionsForQuestions(
    questions.map((q) => Number(q.id)),
  );
  return questions.map((q) => ({
    id: Number(q.id),
    question: q.question,
    input_type: q.input_type,
    status: q.status,
    options: optionsMap.get(Number(q.id)) ?? [],
  }));
}

/** Paginated questions for the list table (legacy `index`, with DataTable search). */
export async function listQuestionsPage(query: {
  page: number;
  pageSize: number;
  search?: string;
  sortBy?: string;
  sortDir?: "asc" | "desc";
}): Promise<PageResult<QuestionItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const { rows, total } = await repo.listQuestionsPaginated(
    query.search,
    page,
    {
      sortBy: query.sortBy,
      sortDir: query.sortDir,
    },
  );
  const optionsMap = await repo.optionsForQuestions(
    rows.map((q) => Number(q.id)),
  );
  const items = rows.map((q) => ({
    id: Number(q.id),
    question: q.question,
    input_type: q.input_type,
    status: q.status,
    options: optionsMap.get(Number(q.id)) ?? [],
  }));
  return pageResult(items, total, page);
}

export async function getQuestion(id: number): Promise<QuestionItem | null> {
  const q = await repo.findQuestion(id);
  if (!q) return null;
  const options = await repo.optionsForQuestion(id);
  return {
    id: Number(q.id),
    question: q.question,
    input_type: q.input_type,
    status: q.status,
    options: options.map((o) => ({ id: Number(o.id), answer: o.answer })),
  };
}

export async function createQuestion(
  input: QuestionStoreInput,
  actorId: number,
): Promise<number> {
  const now = new Date();
  const id = await repo.createQuestion({
    user_id: BigInt(actorId),
    question: input.question,
    input_type: input.input_type,
    created_at: now,
    updated_at: now,
  });
  if (input.input_type === QUESTION_INPUT_TYPE.MULTIPLE_CHOICE) {
    await repo.createOptions(id, actorId, input.options);
  }
  await logActivity({
    actorId,
    model: "Question",
    modelId: id,
    action: "created",
  });
  return id;
}

export async function updateQuestion(
  input: QuestionUpdateInput,
  actorId: number,
): Promise<boolean> {
  const existing = await repo.findQuestion(input.id);
  if (!existing) return false;
  await repo.updateQuestion(input.id, {
    question: input.question,
    input_type: input.input_type,
    updated_at: new Date(),
  });
  // Re-create options: Input drops them; Multiple Choice replaces them.
  await repo.softDeleteOptions(input.id);
  if (input.input_type === QUESTION_INPUT_TYPE.MULTIPLE_CHOICE) {
    await repo.createOptions(input.id, actorId, input.options);
  }
  const fields = auditDiff(existing as unknown as Record<string, unknown>, {
    question: input.question,
    input_type: input.input_type,
  });
  if (input.input_type === QUESTION_INPUT_TYPE.MULTIPLE_CHOICE)
    fields.push(namedChange("options", "Answer options"));
  await logActivity({
    actorId,
    model: "Question",
    modelId: input.id,
    action: "updated",
    changes: { fields },
  });
  return true;
}

export async function deleteQuestion(
  id: number,
  actorId: number,
): Promise<boolean> {
  const existing = await repo.findQuestion(id);
  if (!existing) return false;
  await repo.softDeleteQuestion(id, actorId);
  await logActivity({
    actorId,
    model: "Question",
    modelId: id,
    action: "deleted",
  });
  return true;
}

/* --------------------------------- responses -------------------------------- */

/**
 * Whether a written role reads families' answers: Admin on Questionnaire, and
 * reaching every student — the answers are the whole school's families', not a
 * room's.
 */
async function readsEveryAnswer(user: AuthUser): Promise<boolean> {
  return (
    user.role === ROLE.CUSTOM &&
    (await can(user, "questionnaire", "admin")) &&
    (await kidScopeFor(user, "questionnaire")) === undefined
  );
}

/**
 * Who has answered the screening at all.
 *
 * The office's sheet — it is the door onto every family's answers, so it took
 * no reader and listed the school to anybody with a token. Anyone else is shown
 * an empty sheet rather than a refusal: there is nothing here that is theirs.
 */
export async function listResponseUsers(
  query: ResponseListQuery,
  user: AuthUser,
): Promise<PageResult<ResponseUserItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  if (!mayListResponders(user.role) && !(await readsEveryAnswer(user))) {
    return pageResult([], 0, page);
  }
  const { rows, total } = await repo.listResponseUsers(query.search, page, {
    sortBy: query.sortBy,
    sortDir: query.sortDir,
  });
  const items = rows.map((u) => ({
    id: Number(u.id),
    name: u.name,
    image_url: uploadUrl(u.image),
  }));
  return pageResult(items, total, page);
}

/** A user's answers, with options resolved (legacy `userAnswers`). */
export async function getUserAnswers(
  userId: number,
): Promise<{ user: ResponseUserItem; answers: UserAnswerItem[] } | null> {
  const user = await repo.findUser(userId);
  if (!user) return null;

  const responses = await repo.responsesForUser(userId);
  const questionIds = responses
    .map((r) => (r.question_id != null ? Number(r.question_id) : null))
    .filter((n): n is number => n != null);
  const questions = await Promise.all(
    questionIds.map((id) => repo.findQuestion(id)),
  );
  const questionById = new Map(
    questions.filter(Boolean).map((q) => [Number(q!.id), q!]),
  );

  // Resolve every referenced option id once.
  const allOptionIds = responses.flatMap((r) =>
    (r.options_ids ?? "")
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0),
  );
  const optionAnswers = await repo.optionAnswersByIds([
    ...new Set(allOptionIds),
  ]);

  const answers: UserAnswerItem[] = responses.map((r) => {
    const q =
      r.question_id != null
        ? questionById.get(Number(r.question_id))
        : undefined;
    const optIds = (r.options_ids ?? "")
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0);
    const isInput = q?.input_type === QUESTION_INPUT_TYPE.INPUT;
    return {
      question_id: r.question_id != null ? Number(r.question_id) : 0,
      question: q?.question ?? null,
      input_type: q?.input_type ?? null,
      selected_options: isInput
        ? []
        : optIds.map((id) => optionAnswers.get(id) ?? "").filter(Boolean),
      text_answer: isInput
        ? (optionAnswers.get(optIds[0] ?? -1) ?? null)
        : null,
    };
  });

  return {
    user: {
      id: Number(user.id),
      name: user.name,
      image_url: uploadUrl(user.image),
    },
    answers,
  };
}

/** Persist a set of answers for a user (legacy `storeQuestionnaireAns` / `updateUserQuestions`). */
async function persistAnswers(
  userId: number,
  actorId: number,
  answers: {
    question_id: number;
    options_ids?: string[];
    answer?: string | null;
  }[],
  /** The child and the day, when the answers came with a drop-off. */
  about?: {
    kidId?: number | null;
    date?: Date | null;
    attendanceId?: number | null;
  },
) {
  for (const a of answers) {
    let optionsString: string | null = null;
    if (a.options_ids && a.options_ids.length > 0) {
      optionsString = a.options_ids.join(",");
    }
    if (a.answer != null && a.answer !== "") {
      const optionId = await repo.createAnswerOption(
        a.question_id,
        actorId,
        a.answer,
      );
      optionsString = String(optionId);
    }
    await repo.createResponse(userId, a.question_id, optionsString, about);
  }
}

export async function storeAnswers(
  input: StoreAnswersInput,
  userId: number,
): Promise<void> {
  await persistAnswers(userId, userId, input.data);
}

/**
 * The morning's answers, filed against the child and the day.
 *
 * Called by the drop-off itself, which is the only moment that knows all three
 * things: who answered, who they answered about, and which day it was.
 */
export async function storeDayAnswers(
  parentUserId: number,
  about: { kidId: number; date: Date; attendanceId: number | null },
  answers: {
    question_id: number;
    options_ids?: string[];
    answer?: string | null;
  }[],
): Promise<void> {
  await persistAnswers(parentUserId, parentUserId, answers, about);
}

/**
 * Replace a person's answers with the ones sent.
 *
 * Whose answers they are comes out of the request body, and this write deletes
 * what is on file before it writes — so a token and somebody else's user id
 * replaced that family's morning screening with words they never gave, with the
 * caller's own id recorded beside them. The actor was passed in and never
 * compared to the subject; it is compared now.
 */
export async function updateUserAnswers(
  input: UpdateUserAnswersInput,
  actor: AuthUser,
): Promise<void> {
  const subjectUserId = input.data.user_id;
  if (!mayWriteResponses(actor, subjectUserId)) {
    throw new ApiError(
      "These answers can only be changed by the person who gave them or by the school office.",
      403,
    );
  }
  await repo.deleteResponsesForUser(subjectUserId);
  await persistAnswers(subjectUserId, actor.id, input.data.answers);
}

/**
 * Questions + this user's selection flags (legacy API `getUserQuestionList`).
 *
 * A bare user id in the path and nothing else, so walking the ids read the
 * morning's health screening for every family in the school. The answers are
 * the family's and the office's; the questions themselves are open to everybody
 * through `questions-list`, which is the part a client actually needs.
 */
export async function getUserQuestionList(userId: number, user: AuthUser) {
  if (!mayReadResponses(user, userId)) {
    throw new ApiError(
      "These answers are open to the person who gave them and to the school office only.",
      403,
    );
  }
  const responses = await repo.responsesForUser(userId);
  const result: {
    question: {
      id: number;
      question: string | null;
      input_type: string | null;
    } | null;
    options: { id: number; answer: string | null; is_selected: boolean }[];
  }[] = [];
  for (const r of responses) {
    if (r.question_id == null) continue;
    const qid = Number(r.question_id);
    const q = await repo.findQuestion(qid);
    const selected = new Set(
      (r.options_ids ?? "")
        .split(",")
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n)),
    );
    const options = await repo.optionsForQuestion(qid);
    result.push({
      question: q
        ? { id: Number(q.id), question: q.question, input_type: q.input_type }
        : null,
      options: options.map((o) => ({
        id: Number(o.id),
        answer: o.answer,
        is_selected: selected.has(Number(o.id)),
      })),
    });
  }
  return result;
}
