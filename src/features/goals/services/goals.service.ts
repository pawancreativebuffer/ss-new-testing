import "server-only";

/**
 * The goal engine.
 *
 * One set of rules for every kind of goal: a template says what is recorded, an
 * assignment says for whom, by when and how much, and the entries are what
 * actually happened. Everything a school reads — the sentence, the week grid,
 * progress, whether a child is keeping pace — is worked out from those three,
 * so any of it can be worked out again later.
 *
 * Nothing weekly is stored (see the repository). A week is a pair of dates.
 */
import { ROLE } from "@/config/constants";
import { logActivity } from "@/server/audit";
import { auditDiff, type FieldChange } from "@/server/audit/diff";
import { ApiError } from "@/server/http";
import { can, kidScopeFor } from "@/server/rbac/access";
import { pageResult, type PageResult } from "@/server/repositories/_shared";
import * as attendanceRepo from "@/server/repositories/attendance.repository";
import * as repo from "@/server/repositories/goals.repository";
import { userNamesByIds } from "@/server/repositories/recipients.repository";
import type { AccessLevel } from "@/features/roles/modules";
import { attendsOn } from "@/features/students/lib/attend-days";
import type { AuthUser } from "@/types";

import {
  addDays,
  attemptScores,
  buildStatement,
  isMastered,
  isoDay,
  mondayOf,
  parseDay,
  scheduleStatus,
  today,
  WEEKDAYS,
} from "../lib/goal-math";
import type {
  AssignGoalsInput,
  GoalTemplateInput,
  SaveDayInput,
  StudentGoalListQuery,
  TemplateListQuery,
  UpdateStudentGoalInput,
} from "../schemas";
import {
  GOAL_STATUS,
  GOAL_TYPE,
  INPUT_TYPE,
  SCHEDULE_STATUS,
  type GoalDay,
  type GoalGroupDetail,
  type GoalGroupListItem,
  type GoalProgress,
  type GoalTemplateDetail,
  type GoalTemplateItem,
  type GoalTemplateListItem,
  type GoalWeek,
  type PromptLevel,
  type StudentGoalDetail,
  type StudentGoalListItem,
  type StudentWeekSheet,
  type WeekGoalSheet,
} from "../types";

/** The day-status word for a child marked absent in attendance. */
const ABSENT_DAY_STATUS = "absent";

/* -------------------------------- templates -------------------------------- */

function mapItem(row: {
  id: bigint;
  title: string;
  input_type: string;
  attempts: number;
  extra_fields: unknown;
  sort_order: number;
}): GoalTemplateItem {
  return {
    id: Number(row.id),
    title: row.title,
    input_type: row.input_type,
    attempts: row.attempts,
    extra_fields: Array.isArray(row.extra_fields)
      ? (row.extra_fields as GoalTemplateItem["extra_fields"])
      : [],
    sort_order: row.sort_order,
  };
}

export async function listTemplates(
  query: TemplateListQuery,
): Promise<PageResult<GoalTemplateListItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const { rows, total } = await repo.listTemplates(
    { search: query.search, status: query.status },
    page,
    { sortBy: query.sortBy, sortDir: query.sortDir },
  );

  const items = await repo.itemsForTemplates(rows.map((r) => Number(r.id)));
  const counts = new Map<string, number>();
  for (const item of items) {
    const key = String(item.template_id);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return pageResult(
    rows.map((row) => ({
      id: Number(row.id),
      name: row.name,
      goal_type: row.goal_type,
      statement_template: row.statement_template,
      is_fixed: row.is_fixed === 1,
      version: row.version,
      target_default: row.target_default,
      unit: row.unit,
      mastery_threshold: row.mastery_threshold,
      mastery_days: row.mastery_days,
      status: row.status,
      item_count: counts.get(String(row.id)) ?? 0,
      created_at: row.created_at ? row.created_at.toISOString() : null,
    })),
    total,
    page,
  );
}

export async function getTemplate(
  id: number,
): Promise<GoalTemplateDetail | null> {
  const row = await repo.findTemplate(id);
  if (!row) return null;
  const items = await repo.templateItems(id);

  return {
    id: Number(row.id),
    name: row.name,
    goal_type: row.goal_type,
    is_fixed: row.is_fixed === 1,
    version: row.version,
    target_default: row.target_default,
    unit: row.unit,
    mastery_threshold: row.mastery_threshold,
    mastery_days: row.mastery_days,
    status: row.status,
    item_count: items.length,
    created_at: row.created_at ? row.created_at.toISOString() : null,
    statement_template: row.statement_template,
    frequency: row.frequency,
    items: items.map(mapItem),
  };
}

/**
 * Days after a quarter ends before it closes to teachers.
 *
 * The last week's sheets are often finished the week after; past that, a
 * quarter's numbers have been read and reported, and only the office may
 * change them — every change still leaves its trail in the day's history.
 */
const QUARTER_GRACE_DAYS = 7;

/** The last date this person can no longer record on, or null for none. */
async function lockedThrough(user: AuthUser): Promise<Date | null> {
  if (user.role === ROLE.SCHOOL_ADMIN) return null;
  /* A written role with Admin on the weekly sheet works past the lock too. */
  if (user.role === ROLE.CUSTOM && (await can(user, GOAL_WEEK, "admin"))) {
    return null;
  }
  const now = today();
  return (await repo.quarters(null))
    .filter((q) => addDays(q.end_date, QUARTER_GRACE_DAYS) < now)
    .reduce<Date | null>(
      (last, q) => (last === null || q.end_date > last ? q.end_date : last),
      null,
    );
}

/** A goal's or an assessment's state, as the office says it. */
function statusWord(status: number | null | undefined): string | null {
  if (status === GOAL_STATUS.ACTIVE) return "Working on";
  if (status === GOAL_STATUS.COMPLETED) return "Completed";
  if (status === GOAL_STATUS.STOPPED) return "Deactivated";
  return status == null ? null : String(status);
}

function statusChange(
  from: number | null | undefined,
  to: number | null | undefined,
): FieldChange[] {
  return from === to
    ? []
    : [
        {
          field: "status",
          label: "Status",
          from: statusWord(from),
          to: statusWord(to),
        },
      ];
}

/* The three screens of Goals & assessment, as the Roles page names them. */
const GOAL_WEEK = "goal_week";
const GOAL_ASSESSMENTS = "goal_assessments";
const GOAL_SETUP = "goal_setup";

/**
 * The office's work — or a written role's with `needed` on `module`: Write on
 * Goal setup to write goals, Admin on Assessments to give and change them.
 */
async function requireOffice(
  user: AuthUser,
  action: string,
  module: string = GOAL_ASSESSMENTS,
  needed: AccessLevel = "admin",
): Promise<void> {
  if (user.role === ROLE.SCHOOL_ADMIN) return;
  if (user.role === ROLE.CUSTOM && (await can(user, module, needed))) return;
  throw new ApiError(`Only the school office can ${action}.`, 403);
}

