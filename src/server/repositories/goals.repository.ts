import "server-only";

/**
 * Data access for the goal engine — `goal_templates` + `goal_template_items` +
 * `student_goals` + `goal_entries` + `goal_prompt_levels`.
 *
 * Deliberately separate from the legacy `skills` / `tasks` / `kids_assessments`
 * tables, which the old portal and the old phone app still write to.
 *
 * Two things shape everything here:
 *
 * - A template is *versioned*. Items belong to a template **and a version**, and
 *   an assignment is pinned to the version it was made against, so editing a
 *   template next term cannot rewrite what a child did last term.
 * - Nothing weekly is stored. A week is a span of dates over the entries that
 *   exist, so periods are read, never written.
 */
import { db } from "@/server/db";

import { notDeleted, type PageParams, type SortParams } from "./_shared";

const live = { deleted_at: null } as const;

/* -------------------------------- templates -------------------------------- */

export interface TemplateWrite {
  name: string;
  goal_type: string;
  /** Every child has this goal — nobody assigns it (IXL). */
  is_fixed: number;
  statement_template: string | null;
  target_default: number | null;
  unit: string | null;
  frequency: string;
  mastery_threshold: number;
  /** Latest recorded days that must each reach the threshold; 0 = the average. */
  mastery_days: number;
  status: number;
}

export interface ItemWrite {
  /** Set when the item already exists — it is updated, never replaced. */
  id?: number | null;
  title: string;
  input_type: string;
  attempts: number;
  extra_fields: unknown;
  sort_order: number;
}

export async function listTemplates(
  filters: { search?: string; status?: number },
  page: PageParams,
  sort: SortParams,
) {
  /*
   * A fixed goal is not part of setup.
   *
   * IXL is on every child's sheet by the school's own arrangement — there is
   * nothing to hand out and nothing to decide about it — so it is left out of
   * the list an office reads and edits. The goal itself stays exactly where it
   * is: every weekly sheet is still built from it.
   */
  const where = {
    ...notDeleted,
    is_fixed: 0,
    ...(filters.status !== undefined ? { status: filters.status } : {}),
    ...(filters.search ? { name: { contains: filters.search } } : {}),
  };
  const [rows, total] = await Promise.all([
    db.goal_templates.findMany({
      where,
      orderBy: { [sort.sortBy ?? "id"]: sort.sortDir ?? "desc" },
      skip: (page.page - 1) * page.pageSize,
      take: page.pageSize,
    }),
    db.goal_templates.count({ where }),
  ]);
  return { rows, total };
}

export function findTemplate(id: number) {
  return db.goal_templates.findFirst({ where: { id: BigInt(id), ...live } });
}

/**
 * The template an assigned goal was made from, removed or not.
 *
 * A goal already given to a child keeps its name, its sentence and its items
 * for as long as the child's record exists. Read through `findTemplate`, a
 * template removed in setup left every sheet it was on headed "Goal" with no
 * items — the record was still there, but nothing could read it.
 */
export function templateOfGoal(id: number) {
  return db.goal_templates.findFirst({ where: { id: BigInt(id) } });
}

/** The children some assigned goals belong to — for the access log. */
export async function kidIdsForGoals(ids: number[]): Promise<number[]> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return [];
  const rows = await db.student_goals.findMany({
    where: { id: { in: unique.map((id) => BigInt(id)) } },
    select: { kid_id: true },
  });
  return [...new Set(rows.map((row) => Number(row.kid_id)))];
}

/** How many live assigned goals were made from a template. */
export function liveGoalCountForTemplate(id: number) {
  return db.student_goals.count({
    where: { template_id: BigInt(id), ...live },
  });
}

/**
 * The items a template asks for now.
 *
 * An item is a row that lives on, not a copy per version: the school's own
 * sheet gains a column when a child moves on to matching notes and keeps the
 * three identification columns that came before it. Retiring an item hides it
 * from tomorrow's sheet; everything already recorded against it still reads.
 */
export function templateItems(templateId: number) {
  return db.goal_template_items.findMany({
    where: { template_id: BigInt(templateId), ...live },
    orderBy: [{ sort_order: "asc" }, { id: "asc" }],
  });
}

