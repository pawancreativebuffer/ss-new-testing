import "server-only";

import { db } from "@/server/db";
/**
 * Data access for Questionnaires — `questions` + `question_options` + `questionnaires`
 * (responses) (CLAUDE.md §6). All three are soft-deleted. `questionnaires.options_ids` stores
 * a comma-separated list of selected option ids (Multiple Choice) or a single option id whose
 * `answer` holds the typed text (Input).
 */
import type { Prisma } from "@/generated/prisma/client";

import {
  resolveOrderBy,
  skipTake,
  type PageParams,
  type SortParams,
} from "./_shared";

/* --------------------------------- questions -------------------------------- */

export function listQuestions() {
  return db.questions.findMany({
    where: { deleted_at: null },
    orderBy: { id: "asc" },
  });
}

/** Paginated questions, optionally filtered by question text (list table search). */
export async function listQuestionsPaginated(
  search: string | undefined,
  page: PageParams,
  sort?: SortParams,
) {
  const where: Prisma.questionsWhereInput = {
    deleted_at: null,
    ...(search ? { question: { contains: search } } : {}),
  };
  const orderBy = resolveOrderBy<Prisma.questionsOrderByWithRelationInput>(
    sort,
    {
      question: (dir) => ({ question: dir }),
      input_type: (dir) => ({ input_type: dir }),
    },
    { id: "asc" },
  );
  const [rows, total] = await Promise.all([
    db.questions.findMany({
      where,
      orderBy,
      ...skipTake(page),
    }),
    db.questions.count({ where }),
  ]);
  return { rows, total };
}

export function findQuestion(id: number) {
  return db.questions.findFirst({
    where: { id: BigInt(id), deleted_at: null },
  });
}

export async function createQuestion(
  data: Prisma.questionsUncheckedCreateInput,
) {
  const row = await db.questions.create({ data, select: { id: true } });
  return Number(row.id);
}

export function updateQuestion(
  id: number,
  data: Prisma.questionsUncheckedUpdateInput,
) {
  return db.questions.update({ where: { id: BigInt(id) }, data });
}

export function softDeleteQuestion(id: number, actorId: number | null) {
  return db.questions.update({
    where: { id: BigInt(id) },
    data: {
      deleted_at: new Date(),
      deleted_by: actorId ? BigInt(actorId) : null,
    },
  });
}

/* ------------------------------ question options ---------------------------- */

/** Active options for a question (form/display). */
export function optionsForQuestion(questionId: number) {
  return db.question_options.findMany({
    where: { question_id: BigInt(questionId), deleted_at: null },
    orderBy: { id: "asc" },
  });
}

/** Active options for a set of questions, grouped by question id. */
export async function optionsForQuestions(
  questionIds: number[],
): Promise<Map<number, { id: number; answer: string | null }[]>> {
  const map = new Map<number, { id: number; answer: string | null }[]>();
  if (questionIds.length === 0) return map;
  const rows = await db.question_options.findMany({
    where: {
      question_id: { in: questionIds.map((n) => BigInt(n)) },
      deleted_at: null,
    },
    orderBy: { id: "asc" },
    select: { id: true, answer: true, question_id: true },
  });
  for (const r of rows) {
    const qid = Number(r.question_id);
    const list = map.get(qid) ?? [];
    list.push({ id: Number(r.id), answer: r.answer });
    map.set(qid, list);
  }
  return map;
}

/** Option `answer` text by id — used to resolve a response (ignores soft-delete for history). */
export async function optionAnswersByIds(
  ids: number[],
): Promise<Map<number, string | null>> {
  const map = new Map<number, string | null>();
  if (ids.length === 0) return map;
  const rows = await db.question_options.findMany({
    where: { id: { in: ids.map((n) => BigInt(n)) } },
    select: { id: true, answer: true },
  });
  for (const r of rows) map.set(Number(r.id), r.answer);
  return map;
}