export async function createTemplate(
  input: GoalTemplateInput,
  user: AuthUser,
): Promise<number> {
  await requireOffice(user, "create a goal", GOAL_SETUP, "write");
  const id = await repo.createTemplate(
    {
      name: input.name,
      /* A new goal counts lessons unless it says otherwise. */
      goal_type: input.goal_type ?? GOAL_TYPE.LESSON_COUNT,
      /*
       * A new goal is an ordinary one. Being on every child's sheet is not a
       * setting somebody ticks — IXL is set that way in the database because
       * the school's packet is built around it, and no form can move it.
       */
      is_fixed: 0,
      statement_template: input.statement_template ?? null,
      target_default: input.target_default ?? null,
      unit: input.unit ?? null,
      frequency: input.frequency,
      mastery_threshold: input.mastery_threshold,
      mastery_days: input.mastery_days ?? 0,
      status: input.status,
    },
    input.items.map((item, index) => ({
      title: item.title,
      input_type: item.input_type,
      attempts: item.attempts,
      extra_fields: item.extra_fields,
      sort_order: item.sort_order || index,
    })),
    user.id,
  );
  await logActivity({
    actorId: user.id,
    model: "GoalTemplate",
    modelId: id,
    action: "created",
    changes: {
      fields: [{ field: "name", label: "Name", from: null, to: input.name }],
    },
  });
  return id;
}

export async function updateTemplate(
  id: number,
  input: GoalTemplateInput,
  user: AuthUser,
): Promise<boolean> {
  await requireOffice(user, "change a goal", GOAL_SETUP, "write");
  const existing = await repo.findTemplate(id);
  if (!existing) return false;

  /*
   * Only what this save carried.
   *
   * The schema gives `goal_type`, `frequency`, `mastery_threshold` and `status`
   * defaults, which is right for a new goal and wrong for an edit: a payload
   * that did not mention them arrived carrying "weekly, 80%, active", so a
   * rename could reword a goal's type and bring a retired one back to life.
   * `is_fixed` was already carried across from the row; its neighbours were not.
   */
  const version = await repo.updateTemplate(
    id,
    {
      name: input.name,
      goal_type: input.goal_type ?? existing.goal_type,
      // Left where it is: editing a goal never makes it fixed, or unfixes it.
      is_fixed: existing.is_fixed,
      statement_template:
        input.statement_template ?? existing.statement_template,
      target_default: input.target_default ?? existing.target_default,
      unit: input.unit ?? existing.unit,
      frequency: input.frequency ?? existing.frequency,
      mastery_threshold: input.mastery_threshold ?? existing.mastery_threshold,
      mastery_days: input.mastery_days ?? existing.mastery_days,
      status: input.status ?? existing.status,
    },
    /*
     * Items sent means the shape of what is recorded has changed, and that
     * becomes a new version. Sending none is a rename or a reworded sentence,
     * which every assignment can safely see at once.
     */
    input.items.length > 0
      ? input.items.map((item, index) => ({
          id: item.id ?? null,
          title: item.title,
          input_type: item.input_type,
          attempts: item.attempts,
          extra_fields: item.extra_fields,
          sort_order: item.sort_order || index,
        }))
      : null,
    user.id,
  );
  if (version > 0) {
    /* Read back, so the log says what the row became — a new version means
       the items themselves changed. */
    const after = await repo.findTemplate(id);
    const fields = auditDiff(
      existing as unknown as Record<string, unknown>,
      (after ?? {}) as unknown as Record<string, unknown>,
    ).filter((change) => change.field !== "version");
    if (after && after.version !== existing.version)
      fields.push({ field: "items", label: "Items" });
    await logActivity({
      actorId: user.id,
      model: "GoalTemplate",
      modelId: id,
      action: "updated",
      changes: { fields },
    });
  }
  return version > 0;
}

export async function setTemplateStatus(
  id: number,
  status: number,
  user: AuthUser,
): Promise<boolean> {
  await requireOffice(
    user,
    "activate or deactivate a goal",
    GOAL_SETUP,
    "write",
  );
  const existing = await repo.findTemplate(id);
  const done = await repo.setTemplateStatus(id, status, user.id);
  if (done && existing) {
    await logActivity({
      actorId: user.id,
      model: "GoalTemplate",
      modelId: id,
      action: "updated",
      changes: {
        fields: [
          {
            field: "status",
            label: "Status",
            from: existing.status === 1 ? "Active" : "Inactive",
            to: status === 1 ? "Active" : "Inactive",
          },
        ],
      },
    });
  }
  return done;
}

export async function deleteTemplate(
  id: number,
  user: AuthUser,
): Promise<boolean> {
  await requireOffice(user, "remove a goal", GOAL_SETUP, "write");
  /*
   * The goal on every sheet (IXL) cannot be removed.
   *
   * Every assessment ends with it, filled in for each child; removing it
   * silently stopped it being added to new assessments, and the paper packet
   * still has it. It can be deactivated if the school ever drops it.
   */
  const existing = await repo.findTemplate(id);
  if (!existing) return false;
  if (existing.is_fixed === 1) {
    throw new ApiError(
      `"${existing.name}" is on every child's sheet and cannot be removed. Deactivate it instead if the school no longer uses it.`,
      422,
    );
  }
  /*
   * A goal already given to students cannot be removed either.
   *
   * Their sheets, reports and averages are built from it; removing it took
   * the name and the items off every one of them. Deactivating keeps it out of
   * new assessments and leaves every record that uses it readable.
   */
  const given = await repo.liveGoalCountForTemplate(id);
  if (given > 0) {
    throw new ApiError(
      `"${existing.name}" has been given to ${given === 1 ? "1 student" : `${given} students`}, so it cannot be removed. Deactivate it instead — it stops being offered, and their records stay as they are.`,
      422,
    );
  }
  const removed = await repo.softDeleteTemplate(id, user.id);
  if (removed) {
    await logActivity({
      actorId: user.id,
      model: "GoalTemplate",
      modelId: id,
      action: "deleted",
      changes: {
        fields: [
          { field: "name", label: "Name", from: null, to: existing.name },
        ],
      },
    });
  }
  return removed;
}

/** The levels as stored — score and band together, for the report. */
export function promptLevelRows() {
  return repo.promptLevels();
}

export async function promptLevels(): Promise<PromptLevel[]> {
  const rows = await repo.promptLevels();
  return rows.map((r) => ({ code: r.code, label: r.label, score: r.score }));
}

/* ------------------------------- assignment -------------------------------- */