/** Items for several templates at once — the assignment lists. */
export async function itemsForTemplates(templateIds: number[]) {
  const unique = [...new Set(templateIds)];
  if (unique.length === 0) return [];
  return db.goal_template_items.findMany({
    where: { template_id: { in: unique.map((id) => BigInt(id)) }, ...live },
    orderBy: [{ sort_order: "asc" }, { id: "asc" }],
  });
}

/**
 * Items by id, retired ones included.
 *
 * The report reaches for this: a quarter that was worked in a column the school
 * has since dropped still has to print that column, or last year's average
 * would silently change.
 */
export async function itemsByIds(ids: number[]) {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return [];
  return db.goal_template_items.findMany({
    where: { id: { in: unique.map((id) => BigInt(id)) } },
    orderBy: [{ sort_order: "asc" }, { id: "asc" }],
  });
}

export async function createTemplate(
  data: TemplateWrite,
  items: ItemWrite[],
  actorId: number | null,
): Promise<number> {
  const now = new Date();
  const template = await db.goal_templates.create({
    data: {
      ...data,
      version: 1,
      created_by: actorId === null ? null : BigInt(actorId),
      created_at: now,
      updated_at: now,
    },
  });
  await writeItems(Number(template.id), 1, items);
  return Number(template.id);
}

/**
 * Saves a template, bumping its version when the items change.
 *
 * Renaming a template or fixing its wording leaves the version alone — nothing
 * about what a teacher records has moved. Changing the items is a different
 * thing to record, so it becomes a new version and old assignments stay on the
 * one they were made against.
 */
export async function updateTemplate(
  id: number,
  data: TemplateWrite,
  items: ItemWrite[] | null,
  actorId: number | null,
): Promise<number> {
  const current = await findTemplate(id);
  if (!current) return 0;

  const version = items ? current.version + 1 : current.version;
  await db.goal_templates.update({
    where: { id: BigInt(id) },
    data: {
      ...data,
      version,
      updated_by: actorId === null ? null : BigInt(actorId),
      updated_at: new Date(),
    },
  });
  if (items) await writeItems(id, version, items);
  return version;
}

/**
 * Brings a template's items into line with what was just written.
 *
 * The ones that were kept are updated in place — same row, same id — so every
 * entry recorded against them still points somewhere. Ones that were taken off
 * the form are retired rather than deleted, and new ones are added. This is
 * what lets a goal grow a column in March without losing what September's
 * columns said.
 */
async function writeItems(
  templateId: number,
  version: number,
  items: ItemWrite[],
) {
  const now = new Date();
  const existing = await db.goal_template_items.findMany({
    where: { template_id: BigInt(templateId), ...live },
  });
  const kept = new Set(
    items
      .map((item) => item.id)
      .filter((id): id is number => typeof id === "number"),
  );

  const retired = existing
    .filter((row) => !kept.has(Number(row.id)))
    .map((row) => row.id);
  if (retired.length > 0) {
    await db.goal_template_items.updateMany({
      where: { id: { in: retired } },
      data: { deleted_at: now, updated_at: now },
    });
  }

  for (const [index, item] of items.entries()) {
    const data = {
      title: item.title,
      input_type: item.input_type,
      attempts: item.attempts,
      extra_fields: item.extra_fields ?? undefined,
      sort_order: item.sort_order || index,
      template_version: version,
      updated_at: now,
    };
    if (item.id && kept.has(item.id)) {
      await db.goal_template_items.updateMany({
        where: { id: BigInt(item.id), template_id: BigInt(templateId) },
        data,
      });
    } else {
      await db.goal_template_items.create({
        data: {
          template_id: BigInt(templateId),
          created_at: now,
          ...data,
        },
      });
    }
  }
}

export async function setTemplateStatus(
  id: number,
  status: number,
  actorId: number | null,
): Promise<boolean> {
  const existing = await findTemplate(id);
  if (!existing) return false;
  await db.goal_templates.update({
    where: { id: BigInt(id) },
    data: {
      status,
      updated_by: actorId === null ? null : BigInt(actorId),
      updated_at: new Date(),
    },
  });
  return true;
}