export async function createOptions(
  questionId: number,
  userId: number,
  answers: string[],
) {
  const filled = answers.map((a) => a.trim()).filter((a) => a !== "");
  if (filled.length === 0) return;
  const now = new Date();
  await db.question_options.createMany({
    data: filled.map((answer) => ({
      question_id: BigInt(questionId),
      user_id: BigInt(userId),
      answer,
      created_at: now,
      updated_at: now,
    })),
  });
}

/** Soft-delete a question's active options (legacy re-creates options on edit). */
export function softDeleteOptions(questionId: number) {
  return db.question_options.updateMany({
    where: { question_id: BigInt(questionId), deleted_at: null },
    data: { deleted_at: new Date() },
  });
}

/** Create a single option to back an Input free-text answer; returns its id. */
export async function createAnswerOption(
  questionId: number,
  userId: number,
  answer: string,
): Promise<number> {
  const now = new Date();
  const row = await db.question_options.create({
    data: {
      question_id: BigInt(questionId),
      user_id: BigInt(userId),
      answer,
      created_at: now,
      updated_at: now,
    },
    select: { id: true },
  });
  return Number(row.id);
}

/* --------------------------------- responses -------------------------------- */

export async function createResponse(
  userId: number,
  questionId: number,
  optionsIds: string | null,
  /**
   * The child and the day, when the answers came with a drop-off.
   *
   * Left out everywhere else, which is every answer written before this
   * existed: those rows stay exactly as they were and are still read the old
   * way, by the person who gave them.
   */
  about?: {
    kidId?: number | null;
    date?: Date | null;
    attendanceId?: number | null;
  },
) {
  const now = new Date();
  await db.questionnaires.create({
    data: {
      user_id: BigInt(userId),
      question_id: BigInt(questionId),
      options_ids: optionsIds,
      ...(about?.kidId ? { kid_id: BigInt(about.kidId) } : {}),
      ...(about?.date ? { answer_date: about.date } : {}),
      ...(about?.attendanceId
        ? { attendance_id: BigInt(about.attendanceId) }
        : {}),
      created_at: now,
      updated_at: now,
    },
  });
}

/**
 * One child's answers for one day, newest first.
 *
 * The calendar asks this of a single day; the rows are whatever was given with
 * that morning's drop-off.
 */
export function responsesForKidDay(kidId: number, date: Date) {
  return db.questionnaires.findMany({
    where: { kid_id: BigInt(kidId), answer_date: date, deleted_at: null },
    orderBy: { id: "asc" },
  });
}

/** Marks a person's answers deleted — `responsesForUser` already skips marked rows. */
export function deleteResponsesForUser(userId: number) {
  return db.questionnaires.updateMany({
    where: { user_id: BigInt(userId), deleted_at: null },
    data: { deleted_at: new Date() },
  });
}

export function responsesForUser(userId: number) {
  return db.questionnaires.findMany({
    where: { user_id: BigInt(userId), deleted_at: null },
    orderBy: { id: "asc" },
  });
}

/** Distinct user ids that have responded (paginated) + their user rows. */
export async function listResponseUsers(
  search: string | undefined,
  page: PageParams,
  sort?: SortParams,
) {
  const grouped = await db.questionnaires.groupBy({
    by: ["user_id"],
    where: { deleted_at: null, user_id: { not: null } },
  });
  const userIds = grouped
    .map((g) => g.user_id)
    .filter((u): u is bigint => u != null);
  if (userIds.length === 0) return { rows: [], total: 0 };

  const where: Prisma.usersWhereInput = {
    id: { in: userIds },
    deleted_at: null,
    ...(search ? { name: { contains: search } } : {}),
  };
  const orderBy = resolveOrderBy<Prisma.usersOrderByWithRelationInput>(
    sort,
    { name: (dir) => ({ name: dir }) },
    { id: "desc" },
  );
  const [rows, total] = await Promise.all([
    db.users.findMany({
      where,
      select: { id: true, name: true, image: true },
      orderBy,
      ...skipTake(page),
    }),
    db.users.count({ where }),
  ]);
  return { rows, total };
}

export function findUser(id: number) {
  return db.users.findFirst({
    where: { id: BigInt(id) },
    select: { id: true, name: true, image: true },
  });
}