export async function assignGoals(
  input: AssignGoalsInput,
  user: AuthUser,
): Promise<{ group_id: number; ids: number[] }> {
  await requireOffice(user, "assign a goal");
  /* A written role gives goals to the children it reaches. */
  if (user.role === ROLE.CUSTOM) await assertCanRead(input.kid_id, user);

  /*
   * The school year gives the dates.
   *
   * A packet is written for the year being taught — the office says which year
   * that is, once, in setup — so its goals run from that year's first day to
   * its last unless somebody says otherwise. Nobody types the same two dates
   * seven times, and nobody is asked which year it is either.
   */
  const yearId = input.year_id ?? Number((await repo.defaultYear())?.id ?? 0);
  const yearQuarters = yearId ? await repo.quarters(yearId) : [];
  /* The quarters it is written for: several (a semester), one, or none for
     the whole year. Several run from the first one's start to the last
     one's end, so a quarter in between is part of it too. */
  const asked = input.quarter_ids?.length
    ? input.quarter_ids
    : input.quarter_id
      ? [input.quarter_id]
      : [];
  const chosen = yearQuarters
    .filter((row) => asked.includes(Number(row.id)))
    .sort((a, b) => a.start_date.getTime() - b.start_date.getTime());
  if (chosen.length !== new Set(asked).size) {
    throw new ApiError("That quarter is not in this school year.", 422);
  }
  const quarter = chosen[0];
  const lastChosen = chosen[chosen.length - 1];

  const span = {
    start: quarter?.start_date ?? yearQuarters[0]?.start_date ?? null,
    end:
      lastChosen?.end_date ??
      yearQuarters.reduce<Date | null>(
        (found, row) =>
          found === null || row.end_date > found ? row.end_date : found,
        null,
      ),
  };

  /*
   * The quarter it was written in, worked out rather than asked.
   *
   * The year has its four quarters on file, so the one today falls in is the
   * assessment's quarter. Only the label: the goals still run to the year's
   * end, as the school's own sentences ("by June") do.
   */
  const now = today();
  const writtenIn =
    quarter ??
    (input.quarter_id === null || input.quarter_ids?.length === 0
      ? undefined
      : yearQuarters.find(
          (row) => row.start_date <= now && now <= row.end_date,
        ));

  const groupId = await repo.createGoalGroup(
    {
      kid_id: input.kid_id,
      title: input.title,
      year_id: yearId || null,
      quarter_id: writtenIn ? Number(writtenIn.id) : null,
      end_quarter_id:
        lastChosen && lastChosen !== quarter ? Number(lastChosen.id) : null,
    },
    user.id,
  );

  const created: number[] = [];
  const goalNames: string[] = [];
  let latestDue: Date | null = null;

  for (const goal of input.goals) {
    const template = await repo.findTemplate(goal.template_id);
    if (!template)
      throw new ApiError(
        "We could not find that goal. It may have been removed.",
        404,
      );
    if (template.status !== 1) {
      throw new ApiError(`"${template.name}" is not active.`, 422);
    }
    if (template.is_fixed === 1) {
      throw new ApiError(
        `"${template.name}" is added to every assessment already.`,
        422,
      );
    }

    goalNames.push(template.name);
    const due = goal.due_date ? parseDay(goal.due_date) : span.end;
    if (due && (latestDue === null || due > latestDue)) latestDue = due;

    created.push(
      await repo.createStudentGoal(
        {
          kid_id: input.kid_id,
          group_id: groupId,
          template_id: Number(template.id),
          // Pinned, so editing the template later leaves this child alone.
          template_version: template.version,
          target: goal.target ?? template.target_default ?? null,
          unit: template.unit,
          start_date: goal.start_date
            ? parseDay(goal.start_date)
            : (span.start ?? today()),
          due_date: due,
          statement_override: goal.statement_override ?? null,
        },
        user.id,
      ),
    );
  }

  await appendFixedGoals(
    { groupId, kidId: input.kid_id, count: created.length, due: latestDue },
    user,
  );

  /* Everything written in one go, as one picture for the log's detail view —
     the names of goals, not anything about the child's work. */
  const fixedNames = (await repo.fixedTemplates()).map((t) => t.name);
  const studentName =
    (await repo.kidNames([input.kid_id])).get(input.kid_id) ?? null;
  const yearName = yearId
    ? ((await repo.years()).find((y) => Number(y.id) === yearId)?.name ?? null)
    : null;
  await logActivity({
    actorId: user.id,
    model: "GoalAssessment",
    modelId: groupId,
    action: "created",
    changes: {
      fields: [{ field: "title", label: "Title", from: null, to: input.title }],
      after: {
        title: input.title,
        student: studentName,
        year: yearName,
        quarter: writtenIn?.name ?? "Whole year",
        due_date: latestDue ? isoDay(latestDue) : null,
        goals: [...goalNames, ...fixedNames].join(", "),
      },
    },
  });
  return { group_id: groupId, ids: created };
}

/**
 * The goal every assessment ends with — IXL.
 *
 * It is not chosen and it is not typed in: the packet always finishes with it,
 * its target is however many goals the packet holds, and it runs to the last
 * date any of them runs to. Both numbers are worked out here rather than asked
 * for, because both are already known the moment the packet is written.
 */
async function appendFixedGoals(
  packet: {
    groupId: number;
    kidId: number;
    count: number;
    due: Date | null;
  },
  user: AuthUser,
): Promise<void> {
  const templates = await repo.fixedTemplates();
  for (const template of templates) {
    await repo.createStudentGoal(
      {
        kid_id: packet.kidId,
        group_id: packet.groupId,
        template_id: Number(template.id),
        template_version: template.version,
        target: packet.count > 0 ? packet.count : template.target_default,
        unit: template.unit,
        start_date: today(),
        due_date: packet.due,
        statement_override: null,
      },
      user.id,
    );
  }
}

/**
 * Which children this person may read goals for.
 *
 * `undefined` is the office — everybody. A teacher gets the children in their
 * rooms; a parent their own. `[-1]` is nobody, said out loud so that a missing
 * scope can never be mistaken for "no limit".
 */
export async function readableKidIds(
  user: AuthUser,
  /** The screen asking, for a written role's reach. */
  module: string = GOAL_ASSESSMENTS,
): Promise<number[] | undefined> {
  if (user.role === ROLE.SCHOOL_ADMIN) {
    return undefined;
  }
  /* Staff under a written role: the children their role reaches there. */
  if (user.role === ROLE.CUSTOM) {
    const ids = await kidScopeFor(user, module);
    if (ids === undefined) return undefined;
    return ids.length > 0 ? ids : [-1];
  }
  if (user.role === ROLE.TEACHER) {
    const ids = await attendanceRepo.roomKidIdsForTeacherUser(user.id);
    return ids.length > 0 ? ids : [-1];
  }
  const kids = await attendanceRepo.kidsForParent(user.id);
  const ids = kids.map((k) => Number(k.id));
  return ids.length > 0 ? ids : [-1];
}

/**
 * The children a person may pick from — the same ones the lists show them.
 *
 * The picker used to be filled from the general "active children" lookup, which
 * asks a different question from the one the records answer: a child who had
 * left was dropped from it, so an assessment written for them was listed but
 * could not be opened, and a teacher was offered the whole school and then told
 * a child was not theirs. One scope, read once, for both halves of the screen.
 */
export async function studentOptions(
  user: AuthUser,
): Promise<{ id: number; name: string }[]> {
  return repo.studentOptions(await readableKidIds(user));
}

/** Rooms and their children, in this person's scope — for a class-wide assessment. */
export async function roomOptions(
  user: AuthUser,
): Promise<{ id: number; name: string; kid_ids: number[] }[]> {
  return repo.roomsWithKids(await readableKidIds(user));
}