/**
 * A template is put away rather than deleted.
 *
 * Assignments point at it by id and read their items from its versions; hard
 * deleting one would leave a child's history with nothing to explain it.
 */
export async function softDeleteTemplate(
  id: number,
  actorId: number | null,
): Promise<boolean> {
  const existing = await findTemplate(id);
  if (!existing) return false;
  await db.goal_templates.update({
    where: { id: BigInt(id) },
    data: {
      deleted_at: new Date(),
      deleted_by: actorId === null ? null : BigInt(actorId),
    },
  });
  return true;
}

/* ------------------------------ student goals ------------------------------ */

export interface StudentGoalWrite {
  kid_id: number;
  /** The assessment this goal was given under. */
  group_id?: number | null;
  template_id: number;
  template_version: number;
  target: number | null;
  unit: string | null;
  start_date: Date;
  due_date: Date | null;
  statement_override: string | null;
}

/** The goals every child has, whether anybody assigned them or not. */
export function fixedTemplates() {
  return db.goal_templates.findMany({
    where: { is_fixed: 1, status: 1, ...live },
    orderBy: { id: "asc" },
  });
}

/** The assignments a child already has for the given templates. */
export async function studentGoalsForTemplates(
  kidId: number,
  templateIds: number[],
) {
  if (templateIds.length === 0) return [];
  return db.student_goals.findMany({
    where: {
      kid_id: BigInt(kidId),
      template_id: { in: templateIds.map((id) => BigInt(id)) },
      ...live,
    },
  });
}

export async function createStudentGoal(
  data: StudentGoalWrite,
  actorId: number | null,
): Promise<number> {
  const now = new Date();
  const row = await db.student_goals.create({
    data: {
      kid_id: BigInt(data.kid_id),
      group_id: data.group_id ? BigInt(data.group_id) : null,
      template_id: BigInt(data.template_id),
      template_version: data.template_version,
      target: data.target,
      unit: data.unit,
      start_date: data.start_date,
      due_date: data.due_date,
      statement_override: data.statement_override,
      status: 1,
      assigned_by: actorId === null ? null : BigInt(actorId),
      created_at: now,
      updated_at: now,
    },
  });
  return Number(row.id);
}

export function findStudentGoal(id: number) {
  return db.student_goals.findFirst({ where: { id: BigInt(id), ...live } });
}

export function studentGoals(kidId: number, status?: number) {
  return db.student_goals.findMany({
    where: {
      kid_id: BigInt(kidId),
      ...live,
      ...(status !== undefined ? { status } : {}),
    },
    orderBy: { id: "desc" },
  });
}

/* ------------------------------- assessments ------------------------------- */

/**
 * An assessment — the goals a child was given together, under one title.
 *
 * The list a school reads is of these, not of single goals: seven goals handed
 * out in one meeting are one piece of work, and seven rows saying so separately
 * is noise.
 */
export async function createGoalGroup(
  data: {
    kid_id: number;
    title: string;
    year_id: number | null;
    quarter_id: number | null;
    /** The last quarter it runs to, when it spans more than one. */
    end_quarter_id?: number | null;
  },
  actorId: number | null,
): Promise<number> {
  const now = new Date();
  const row = await db.student_goal_groups.create({
    data: {
      kid_id: BigInt(data.kid_id),
      title: data.title,
      year_id: data.year_id ? BigInt(data.year_id) : null,
      quarter_id: data.quarter_id ? BigInt(data.quarter_id) : null,
      end_quarter_id: data.end_quarter_id ? BigInt(data.end_quarter_id) : null,
      status: 1,
      created_by: actorId === null ? null : BigInt(actorId),
      created_at: now,
      updated_at: now,
    },
  });
  return Number(row.id);
}

export function findGoalGroup(id: number) {
  return db.student_goal_groups.findFirst({
    where: { id: BigInt(id), ...live },
  });
}

export async function listGoalGroups(
  filters: {
    kidId?: number;
    kidIds?: number[];
    status?: number;
    search?: string;
  },
  page: PageParams,
) {
  const base = {
    ...live,
    ...(filters.kidId ? { kid_id: BigInt(filters.kidId) } : {}),
    ...(filters.kidIds
      ? { kid_id: { in: filters.kidIds.map((id) => BigInt(id)) } }
      : {}),
    ...(filters.status !== undefined ? { status: filters.status } : {}),
  };

  /*
   * A search finds an assessment by what it is called, by the child it is
   * for, or by the quarter it belongs to — the three things the list shows.
   *
   * It used to be answered on the phone, over the rows already loaded, because
   * this took no search at all: an assessment further down the list could not
   * be found by name, however exactly it was typed. Asked here it covers the
   * whole list, and it is still narrowed by everything above — a teacher
   * searching sees only their own rooms' children.
   */
  const search = filters.search?.trim();
  const where = search
    ? {
        AND: [
          base,
          {
            OR: [
              { title: { contains: search } },
              {
                kid_id: {
                  in: (
                    await db.kids.findMany({
                      where: { ...live, name: { contains: search } },
                      select: { id: true },
                    })
                  ).map((kid) => kid.id),
                },
              },
              {
                quarter_id: {
                  in: (
                    await db.goal_quarters.findMany({
                      where: { ...live, name: { contains: search } },
                      select: { id: true },
                    })
                  ).map((quarter) => quarter.id),
                },
              },
            ],
          },
        ],
      }
    : base;
  const [rows, total] = await Promise.all([
    db.student_goal_groups.findMany({
      where,
      orderBy: { id: "desc" },
      skip: (page.page - 1) * page.pageSize,
      take: page.pageSize,
    }),
    db.student_goal_groups.count({ where }),
  ]);
  return { rows, total };
}

/** The goals under one or more assessments. */
/**
 * The active assessments written for a quarter — or for its whole year — for
 * the weekly roster. `kidIds` is the reader's scope; undefined is everybody.
 */
export async function activeGroupsForQuarter(
  quarter: { start_date: Date; end_date: Date },
  kidIds?: number[],
) {
  /* By the dates its goals run: a semester assessment belongs to each of its
     quarters, a whole-year one to all four. */
  const running = await db.student_goals.findMany({
    where: {
      ...live,
      status: 1,
      group_id: { not: null },
      start_date: { lte: quarter.end_date },
      OR: [{ due_date: null }, { due_date: { gte: quarter.start_date } }],
      ...(kidIds ? { kid_id: { in: kidIds.map((id) => BigInt(id)) } } : {}),
    },
    select: { group_id: true },
    distinct: ["group_id"],
  });
  const ids = running
    .map((row) => row.group_id)
    .filter((id): id is bigint => id !== null);
  if (ids.length === 0) return [];
  return db.student_goal_groups.findMany({
    where: { ...live, status: 1, id: { in: ids } },
    orderBy: { id: "asc" },
  });
}

export async function goalsInGroups(groupIds: number[]) {
  if (groupIds.length === 0) return [];
  return db.student_goals.findMany({
    where: {
      group_id: { in: groupIds.map((id) => BigInt(id)) },
      ...live,
    },
    orderBy: { id: "asc" },
  });
}

export async function updateGoalGroup(
  id: number,
  data: { title?: string; status?: number },
): Promise<void> {
  await db.student_goal_groups.update({
    where: { id: BigInt(id) },
    data: { ...data, updated_at: new Date() },
  });
}

/** Puts an assessment away, and every goal under it with it. */
export async function softDeleteGoalGroup(
  id: number,
  actorId: number | null,
): Promise<boolean> {
  const now = new Date();
  const group = await findGoalGroup(id);
  if (!group) return false;
  await db.$transaction(async (tx) => {
    /* What was recorded against its goals goes with them, marked the same
       moment — nothing is erased, so it can be found again by that time. */
    const goals = await tx.student_goals.findMany({
      where: { group_id: BigInt(id), deleted_at: null },
      select: { id: true },
    });
    if (goals.length > 0) {
      await tx.goal_entries.updateMany({
        where: {
          student_goal_id: { in: goals.map((goal) => goal.id) },
          deleted_at: null,
        },
        data: { deleted_at: now },
      });
    }
    await tx.student_goals.updateMany({
      where: { group_id: BigInt(id), deleted_at: null },
      data: {
        deleted_at: now,
        deleted_by: actorId === null ? null : BigInt(actorId),
      },
    });
    await tx.student_goal_groups.update({
      where: { id: BigInt(id) },
      data: {
        deleted_at: now,
        status: 0,
      },
    });
  });
  return true;
}