export async function assertCanReadKid(
  kidId: number,
  user: AuthUser,
  module: string = GOAL_ASSESSMENTS,
): Promise<void> {
  return assertCanRead(kidId, user, module);
}

async function assertCanRead(
  kidId: number,
  user: AuthUser,
  module: string = GOAL_ASSESSMENTS,
): Promise<void> {
  const scope = await readableKidIds(user, module);
  if (scope === undefined) return;
  if (!scope.includes(kidId)) {
    throw new ApiError(
      "This student's records are open to their family and their own teachers only.",
      403,
    );
  }
}

/* --------------------------------- reading --------------------------------- */

type EntryRow = Awaited<ReturnType<typeof repo.allEntries>>[number];

/** Attempts only — the extra values (a lesson name, a grade) are not scored. */
function scoreOf(
  entries: EntryRow[],
  levels: Map<string, number>,
): number | null {
  const scored = attemptScores(
    entries.map((e) => ({
      field_key: e.field_key,
      prompt_code: e.prompt_code,
      number_value: e.number_value === null ? null : Number(e.number_value),
      day_status: e.day_status,
    })),
    levels,
  );
  if (scored.length === 0) return null;
  return Math.round(scored.reduce((a, b) => a + b, 0) / scored.length);
}

/**
 * How much of a counted goal is done.
 *
 * A lesson goal counts the days a lesson was recorded on: one lesson a day is
 * how both the paper sheet and IXL itself work. A prompt goal counts the days
 * it was worked on, which is what its own progress is measured against.
 */
function completedCount(entries: EntryRow[]): number {
  return new Set(entries.map((e) => isoDay(e.entry_date))).size;
}

/** A goal's mastery rule, with the defaults a missing template falls back to. */
function masteryOf(
  template:
    | { mastery_threshold: number; mastery_days: number }
    | null
    | undefined,
): { threshold: number; days: number } {
  return {
    threshold: template?.mastery_threshold ?? 80,
    days: template?.mastery_days ?? 0,
  };
}

function progressOf(
  goal: { target: number | null; start_date: Date; due_date: Date | null },
  entries: EntryRow[],
  levels: Map<string, number>,
  mastery: { threshold: number; days: number },
): GoalProgress {
  const now = today();
  const completed = completedCount(entries);
  const score = scoreOf(entries, levels);
  const byDay = new Map<string, EntryRow[]>();
  for (const entry of entries) {
    const key = isoDay(entry.entry_date);
    byDay.set(key, [...(byDay.get(key) ?? []), entry]);
  }
  const dayScores = [...byDay].flatMap(([date, dayEntries]) => {
    const percent = scoreOf(dayEntries, levels);
    return percent == null ? [] : [{ date, percent }];
  });

  const weekStart = mondayOf(now);
  const weekEnd = addDays(weekStart, 6);
  const thisWeek = entries.filter((e) => {
    const day = e.entry_date;
    return day >= weekStart && day <= weekEnd;
  });

  const pace = scheduleStatus(
    completed,
    goal.target,
    goal.start_date,
    goal.due_date,
    now,
  );

  return {
    completed,
    target: goal.target,
    remaining:
      goal.target != null ? Math.max(0, goal.target - completed) : null,
    score_pct: score,
    mastered: isMastered({
      average: score,
      days: dayScores,
      threshold: mastery.threshold,
      streak: mastery.days,
    }),
    schedule_status: pace.status,
    weekly_target: pace.weekly_target,
    weekly_done: completedCount(thisWeek),
    weeks_remaining: pace.weeks_remaining,
  };
}

export async function listStudentGoals(
  query: StudentGoalListQuery,
  user: AuthUser,
): Promise<PageResult<StudentGoalListItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const scope = await readableKidIds(user);
  if (query.kid_id) await assertCanRead(query.kid_id, user);

  const { rows, total } = await repo.listStudentGoals(
    {
      kidId: query.kid_id,
      groupId: query.group_id,
      status: query.status,
      ...(query.kid_id === undefined && scope ? { kidIds: scope } : {}),
    },
    page,
  );

  const [names, templates, levels, entries] = await Promise.all([
    repo.kidNames(rows.map((r) => Number(r.kid_id))),
    repo.templatesByIds(rows.map((r) => Number(r.template_id))),
    promptLevelMap(),
    repo.entriesForGoals(rows.map((r) => Number(r.id))),
  ]);

  const byGoal = new Map<number, EntryRow[]>();
  for (const entry of entries) {
    const id = Number(entry.student_goal_id);
    byGoal.set(id, [...(byGoal.get(id) ?? []), entry]);
  }

  const items = rows.map((row) => {
    const template = templates.get(Number(row.template_id));
    const name = names.get(Number(row.kid_id)) ?? "";
    return {
      id: Number(row.id),
      kid_id: Number(row.kid_id),
      group_id: row.group_id === null ? null : Number(row.group_id),
      student_name: name || null,
      template_id: Number(row.template_id),
      template_name: template?.name ?? "Goal",
      goal_type: template?.goal_type ?? GOAL_TYPE.LESSON_COUNT,
      statement:
        row.statement_override ??
        buildStatement(template?.statement_template ?? null, {
          student: name,
          target: row.target,
          unit: row.unit,
          due: row.due_date,
        }),
      target: row.target,
      unit: row.unit,
      start_date: isoDay(row.start_date),
      due_date: row.due_date ? isoDay(row.due_date) : null,
      status: row.status,
      progress: progressOf(
        row,
        byGoal.get(Number(row.id)) ?? [],
        levels,
        masteryOf(template),
      ),
    };
  });

  return pageResult(items, total, page);
}

/* ------------------------------- assessments ------------------------------- */

/**
 * The assessments a school reads — one row per packet, not per goal.
 *
 * Everything a row says is worked out from the goals under it: how many there
 * are, how they are scoring together, the last date any of them runs to, and
 * the least happy of their paces — one goal falling behind is the packet
 * falling behind.
 */
export async function listGoalGroups(
  query: StudentGoalListQuery,
  user: AuthUser,
): Promise<PageResult<GoalGroupListItem>> {
  const page = { page: query.page, pageSize: query.pageSize };
  const scope = await readableKidIds(user);
  if (query.kid_id) await assertCanRead(query.kid_id, user);

  const { rows, total } = await repo.listGoalGroups(
    {
      kidId: query.kid_id,
      status: query.status,
      search: query.search,
      ...(query.kid_id === undefined && scope ? { kidIds: scope } : {}),
    },
    page,
  );

  const groupIds = rows.map((row) => Number(row.id));
  const [names, goals, quarters, years, levels] = await Promise.all([
    repo.kidNames(rows.map((row) => Number(row.kid_id))),
    repo.goalsInGroups(groupIds),
    repo.quarters(null),
    repo.years(),
    promptLevelMap(),
  ]);
  const entries = await repo.entriesForGoals(
    goals.map((goal) => Number(goal.id)),
  );

  const byGoal = new Map<number, EntryRow[]>();
  for (const entry of entries) {
    const id = Number(entry.student_goal_id);
    byGoal.set(id, [...(byGoal.get(id) ?? []), entry]);
  }

  const yearName = new Map(years.map((year) => [Number(year.id), year.name]));

  const items = rows.map((row) =>
    summariseGroup(row, {
      goals: goals.filter((goal) => Number(goal.group_id) === Number(row.id)),
      entriesFor: (goalId) => byGoal.get(goalId) ?? [],
      levels,
      studentName: names.get(Number(row.kid_id)) ?? null,
      quarterName: quarterLabel(
        row,
        goals.filter((goal) => Number(goal.group_id) === Number(row.id)),
        quarters,
      ),
      yearName: row.year_id
        ? (yearName.get(Number(row.year_id)) ?? null)
        : null,
    }),
  );

  return pageResult(items, total, page);
}