/** Every goal in the school, for the assessment list — newest first. */
export async function listStudentGoals(
  filters: {
    kidId?: number;
    groupId?: number;
    status?: number;
    kidIds?: number[];
  },
  page: PageParams,
) {
  const where = {
    ...live,
    ...(filters.kidId ? { kid_id: BigInt(filters.kidId) } : {}),
    ...(filters.groupId ? { group_id: BigInt(filters.groupId) } : {}),
    ...(filters.kidIds
      ? { kid_id: { in: filters.kidIds.map((id) => BigInt(id)) } }
      : {}),
    ...(filters.status !== undefined ? { status: filters.status } : {}),
  };
  const [rows, total] = await Promise.all([
    db.student_goals.findMany({
      where,
      orderBy: { id: "desc" },
      skip: (page.page - 1) * page.pageSize,
      take: page.pageSize,
    }),
    db.student_goals.count({ where }),
  ]);
  return { rows, total };
}

export async function updateStudentGoal(
  id: number,
  data: Partial<{
    target: number | null;
    due_date: Date | null;
    statement_override: string | null;
    status: number;
  }>,
): Promise<void> {
  await db.student_goals.update({
    where: { id: BigInt(id) },
    data: { ...data, updated_at: new Date() },
  });
}

export async function softDeleteStudentGoal(
  id: number,
  actorId: number | null,
): Promise<boolean> {
  const existing = await findStudentGoal(id);
  if (!existing) return false;
  const now = new Date();
  await db.$transaction([
    // Its entries go with it, marked the same moment.
    db.goal_entries.updateMany({
      where: { student_goal_id: BigInt(id), deleted_at: null },
      data: { deleted_at: now },
    }),
    db.student_goals.update({
      where: { id: BigInt(id) },
      data: {
        deleted_at: now,
        deleted_by: actorId === null ? null : BigInt(actorId),
      },
    }),
  ]);
  return true;
}

/* --------------------------------- entries --------------------------------- */

export interface EntryWrite {
  item_id: number | null;
  attempt_no: number;
  prompt_code: string | null;
  number_value: number | null;
  text_value: string | null;
  field_key: string | null;
  /**
   * Why nothing was worked on.
   *
   * A day off is not a blank cell in the school's workbook — it says NO SCHOOL,
   * ABST, PDD, Field trip. Those days are printed and left out of the average.
   */
  day_status: string | null;
}

/**
 * Everything recorded for one goal between two dates.
 *
 * The week grid, the progress numbers and the history all read this one query;
 * a "period" is only ever a pair of dates handed to it.
 */
export function entriesBetween(studentGoalId: number, from: Date, to: Date) {
  return db.goal_entries.findMany({
    where: {
      student_goal_id: BigInt(studentGoalId),
      entry_date: { gte: from, lte: to },
      ...live,
    },
    orderBy: [{ entry_date: "asc" }, { item_id: "asc" }, { attempt_no: "asc" }],
  });
}

/** Everything recorded for one goal, for the progress numbers. */
export function allEntries(studentGoalId: number) {
  return db.goal_entries.findMany({
    where: { student_goal_id: BigInt(studentGoalId), ...live },
    orderBy: [{ entry_date: "asc" }, { attempt_no: "asc" }],
  });
}

/** The same, for many goals at once — the list screens' progress column. */
export function entriesForGoals(studentGoalIds: number[]) {
  if (studentGoalIds.length === 0) return Promise.resolve([]);
  return db.goal_entries.findMany({
    where: {
      student_goal_id: { in: studentGoalIds.map((id) => BigInt(id)) },
      ...live,
    },
    orderBy: [{ entry_date: "asc" }, { attempt_no: "asc" }],
  });
}

/**
 * Every goal that ran at some point between two dates, for the overview.
 *
 * Stopped and completed goals are kept: a goal finished in the first quarter
 * is still part of what that quarter says about the child.
 */