type GroupRow = Awaited<ReturnType<typeof repo.listGoalGroups>>["rows"][number];
type GoalRow = Awaited<ReturnType<typeof repo.goalsInGroups>>[number];

/** One row of the list, worked out from the goals under it. */
/**
 * What an assessment's quarters are called — "Quarter 2", or "Quarter 1 –
 * Quarter 2" for one written across several. Read from the dates its goals run
 * between, starting at the quarter it was written for.
 */
function quarterLabel(
  row: GroupRow,
  goals: GoalRow[],
  quarters: {
    id: bigint;
    name: string;
    year_id: bigint | null;
    start_date: Date;
    end_date: Date;
  }[],
): string | null {
  if (row.quarter_id === null) return null;
  const first = quarters.find((q) => Number(q.id) === Number(row.quarter_id));
  if (!first) return null;
  /* The last quarter as chosen; older rows go by the latest due date. */
  const last =
    row.end_quarter_id === null
      ? undefined
      : quarters.find((q) => Number(q.id) === Number(row.end_quarter_id));
  const end =
    last?.start_date ??
    goals.reduce<Date | null>(
      (latest, goal) =>
        goal.due_date && (!latest || goal.due_date > latest)
          ? goal.due_date
          : latest,
      null,
    );
  const covered = quarters
    .filter(
      (q) =>
        (first.year_id === null ||
          Number(q.year_id) === Number(first.year_id)) &&
        q.start_date >= first.start_date &&
        (end === null || q.start_date <= end),
    )
    .sort((a, b) => a.start_date.getTime() - b.start_date.getTime());
  if (covered.length <= 1) return first.name;
  return `${covered[0]!.name} – ${covered[covered.length - 1]!.name}`;
}

function summariseGroup(
  row: GroupRow,
  parts: {
    goals: GoalRow[];
    entriesFor: (goalId: number) => EntryRow[];
    levels: Map<string, number>;
    studentName: string | null;
    quarterName: string | null;
    yearName: string | null;
  },
): GoalGroupListItem {
  const scores: number[] = [];
  let start: Date | null = null;
  let due: Date | null = null;
  let behind = false;
  let atRisk = false;

  for (const goal of parts.goals) {
    const entries = parts.entriesFor(Number(goal.id));
    const score = scoreOf(entries, parts.levels);
    if (score != null) scores.push(score);
    if (start === null || goal.start_date < start) start = goal.start_date;
    if (goal.due_date && (due === null || goal.due_date > due)) {
      due = goal.due_date;
    }
    const pace = scheduleStatus(
      completedCount(entries),
      goal.target,
      goal.start_date,
      goal.due_date,
      today(),
    );
    if (pace.status === SCHEDULE_STATUS.AT_RISK) atRisk = true;
    if (pace.status === SCHEDULE_STATUS.BEHIND) behind = true;
  }

  return {
    id: Number(row.id),
    kid_id: Number(row.kid_id),
    student_name: parts.studentName,
    title: row.title,
    quarter_id: row.quarter_id === null ? null : Number(row.quarter_id),
    end_quarter_id:
      row.end_quarter_id === null ? null : Number(row.end_quarter_id),
    quarter_name: parts.quarterName,
    year_name: parts.yearName,
    start_date: start ? isoDay(start) : null,
    due_date: due ? isoDay(due) : null,
    goal_count: parts.goals.length,
    status: row.status,
    score_pct:
      scores.length === 0
        ? null
        : Math.round(scores.reduce((a, b) => a + b, 0) / scores.length),
    schedule_status: atRisk
      ? SCHEDULE_STATUS.AT_RISK
      : behind
        ? SCHEDULE_STATUS.BEHIND
        : SCHEDULE_STATUS.ON_TRACK,
    created_at: row.created_at ? row.created_at.toISOString() : null,
  };
}

/** One assessment with the goals under it. */
export async function getGoalGroup(
  id: number,
  user: AuthUser,
): Promise<GoalGroupDetail | null> {
  const row = await repo.findGoalGroup(id);
  if (!row) return null;
  await assertCanRead(Number(row.kid_id), user);

  const goals = await listStudentGoals(
    { page: 1, pageSize: 100, group_id: id } as StudentGoalListQuery,
    user,
  );

  const [names, quarters, years, levels] = await Promise.all([
    repo.kidNames([Number(row.kid_id)]),
    repo.quarters(null),
    repo.years(),
    promptLevelMap(),
  ]);
  const rawGoals = await repo.goalsInGroups([id]);
  const entries = await repo.entriesForGoals(
    rawGoals.map((goal) => Number(goal.id)),
  );
  const byGoal = new Map<number, EntryRow[]>();
  for (const entry of entries) {
    const goalId = Number(entry.student_goal_id);
    byGoal.set(goalId, [...(byGoal.get(goalId) ?? []), entry]);
  }

  const summary = summariseGroup(row, {
    goals: rawGoals,
    entriesFor: (goalId) => byGoal.get(goalId) ?? [],
    levels,
    studentName: names.get(Number(row.kid_id)) ?? null,
    quarterName: quarterLabel(row, rawGoals, quarters),
    yearName: row.year_id
      ? (years.find((y) => Number(y.id) === Number(row.year_id))?.name ?? null)
      : null,
  });

  /*
   * In the order the packet reads: as they were written, IXL last.
   *
   * The list they come back in is newest-first, which is right for a school-
   * wide list and wrong inside one packet.
   */
  const fixedIds = new Set(
    (await repo.fixedTemplates()).map((template) => Number(template.id)),
  );
  const ordered = [...goals.items].sort(
    (a, b) =>
      (fixedIds.has(a.template_id) ? 1 : 0) -
        (fixedIds.has(b.template_id) ? 1 : 0) || a.id - b.id,
  );

  return { ...summary, goals: ordered };
}

/**
 * Renames an assessment, moves its due date, completes it or stops it.
 *
 * The status and the due date are the goals' as much as the packet's: the week
 * sheet lists active goals, so a packet marked complete whose goals stayed
 * active would go on asking to be filled in.
 */
export async function updateGoalGroup(
  id: number,
  input: { title?: string; status?: number; due_date?: string | null },
  user: AuthUser,
): Promise<boolean> {
  /* Editing is Write on Assessments; deactivating or bringing one back is
     Admin. Completing it is part of the work. */
  await requireOffice(user, "change an assessment", GOAL_ASSESSMENTS, "write");
  if (input.status !== undefined && input.status !== GOAL_STATUS.COMPLETED) {
    await requireOffice(user, "deactivate or reactivate an assessment");
  }
  const row = await repo.findGoalGroup(id);
  if (!row) return false;
  if (user.role === ROLE.CUSTOM) await assertCanRead(Number(row.kid_id), user);
  const goalsBefore = await repo.goalsInGroups([id]);
  const dueBefore = goalsBefore.reduce<Date | null>(
    (latest, goal) =>
      goal.due_date && (!latest || goal.due_date > latest)
        ? goal.due_date
        : latest,
    null,
  );
  await repo.updateGoalGroup(id, {
    ...(input.title !== undefined ? { title: input.title } : {}),
    ...(input.status !== undefined ? { status: input.status } : {}),
  });

  if (input.status !== undefined || input.due_date !== undefined) {
    for (const goal of await repo.goalsInGroups([id])) {
      await repo.updateStudentGoal(Number(goal.id), {
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.due_date !== undefined
          ? { due_date: input.due_date ? parseDay(input.due_date) : null }
          : {}),
      });
    }
  }

  const fields: FieldChange[] = [
    ...auditDiff(
      { title: row.title },
      input.title !== undefined ? { title: input.title } : {},
    ),
    ...(input.status !== undefined
      ? statusChange(row.status, input.status)
      : []),
    ...(input.due_date !== undefined
      ? auditDiff(
          { due_date: dueBefore ? isoDay(dueBefore) : null },
          { due_date: input.due_date || null },
        )
      : []),
  ];
  if (fields.length > 0) {
    await logActivity({
      actorId: user.id,
      model: "GoalAssessment",
      modelId: id,
      action: "updated",
      changes: { fields },
    });
  }
  return true;
}

/** Removes an assessment and every goal under it. */
export async function deleteGoalGroup(
  id: number,
  user: AuthUser,
): Promise<boolean> {
  await requireOffice(user, "remove an assessment");
  const row = await repo.findGoalGroup(id);
  if (row && user.role === ROLE.CUSTOM) {
    await assertCanRead(Number(row.kid_id), user);
  }
  const removed = await repo.softDeleteGoalGroup(id, user.id);
  if (removed && row) {
    await logActivity({
      actorId: user.id,
      model: "GoalAssessment",
      modelId: id,
      action: "deleted",
      changes: {
        fields: [{ field: "title", label: "Title", from: null, to: row.title }],
      },
    });
  }
  return removed;
}

async function promptLevelMap(): Promise<Map<string, number>> {
  const rows = await repo.promptLevels();
  return new Map(rows.map((r) => [r.code, r.score]));
}

export async function getStudentGoal(
  id: number,
  user: AuthUser,
): Promise<StudentGoalDetail | null> {
  const row = await repo.findStudentGoal(id);
  if (!row) return null;
  await assertCanRead(Number(row.kid_id), user);

  const [template, names, levelRows, entries] = await Promise.all([
    repo.templateOfGoal(Number(row.template_id)),
    repo.kidNames([Number(row.kid_id)]),
    repo.promptLevels(),
    repo.allEntries(id),
  ]);
  const items = await repo.templateItems(Number(row.template_id));
  const levels = new Map(levelRows.map((r) => [r.code, r.score]));
  const name = names.get(Number(row.kid_id)) ?? "";

  return {
    id: Number(row.id),
    kid_id: Number(row.kid_id),
    group_id: row.group_id === null ? null : Number(row.group_id),
    student_name: name || null,
    template_id: Number(row.template_id),
    template_name: template?.name ?? "Goal",
    goal_type: template?.goal_type ?? GOAL_TYPE.LESSON_COUNT,
    statement:
      row.statement_override ??
      buildStatement(template?.statement_template ?? null, {
        student: name,
        target: row.target,
        unit: row.unit,
        due: row.due_date,
      }),
    target: row.target,
    unit: row.unit,
    start_date: isoDay(row.start_date),
    due_date: row.due_date ? isoDay(row.due_date) : null,
    status: row.status,
    mastery_threshold: template?.mastery_threshold ?? 80,
    mastery_days: template?.mastery_days ?? 0,
    progress: progressOf(row, entries, levels, masteryOf(template)),
    items: items.map(mapItem),
    prompt_levels: levelRows.map((r) => ({
      code: r.code,
      label: r.label,
      score: r.score,
    })),
  };
}

/**
 * One week of one goal — Monday to Friday, as the paper sheet has it.
 *
 * Worked out, not stored: the week is a pair of dates and everything recorded
 * between them. Moving a due date, or reading a week from last term, costs one
 * query and creates nothing.
 */
export async function getWeek(
  studentGoalId: number,
  date: string | undefined,
  user: AuthUser,
): Promise<GoalWeek | null> {
  const goal = await repo.findStudentGoal(studentGoalId);
  if (!goal) return null;
  await assertCanRead(Number(goal.kid_id), user, GOAL_WEEK);

  const anchor = date ? parseDay(date) : today();
  const monday = mondayOf(anchor);
  const friday = addDays(monday, 4);

  const [template, levelRows, entries] = await Promise.all([
    repo.templateOfGoal(Number(goal.template_id)),
    repo.promptLevels(),
    repo.entriesBetween(studentGoalId, monday, addDays(monday, 6)),
  ]);
  const levels = new Map(levelRows.map((r) => [r.code, r.score]));

  const days: GoalDay[] = WEEKDAYS.map((weekday, index) => {
    const day = addDays(monday, index);
    const key = isoDay(day);
    const dayEntries = entries.filter((e) => isoDay(e.entry_date) === key);
    return {
      date: key,
      weekday,
      entries: dayEntries.map((e) => ({
        item_id: e.item_id === null ? null : Number(e.item_id),
        attempt_no: e.attempt_no,
        prompt_code: e.prompt_code,
        number_value: e.number_value === null ? null : Number(e.number_value),
        text_value: e.text_value,
        field_key: e.field_key,
      })),
      score_pct: scoreOf(dayEntries, levels),
    };
  });

  const weekScore = scoreOf(
    entries.filter((e) => e.entry_date <= friday),
    levels,
  );
  const threshold = template?.mastery_threshold ?? 80;

  return {
    week_of: isoDay(monday),
    days,
    score_pct: weekScore,
    completed: completedCount(entries),
    mastered: weekScore != null && weekScore >= threshold,
  };
}

/**
 * A student's whole week, every goal on one sheet.
 *
 * This is the packet the school actually keeps: one document per child per
 * week, with each goal's Monday-to-Friday grid one after another — not a page
 * per goal that somebody has to go and find. Reading it back the same way is
 * what makes the app a replacement for the paper rather than a second place to
 * look.
 *
 * IXL comes last, always. On the school's own sheet the lesson count is
 * appended at the end of every child's week and filled in as the week closes,
 * so it is ordered that way here rather than left to the order goals happened
 * to be assigned in.
 */