export function goalsOverlapping(from: Date, to: Date, kidIds?: number[]) {
  return db.student_goals.findMany({
    where: {
      ...live,
      start_date: { lte: to },
      OR: [{ due_date: null }, { due_date: { gte: from } }],
      ...(kidIds ? { kid_id: { in: kidIds.map((id) => BigInt(id)) } } : {}),
    },
    orderBy: { id: "asc" },
  });
}

/** Assessments by id — the overview names the packet a goal sits in, and its state. */
export async function groupTitles(ids: number[]): Promise<
  Map<
    number,
    {
      title: string;
      status: number;
      created_at: Date | null;
      created_by: number | null;
    }
  >
> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await db.student_goal_groups.findMany({
    where: { id: { in: unique.map((id) => BigInt(id)) } },
    select: {
      id: true,
      title: true,
      status: true,
      created_at: true,
      created_by: true,
    },
  });
  return new Map(
    rows.map((g) => [
      Number(g.id),
      {
        title: g.title,
        status: g.status,
        created_at: g.created_at,
        created_by: g.created_by === null ? null : Number(g.created_by),
      },
    ]),
  );
}

/** What was recorded for many goals between two dates. */
export function entriesForGoalsBetween(
  studentGoalIds: number[],
  from: Date,
  to: Date,
) {
  if (studentGoalIds.length === 0) return Promise.resolve([]);
  return db.goal_entries.findMany({
    where: {
      student_goal_id: { in: studentGoalIds.map((id) => BigInt(id)) },
      entry_date: { gte: from, lte: to },
      ...live,
    },
    select: {
      student_goal_id: true,
      item_id: true,
      entry_date: true,
      prompt_code: true,
      number_value: true,
      field_key: true,
      day_status: true,
      recorded_by: true,
      created_at: true,
    },
  });
}

/**
 * Every save made for these goals between two dates, replaced ones included.
 *
 * A save soft-deletes what it replaces, so the rows themselves are the trail:
 * who recorded each version of a day, and when.
 */
export function entryHistoryBetween(
  studentGoalIds: number[],
  from: Date,
  to: Date,
) {
  if (studentGoalIds.length === 0) return Promise.resolve([]);
  return db.goal_entries.findMany({
    where: {
      student_goal_id: { in: studentGoalIds.map((id) => BigInt(id)) },
      entry_date: { gte: from, lte: to },
    },
    select: {
      student_goal_id: true,
      entry_date: true,
      recorded_by: true,
      created_at: true,
      deleted_at: true,
    },
  });
}

/**
 * Replaces one day of one item, in one go.
 *
 * A day is saved whole — every attempt and every extra value the form holds —
 * so what is on screen is what ends up stored. The old rows are soft-deleted
 * rather than overwritten: an attempt is a record of something that happened,
 * and the history has to survive somebody correcting today's entry.
 */
export async function replaceDay(
  studentGoalId: number,
  itemId: number | null,
  date: Date,
  entries: EntryWrite[],
  actorId: number | null,
): Promise<void> {
  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.goal_entries.updateMany({
      where: {
        student_goal_id: BigInt(studentGoalId),
        item_id: itemId === null ? null : BigInt(itemId),
        entry_date: date,
        deleted_at: null,
      },
      data: { deleted_at: now },
    });

    if (entries.length === 0) return;
    await tx.goal_entries.createMany({
      data: entries.map((entry) => ({
        student_goal_id: BigInt(studentGoalId),
        item_id: entry.item_id === null ? null : BigInt(entry.item_id),
        entry_date: date,
        attempt_no: entry.attempt_no,
        prompt_code: entry.prompt_code,
        number_value: entry.number_value,
        text_value: entry.text_value,
        field_key: entry.field_key,
        day_status: entry.day_status,
        recorded_by: actorId === null ? null : BigInt(actorId),
        created_at: now,
        updated_at: now,
      })),
    });
  });
}

/* ------------------------------ prompt levels ------------------------------ */

/** Why a day has no work on it — the words the report prints. */
export function dayStatuses() {
  return db.goal_day_statuses.findMany({
    where: { status: 1, ...live },
    orderBy: { sort_order: "asc" },
  });
}