/**
 * A day the student does not attend, as the weekly sheet shows it. A label
 * only, never a status code: the day editor seeds its status from the code,
 * and recording work on such a day (the child came anyway) must not save it
 * as a day off.
 */
const NOT_SCHEDULED_LABEL = "Not scheduled";

export async function getStudentWeek(
  kidId: number,
  date: string | undefined,
  user: AuthUser,
): Promise<StudentWeekSheet> {
  await assertCanRead(kidId, user, GOAL_WEEK);

  const anchorDay = date ? parseDay(date) : today();
  const monday = mondayOf(anchorDay);

  const [goals, names, levelRows, statuses, absences, locked] =
    await Promise.all([
      repo.studentGoals(kidId, GOAL_STATUS.ACTIVE),
      repo.kidNames([kidId]),
      repo.promptLevels(),
      repo.dayStatuses(),
      attendanceRepo.absentDaysForKid(
        kidId,
        isoDay(monday),
        isoDay(addDays(monday, 4)),
      ),
      lockedThrough(user),
    ]);
  const levels = new Map(levelRows.map((r) => [r.code, r.score]));
  const statusLabel = new Map(statuses.map((s) => [s.code, s.label]));

  /* Who saved each day, and every version it replaced, for the whole week. */
  const saves = await repo.entryHistoryBetween(
    goals.map((g) => Number(g.id)),
    monday,
    addDays(monday, 6),
  );
  const saverNames = await userNamesByIds(
    saves.map((s) => (s.recorded_by === null ? null : Number(s.recorded_by))),
  );
  const historyOf = (goalId: number, date: string) => {
    const seen = new Map<
      string,
      { by: string | null; at: string; current: boolean }
    >();
    for (const save of saves) {
      if (Number(save.student_goal_id) !== goalId) continue;
      if (isoDay(save.entry_date) !== date || !save.created_at) continue;
      const at = save.created_at.toISOString().slice(0, 19);
      const by =
        save.recorded_by === null
          ? null
          : (saverNames.get(Number(save.recorded_by)) ?? null);
      const key = `${at}|${by ?? ""}`;
      const current = save.deleted_at === null;
      const found = seen.get(key);
      seen.set(key, {
        by,
        at: `${at}Z`,
        current: current || Boolean(found?.current),
      });
    }
    return [...seen.values()].sort((a, b) => b.at.localeCompare(a.at));
  };
  /*
   * A day the child was marked absent is a day off on the sheet too.
   *
   * Read from attendance rather than written into the goals, so marking the
   * child present again undoes it, and anything a teacher did record for that
   * day still wins.
   */
  const absentDays = new Set(absences);
  const absentLabel = statusLabel.get(ABSENT_DAY_STATUS) ?? "Absent";
  /* A day the child does not attend reads as one too, so the empty cell is not
     mistaken for work still to do. Anything recorded that day still wins. */
  const attendDays = (await attendanceRepo.kidAttendDays(kidId))?.attend_days;

  /*
   * The packet a goal belongs to, for the heading above its grid.
   *
   * A child's week is read one assessment at a time — that is how the paper is
   * laid out — so the goals are grouped under the title they were given under.
   */
  const groupTitles = new Map<number, string>();
  for (const id of new Set(
    goals
      .map((goal) => (goal.group_id === null ? 0 : Number(goal.group_id)))
      .filter((id) => id > 0),
  )) {
    const group = await repo.findGoalGroup(id);
    if (group) groupTitles.set(id, group.title);
  }

  const sheets: WeekGoalSheet[] = [];
  for (const goal of goals) {
    const [template, items, entries] = await Promise.all([
      repo.templateOfGoal(Number(goal.template_id)),
      repo.templateItems(Number(goal.template_id)),
      repo.entriesBetween(Number(goal.id), monday, addDays(monday, 6)),
    ]);

    const days: GoalDay[] = WEEKDAYS.map((weekday, index) => {
      const day = addDays(monday, index);
      const key = isoDay(day);
      const dayEntries = entries.filter((e) => isoDay(e.entry_date) === key);
      const off = dayEntries.find((e) => e.day_status);
      if (dayEntries.length === 0 && absentDays.has(key)) {
        return {
          date: key,
          weekday,
          entries: [],
          day_status: ABSENT_DAY_STATUS,
          day_status_label: absentLabel,
          score_pct: null,
          history: historyOf(Number(goal.id), key),
        };
      }
      if (dayEntries.length === 0 && !attendsOn(attendDays, key)) {
        return {
          date: key,
          weekday,
          entries: [],
          day_status: null,
          day_status_label: NOT_SCHEDULED_LABEL,
          score_pct: null,
          history: historyOf(Number(goal.id), key),
        };
      }
      return {
        date: key,
        weekday,
        entries: dayEntries.map((e) => ({
          item_id: e.item_id === null ? null : Number(e.item_id),
          attempt_no: e.attempt_no,
          prompt_code: e.prompt_code,
          number_value: e.number_value === null ? null : Number(e.number_value),
          text_value: e.text_value,
          field_key: e.field_key,
        })),
        day_status: off?.day_status ?? null,
        day_status_label: off?.day_status
          ? (statusLabel.get(off.day_status) ?? off.day_status)
          : null,
        score_pct: scoreOf(dayEntries, levels),
        history: historyOf(Number(goal.id), key),
      };
    });

    sheets.push({
      student_goal_id: Number(goal.id),
      group_id: goal.group_id === null ? null : Number(goal.group_id),
      group_title: goal.group_id
        ? (groupTitles.get(Number(goal.group_id)) ?? null)
        : null,
      goal_type: template?.goal_type ?? GOAL_TYPE.LESSON_COUNT,
      is_fixed: template?.is_fixed === 1,
      template_name: template?.name ?? "Goal",
      statement:
        goal.statement_override ??
        buildStatement(template?.statement_template ?? null, {
          student: names.get(kidId) ?? "",
          target: goal.target,
          unit: goal.unit,
          due: goal.due_date,
        }),
      items: items.map(mapItem),
      days,
    });
  }

  /*
   * The fixed goal goes at the end of the sheet.
   *
   * IXL is filled in at the end of the week, so it is printed after everything
   * that was worked on daily — the same order as the school's paper packet.
   */
  sheets.sort((a, b) => {
    const group = (sheet: WeekGoalSheet) => sheet.group_id ?? 0;
    const last = (sheet: WeekGoalSheet) => (sheet.is_fixed ? 1 : 0);
    return (
      group(a) - group(b) ||
      last(a) - last(b) ||
      a.student_goal_id - b.student_goal_id
    );
  });

  return {
    kid_id: kidId,
    student_name: names.get(kidId) ?? null,
    week_of: isoDay(monday),
    student_grade: await repo.kidGrade(kidId),
    prompt_levels: levelRows.map((r) => ({
      code: r.code,
      label: r.label,
      score: r.score,
      min_average: r.min_average,
    })),
    day_statuses: statuses.map((s) => ({ code: s.code, label: s.label })),
    goals: sheets,
    locked_through: locked ? isoDay(locked) : null,
  };
}

/* --------------------------------- writing --------------------------------- */

/**
 * Saving a day.
 *
 * Staff only: a parent reads this module and never writes to it. The whole day
 * for that item is replaced, so the form and the record always agree.
 */
export async function saveDay(
  input: SaveDayInput,
  user: AuthUser,
): Promise<boolean> {
  if (user.role === ROLE.PARENT) {
    throw new ApiError("Only school staff can record an assessment.", 403);
  }

  const goal = await repo.findStudentGoal(input.student_goal_id);
  if (!goal) return false;
  await assertCanRead(Number(goal.kid_id), user, GOAL_WEEK);
  if (goal.status !== GOAL_STATUS.ACTIVE) {
    throw new ApiError("That goal is not being worked on any more.", 422);
  }
  const locked = await lockedThrough(user);
  if (locked && parseDay(input.date) <= locked) {
    throw new ApiError(
      "That quarter is closed. Ask the school office to change it.",
      403,
    );
  }

  const entries: repo.EntryWrite[] = [];

  /*
   * A day off is a record, not an absence of one.
   *
   * One row saying why, and nothing else: the report prints the word and every
   * average steps over it.
   */
  if (input.day_status) {
    entries.push({
      item_id: input.item_id ?? null,
      attempt_no: 0,
      prompt_code: null,
      number_value: null,
      text_value: null,
      field_key: null,
      day_status: input.day_status,
    });
  } else {
    for (const attempt of input.attempts) {
      // An attempt with nothing in it is not an attempt — it is a blank box.
      if (
        !attempt.prompt_code &&
        attempt.number_value == null &&
        !attempt.text_value
      ) {
        continue;
      }
      entries.push({
        item_id: input.item_id ?? null,
        attempt_no: attempt.attempt_no,
        prompt_code: attempt.prompt_code ?? null,
        number_value: attempt.number_value ?? null,
        text_value: attempt.text_value ?? null,
        field_key: null,
        day_status: null,
      });
    }

    for (const field of input.fields) {
      if (field.number_value == null && !field.text_value) continue;
      entries.push({
        item_id: input.item_id ?? null,
        // 0 marks a value that belongs to the day rather than to an attempt.
        attempt_no: 0,
        prompt_code: null,
        number_value: field.number_value ?? null,
        text_value: field.text_value ?? null,
        field_key: field.key,
        day_status: null,
      });
    }
  }

  await repo.replaceDay(
    input.student_goal_id,
    input.item_id ?? null,
    parseDay(input.date),
    entries,
    user.id,
  );
  return true;
}

/**
 * One day off for many students at once — "ABST" for everybody who was out,
 * "NO SCHOOL" for a class.
 *
 * Each assessment's goals that run on that day get the status, written the way
 * a single day's dialog writes it (every item cleared, one row saying why), and
 * through `saveDay`, so scope and the quarter lock are the same as one at a
 * time. A day that already has answers on it is left alone unless `overwrite`
 * says otherwise: marking it would erase them.
 */
export async function markDayStatus(
  input: {
    group_ids: number[];
    date: string;
    day_status: string;
    overwrite: boolean;
  },
  user: AuthUser,
): Promise<{ marked: number; skipped: number; students: number }> {
  if (user.role === ROLE.PARENT) {
    throw new ApiError("Only school staff can record an assessment.", 403);
  }
  const statuses = await repo.dayStatuses();
  const status = statuses.find((row) => row.code === input.day_status);
  if (!status) throw new ApiError("Choose a day status.", 422);

  const day = parseDay(input.date);
  const goals = (await repo.goalsInGroups(input.group_ids)).filter(
    (goal) =>
      goal.status === GOAL_STATUS.ACTIVE &&
      goal.start_date <= day &&
      (goal.due_date === null || goal.due_date >= day),
  );

  let marked = 0;
  let skipped = 0;
  const kids = new Set<number>();
  for (const goal of goals) {
    const existing = await repo.entriesBetween(Number(goal.id), day, day);
    if (existing.length > 0 && !input.overwrite) {
      skipped += 1;
      continue;
    }
    const items = await repo.templateItems(Number(goal.template_id));
    for (const item of items) {
      await saveDay(
        {
          student_goal_id: Number(goal.id),
          item_id: Number(item.id),
          date: input.date,
          attempts: [],
          fields: [],
        },
        user,
      );
    }
    await saveDay(
      {
        student_goal_id: Number(goal.id),
        item_id: null,
        date: input.date,
        attempts: [],
        fields: [],
        day_status: status.code,
      },
      user,
    );
    marked += 1;
    kids.add(Number(goal.kid_id));
  }

  for (const kidId of kids) {
    await logActivity({
      actorId: user.id,
      model: "GoalDayStatus",
      modelId: kidId,
      action: "updated",
      changes: {
        fields: [
          {
            field: "day_status",
            label: `Day ${input.date}`,
            from: null,
            to: status.label,
          },
        ],
      },
    });
  }
  return { marked, skipped, students: kids.size };
}

export async function updateStudentGoal(
  id: number,
  input: UpdateStudentGoalInput,
  user: AuthUser,
): Promise<boolean> {
  /* Editing is Write on Assessments; deactivating or bringing one back is
     Admin. Completing it is part of the work. */
  await requireOffice(
    user,
    "change a goal assignment",
    GOAL_ASSESSMENTS,
    "write",
  );
  if (input.status !== undefined && input.status !== GOAL_STATUS.COMPLETED) {
    await requireOffice(user, "deactivate or reactivate a goal");
  }
  const goal = await repo.findStudentGoal(id);
  if (!goal) return false;
  if (user.role === ROLE.CUSTOM) await assertCanRead(Number(goal.kid_id), user);

  const update = {
    ...(input.target !== undefined ? { target: input.target } : {}),
    ...(input.due_date !== undefined
      ? { due_date: input.due_date ? parseDay(input.due_date) : null }
      : {}),
    ...(input.statement_override !== undefined
      ? { statement_override: input.statement_override }
      : {}),
    ...(input.status !== undefined ? { status: input.status } : {}),
  };
  await repo.updateStudentGoal(id, update);
  const { status, ...rest } = update;
  const fields: FieldChange[] = [
    ...auditDiff(goal as unknown as Record<string, unknown>, rest),
    ...(status !== undefined ? statusChange(goal.status, status) : []),
  ];
  if (fields.length > 0) {
    await logActivity({
      actorId: user.id,
      model: "StudentGoal",
      modelId: id,
      action: "updated",
      changes: { fields },
    });
  }
  return true;
}

export async function deleteStudentGoal(
  id: number,
  user: AuthUser,
): Promise<boolean> {
  await requireOffice(user, "remove a goal from a student");
  if (user.role === ROLE.CUSTOM) {
    const goal = await repo.findStudentGoal(id);
    if (goal) await assertCanRead(Number(goal.kid_id), user);
  }
  const removed = await repo.softDeleteStudentGoal(id, user.id);
  if (removed) {
    await logActivity({
      actorId: user.id,
      model: "StudentGoal",
      modelId: id,
      action: "deleted",
    });
  }
  return removed;
}