/**
 * Rewrites the list of "why there was no work today" words.
 *
 * Replaced whole, like the year: the report prints these words and takes the
 * days that carry them out of every average, so a half-written list would
 * change what the averages mean. A code already in use keeps its id — the
 * entries that point at it go on reading correctly — and anything left out is
 * retired rather than deleted, for the same reason.
 */
export async function saveDayStatuses(
  rows: { code: string; label: string }[],
): Promise<void> {
  const now = new Date();
  await db.$transaction(async (tx) => {
    const existing = await tx.goal_day_statuses.findMany();
    const byCode = new Map(existing.map((row) => [row.code, row]));
    const wanted = new Set(rows.map((row) => row.code));

    await tx.goal_day_statuses.updateMany({
      where: { code: { notIn: [...wanted] } },
      data: { status: 0, updated_at: now },
    });

    for (const [index, row] of rows.entries()) {
      const found = byCode.get(row.code);
      if (found) {
        await tx.goal_day_statuses.update({
          where: { id: found.id },
          data: {
            label: row.label,
            sort_order: index,
            status: 1,
            deleted_at: null,
            updated_at: now,
          },
        });
      } else {
        await tx.goal_day_statuses.create({
          data: {
            code: row.code,
            label: row.label,
            sort_order: index,
            status: 1,
            created_at: now,
            updated_at: now,
          },
        });
      }
    }
  });
}

/* ------------------------------- school years ------------------------------ */

/**
 * The years the school has written down, the default one first.
 *
 * A year is its own record so next September can be set up beside this one
 * rather than on top of it: a report already written is read through the dates
 * that were true when it was written.
 */
export function years() {
  return db.goal_years.findMany({
    where: { status: 1, ...live },
    orderBy: [{ is_default: "desc" }, { sort_order: "asc" }, { id: "asc" }],
  });
}

export function defaultYear() {
  return db.goal_years.findFirst({
    where: { status: 1, is_default: 1, ...live },
    orderBy: { id: "desc" },
  });
}

/** Quarters of one year, or of every year when no year is named. */
export function quarters(yearId?: number | null) {
  return db.goal_quarters.findMany({
    where: {
      status: 1,
      ...live,
      ...(yearId ? { year_id: BigInt(yearId) } : {}),
    },
    orderBy: [{ start_date: "asc" }, { sort_order: "asc" }],
  });
}

/**
 * Writes one year and its quarters.
 *
 * The year's own quarters are replaced whole — four quarters are read together,
 * and a half-updated set would put a date in two of them or in none — but no
 * other year is touched. Making this year the default takes the flag off the
 * one that had it.
 */
export async function saveYear(
  input: {
    id?: number | null;
    name: string;
    is_default: boolean;
    quarters: { name: string; start_date: Date; end_date: Date }[];
  },
  actorId: number | null,
): Promise<number> {
  const now = new Date();
  const actor = actorId === null ? null : BigInt(actorId);

  return db.$transaction(async (tx) => {
    let yearId = input.id ?? null;
    if (yearId) {
      await tx.goal_years.update({
        where: { id: BigInt(yearId) },
        data: { name: input.name, status: 1, updated_at: now },
      });
    } else {
      const created = await tx.goal_years.create({
        data: {
          name: input.name,
          is_default: 0,
          sort_order: 0,
          status: 1,
          created_by: actor,
          created_at: now,
          updated_at: now,
        },
      });
      yearId = Number(created.id);
    }

    if (input.is_default) {
      await tx.goal_years.updateMany({
        where: { id: { not: BigInt(yearId) } },
        data: { is_default: 0, updated_at: now },
      });
      await tx.goal_years.update({
        where: { id: BigInt(yearId) },
        data: { is_default: 1, updated_at: now },
      });
    }

    await tx.goal_quarters.updateMany({
      where: { year_id: BigInt(yearId), deleted_at: null },
      data: { deleted_at: now },
    });
    if (input.quarters.length > 0) {
      await tx.goal_quarters.createMany({
        data: input.quarters.map((row, index) => ({
          year_id: BigInt(yearId),
          name: row.name,
          start_date: row.start_date,
          end_date: row.end_date,
          sort_order: index,
          status: 1,
          created_by: actor,
          created_at: now,
          updated_at: now,
        })),
      });
    }

    return Number(yearId);
  });
}

/**
 * A year is put away rather than deleted.
 *
 * Reports written in it still name its quarters; erasing the row would leave
 * them with dates and no year to explain them. The default year cannot be put
 * away — something has to be the year new work is read in.
 */
export async function retireYear(id: number): Promise<boolean> {
  const year = await db.goal_years.findFirst({
    where: { id: BigInt(id), ...live },
  });
  if (!year || year.is_default === 1) return false;
  await db.goal_years.update({
    where: { id: BigInt(id) },
    data: { deleted_at: new Date(), status: 0 },
  });
  return true;
}

export function promptLevels() {
  return db.goal_prompt_levels.findMany({
    where: { status: 1, ...live },
    orderBy: { sort_order: "asc" },
  });
}

/* --------------------------------- lookups --------------------------------- */

/**
 * The children a goal may be written for, or read back.
 *
 * Deliberately the same question the lists answer: every child on file that
 * this reader may see. An inactive child is still offered — they have a term's
 * work behind them that the office has to be able to open — and `kidIds` is the
 * reader's own scope, so a teacher is given their rooms and nobody else's.
 */
export async function studentOptions(
  kidIds?: number[],
): Promise<{ id: number; name: string }[]> {
  if (kidIds !== undefined && kidIds.length === 0) return [];
  const rows = await db.kids.findMany({
    where: {
      ...live,
      ...(kidIds === undefined
        ? {}
        : { id: { in: kidIds.map((id) => BigInt(id)) } }),
    },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return rows.map((row) => ({ id: Number(row.id), name: row.name ?? "—" }));
}

/**
 * Active rooms and the children in each, for giving one assessment to a class.
 *
 * `kidIds` is the reader's scope, as for `studentOptions`: a room shows only
 * the children this person may write for, and a room left with none is dropped.
 */
export async function roomsWithKids(
  kidIds?: number[],
): Promise<{ id: number; name: string; kid_ids: number[] }[]> {
  if (kidIds !== undefined && kidIds.length === 0) return [];
  const rooms = await db.rooms.findMany({
    where: { ...live, status: 1 },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  if (rooms.length === 0) return [];
  const links = await db.room_kids.findMany({
    where: {
      ...live,
      room_id: { in: rooms.map((r) => BigInt(r.id)) },
      ...(kidIds ? { user_id: { in: kidIds.map((id) => BigInt(id)) } } : {}),
    },
    select: { room_id: true, user_id: true },
  });
  const liveKids = new Set(
    (
      await db.kids.findMany({
        where: {
          ...live,
          id: {
            in: [...new Set(links.map((l) => l.user_id))].filter(
              (id): id is bigint => id !== null,
            ),
          },
        },
        select: { id: true },
      })
    ).map((k) => Number(k.id)),
  );
  const byRoom = new Map<number, Set<number>>();
  for (const link of links) {
    const kid = Number(link.user_id);
    if (!liveKids.has(kid)) continue;
    const room = Number(link.room_id);
    byRoom.set(room, (byRoom.get(room) ?? new Set()).add(kid));
  }
  return rooms
    .map((r) => ({
      id: r.id,
      name: r.name,
      kid_ids: [...(byRoom.get(r.id) ?? [])],
    }))
    .filter((r) => r.kid_ids.length > 0);
}

/** The grade on a child's profile, as written there. */
export async function kidGrade(kidId: number): Promise<string | null> {
  const kid = await db.kids.findFirst({
    where: { id: BigInt(kidId) },
    select: { grade: true },
  });
  return kid?.grade?.trim() || null;
}

export async function kidNames(ids: number[]): Promise<Map<number, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await db.kids.findMany({
    where: { id: { in: unique.map((id) => BigInt(id)) } },
    select: { id: true, name: true },
  });
  return new Map(rows.map((k) => [Number(k.id), k.name ?? ""]));
}

export async function templatesByIds(ids: number[]) {
  const unique = [...new Set(ids)];
  if (unique.length === 0)
    return new Map<number, Awaited<ReturnType<typeof findTemplate>>>();
  const rows = await db.goal_templates.findMany({
    where: { id: { in: unique.map((id) => BigInt(id)) } },
  });
  return new Map(rows.map((t) => [Number(t.id), t]));
}
