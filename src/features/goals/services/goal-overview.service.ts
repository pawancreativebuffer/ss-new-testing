import "server-only";

/**
 * The whole school's goals on one page — a year, its quarters, every child.
 *
 * Each number is the one the child's own report prints for the same span: a
 * day is the average of its attempts, an item is the average of its days, a
 * goal is the average of its items. A child's figure for a quarter is the
 * average of their goals', so one goal with many days does not drown the rest.
 */
import { ApiError } from "@/server/http";
import * as repo from "@/server/repositories/goals.repository";
import { userNamesByIds } from "@/server/repositories/recipients.repository";
import type { AuthUser } from "@/types";

import {
  attemptScores,
  averageOf,
  bandFor,
  buildStatement,
  dayPercent,
  isMastered,
  isoDay,
} from "../lib/goal-math";
import type { QuarterRef } from "./goal-report.service";
import {
  assertCanReadKid,
  promptLevelRows,
  readableKidIds,
} from "./goals.service";

/** One span's figure: its average, the prompt level that reads as, its days. */
export interface OverviewCell {
  average: number | null;
  prompt_level: string | null;
  /** Days with something scored on them. */
  days: number;
}

export interface OverviewGoal {
  id: number;
  name: string;
  /** The goal as written for this child. */
  statement: string;
  /** The assessment it was given under, and that assessment's title. */
  group_id: number | null;
  assessment: string | null;
  is_fixed: boolean;
  status: number;
  due_date: string | null;
  mastery_threshold: number;
  /** 0: the average decides; N: the latest N recorded days each reach it. */
  mastery_days: number;
  /** By the goal's own rule, over the year's entries. */
  mastered: boolean;
  /** Quarter id → that quarter's figure. */
  quarters: Record<number, OverviewCell>;
  year: OverviewCell;
  last_entry: string | null;
  /** Who saved that last entry — a member of staff's name. */
  last_entry_by: string | null;
}

/** One assessment of a child's, with its goals — the overview's middle level. */
export interface OverviewAssessment {
  /** Null for goals given outside any assessment. */
  id: number | null;
  title: string;
  /** GOAL_STATUS — working on, completed or deactivated; null without one. */
  status: number | null;
  /** When it was written, and by whom. */
  created_at: string | null;
  created_by: string | null;
  goals: OverviewGoal[];
  quarters: Record<number, OverviewCell>;
  year: OverviewCell;
  last_entry: string | null;
  /** Who saved that last entry — a member of staff's name. */
  last_entry_by: string | null;
  mastered: number;
}

export interface OverviewStudent {
  kid_id: number;
  name: string;
  goals: OverviewGoal[];
  /** The same goals, under the assessments they were given in. */
  assessments: OverviewAssessment[];
  quarters: Record<number, OverviewCell>;
  year: OverviewCell;
  last_entry: string | null;
  /** Who saved that last entry — a member of staff's name. */
  last_entry_by: string | null;
  /** Goals whose year average has reached their mastery threshold. */
  mastered: number;
}

export interface GoalOverview {
  year: { id: number; name: string };
  quarters: QuarterRef[];
  students: OverviewStudent[];
}

type Entry = Awaited<ReturnType<typeof repo.entriesForGoalsBetween>>[number];
type Band = { code: string; min_average: number };

function scorable(entries: Entry[]) {
  return entries.map((e) => ({
    field_key: e.field_key,
    prompt_code: e.prompt_code,
    number_value: e.number_value === null ? null : Number(e.number_value),
    day_status: e.day_status,
  }));
}

/** A goal's figure over some entries, item by item as the report works it. */
function cellOf(entries: Entry[], scoreOf: Map<string, number>, bands: Band[]) {
  const byItemDay = new Map<string, Entry[]>();
  for (const entry of entries) {
    if (entry.item_id === null) continue;
    const key = `${entry.item_id}|${isoDay(entry.entry_date)}`;
    byItemDay.set(key, [...(byItemDay.get(key) ?? []), entry]);
  }

  const perItem = new Map<string, number[]>();
  const days = new Set<string>();
  for (const [key, dayEntries] of byItemDay) {
    const percent = dayPercent(attemptScores(scorable(dayEntries), scoreOf));
    if (percent == null) continue;
    const [item, day] = key.split("|") as [string, string];
    perItem.set(item, [...(perItem.get(item) ?? []), percent]);
    days.add(day);
  }

  const average = averageOf(
    [...perItem.values()]
      .map((values) => averageOf(values))
      .filter((a): a is number => a != null),
  );
  return {
    cell: { average, prompt_level: bandFor(average, bands), days: days.size },
    days,
  };
}

/** A child's figure: the average of their goals' figures, their days pooled. */
function combine(
  parts: { cell: OverviewCell; days: Set<string> }[],
  bands: Band[],
): OverviewCell {
  const average = averageOf(
    parts.map((p) => p.cell.average).filter((a): a is number => a != null),
  );
  const days = new Set(parts.flatMap((p) => [...p.days]));
  return { average, prompt_level: bandFor(average, bands), days: days.size };
}

export async function goalOverview(
  yearId: number | null,
  user: AuthUser,
  /** One child only — their progress report. */
  kidId?: number,
): Promise<GoalOverview> {
  if (kidId !== undefined) await assertCanReadKid(kidId, user);
  const year = yearId
    ? (await repo.years()).find((y) => Number(y.id) === yearId)
    : await repo.defaultYear();
  if (!year) {
    throw new ApiError(
      "No school year is set up yet. Add one under Goal Setup → School years.",
      404,
    );
  }

  const quarterRows = await repo.quarters(Number(year.id));
  if (quarterRows.length === 0) {
    throw new ApiError(
      `${year.name} has no quarters yet. Add them under Goal Setup → School years.`,
      404,
    );
  }
  const quarters: QuarterRef[] = quarterRows.map((q) => ({
    id: Number(q.id),
    name: q.name,
    start_date: isoDay(q.start_date),
    end_date: isoDay(q.end_date),
  }));
  const from = quarterRows[0]!.start_date;
  const to = quarterRows.reduce(
    (last, q) => (q.end_date > last ? q.end_date : last),
    quarterRows[0]!.end_date,
  );

  const scope = kidId !== undefined ? [kidId] : await readableKidIds(user);
  const goals = await repo.goalsOverlapping(from, to, scope);
  const goalIds = goals.map((g) => Number(g.id));

  const [names, templates, groups, levels, entries] = await Promise.all([
    repo.kidNames(goals.map((g) => Number(g.kid_id))),
    repo.templatesByIds(goals.map((g) => Number(g.template_id))),
    repo.groupTitles(
      goals.flatMap((g) => (g.group_id === null ? [] : [Number(g.group_id)])),
    ),
    promptLevelRows(),
    repo.entriesForGoalsBetween(goalIds, from, to),
  ]);

  /*
   * The latest save on each goal, and who made it — by the day it is for,
   * then by when it was saved. Only names of staff go out, to the same people
   * who could already read these records.
   */
  const lastOf = new Map<
    number,
    { date: Date; at: Date | null; by: number | null }
  >();
  for (const entry of entries) {
    const goalId = Number(entry.student_goal_id);
    const held = lastOf.get(goalId);
    const later =
      !held ||
      entry.entry_date > held.date ||
      (entry.entry_date.getTime() === held.date.getTime() &&
        (entry.created_at?.getTime() ?? 0) > (held.at?.getTime() ?? 0));
    if (later) {
      lastOf.set(goalId, {
        date: entry.entry_date,
        at: entry.created_at,
        by: entry.recorded_by === null ? null : Number(entry.recorded_by),
      });
    }
  }
  const people = await userNamesByIds([
    ...[...lastOf.values()].map((last) => last.by),
    ...[...groups.values()].map((group) => group.created_by),
  ]);
  const nameOf = (id: number | null | undefined) =>
    id ? (people.get(id) ?? null) : null;
  /* The most recent of some goals' last entries, as date and name. */
  const latestOf = (list: OverviewGoal[]) => {
    const latest = list
      .filter((goal) => goal.last_entry !== null)
      .sort(
        (a, b) =>
          b.last_entry!.localeCompare(a.last_entry!) ||
          (lastOf.get(b.id)?.at?.getTime() ?? 0) -
            (lastOf.get(a.id)?.at?.getTime() ?? 0),
      )[0];
    return {
      last_entry: latest?.last_entry ?? null,
      last_entry_by: latest?.last_entry_by ?? null,
    };
  };

  const scoreOf = new Map(levels.map((l) => [l.code, l.score]));
  const bands = levels.map((l) => ({
    code: l.code,
    min_average: l.min_average,
  }));

  const byGoal = new Map<number, Entry[]>();
  for (const entry of entries) {
    const id = Number(entry.student_goal_id);
    byGoal.set(id, [...(byGoal.get(id) ?? []), entry]);
  }

  type Part = { cell: OverviewCell; days: Set<string> };
  type KidBucket = {
    goals: OverviewGoal[];
    perQuarter: Map<number, Part[]>;
    perYear: Part[];
  };
  const byKid = new Map<number, KidBucket>();
  /* Each goal's own parts, so an assessment can be added up the same way a
     child is: the average of its goals', their days pooled. */
  const partsOf = new Map<
    number,
    { quarters: Map<number, Part>; year: Part }
  >();

  for (const goal of goals) {
    const kidId = Number(goal.kid_id);
    const template = templates.get(Number(goal.template_id));
    const goalEntries = byGoal.get(Number(goal.id)) ?? [];
    const kid: KidBucket = byKid.get(kidId) ?? {
      goals: [],
      perQuarter: new Map(),
      perYear: [],
    };

    const quarterCells: Record<number, OverviewCell> = {};
    const goalParts = new Map<number, Part>();
    for (const q of quarterRows) {
      const part = cellOf(
        goalEntries.filter(
          (e) => e.entry_date >= q.start_date && e.entry_date <= q.end_date,
        ),
        scoreOf,
        bands,
      );
      quarterCells[Number(q.id)] = part.cell;
      goalParts.set(Number(q.id), part);
      kid.perQuarter.set(Number(q.id), [
        ...(kid.perQuarter.get(Number(q.id)) ?? []),
        part,
      ]);
    }
    const yearPart = cellOf(goalEntries, scoreOf, bands);
    const byDate = new Map<string, Entry[]>();
    for (const e of goalEntries) {
      const key = isoDay(e.entry_date);
      byDate.set(key, [...(byDate.get(key) ?? []), e]);
    }
    const dayScores = [...byDate].flatMap(([date, dayEntries]) => {
      const percent = dayPercent(attemptScores(scorable(dayEntries), scoreOf));
      return percent == null ? [] : [{ date, percent }];
    });
    const threshold = template?.mastery_threshold ?? 80;
    const streak = template?.mastery_days ?? 0;
    kid.perYear.push(yearPart);
    partsOf.set(Number(goal.id), { quarters: goalParts, year: yearPart });

    const last = goalEntries.reduce<Date | null>(
      (found, e) =>
        found === null || e.entry_date > found ? e.entry_date : found,
      null,
    );

    kid.goals.push({
      id: Number(goal.id),
      name: template?.name ?? "Goal",
      statement:
        goal.statement_override ??
        buildStatement(template?.statement_template ?? null, {
          student: names.get(kidId) ?? "",
          target: goal.target,
          unit: goal.unit,
          due: goal.due_date,
        }),
      group_id: goal.group_id === null ? null : Number(goal.group_id),
      assessment:
        goal.group_id === null
          ? null
          : (groups.get(Number(goal.group_id))?.title ?? null),
      is_fixed: template?.is_fixed === 1,
      status: goal.status,
      due_date: goal.due_date ? isoDay(goal.due_date) : null,
      mastery_threshold: threshold,
      mastery_days: streak,
      mastered: isMastered({
        average: yearPart.cell.average,
        days: dayScores,
        threshold,
        streak,
      }),
      quarters: quarterCells,
      year: yearPart.cell,
      last_entry: last ? isoDay(last) : null,
      last_entry_by: nameOf(lastOf.get(Number(goal.id))?.by),
    });
    byKid.set(kidId, kid);
  }

  const students: OverviewStudent[] = [...byKid.entries()].map(
    ([kidId, kid]) => {
      const quarterCells: Record<number, OverviewCell> = {};
      for (const q of quarterRows) {
        quarterCells[Number(q.id)] = combine(
          kid.perQuarter.get(Number(q.id)) ?? [],
          bands,
        );
      }
      // The fixed goal (IXL) is printed last, as on every sheet.
      kid.goals.sort(
        (a, b) => Number(a.is_fixed) - Number(b.is_fixed) || a.id - b.id,
      );
      /* The assessments, newest first, each added up from its own goals. */
      const byGroup = new Map<number | null, OverviewGoal[]>();
      for (const goal of kid.goals) {
        byGroup.set(goal.group_id, [
          ...(byGroup.get(goal.group_id) ?? []),
          goal,
        ]);
      }
      const assessments: OverviewAssessment[] = [...byGroup.entries()]
        .map(([groupId, groupGoals]) => {
          const cells: Record<number, OverviewCell> = {};
          for (const q of quarterRows) {
            cells[Number(q.id)] = combine(
              groupGoals.flatMap((g) => {
                const part = partsOf.get(g.id)?.quarters.get(Number(q.id));
                return part ? [part] : [];
              }),
              bands,
            );
          }
          return {
            id: groupId,
            title: groupGoals[0]?.assessment ?? "Without an assessment",
            status:
              groupId === null ? null : (groups.get(groupId)?.status ?? null),
            created_at:
              groupId === null
                ? null
                : (groups.get(groupId)?.created_at?.toISOString() ?? null),
            created_by:
              groupId === null ? null : nameOf(groups.get(groupId)?.created_by),
            goals: groupGoals,
            quarters: cells,
            year: combine(
              groupGoals.flatMap((g) => {
                const part = partsOf.get(g.id)?.year;
                return part ? [part] : [];
              }),
              bands,
            ),
            ...latestOf(groupGoals),
            mastered: groupGoals.filter((g) => g.mastered).length,
          };
        })
        .sort((a, b) => (b.id ?? 0) - (a.id ?? 0));

      return {
        kid_id: kidId,
        name: names.get(kidId) || "—",
        goals: kid.goals,
        assessments,
        quarters: quarterCells,
        year: combine(kid.perYear, bands),
        ...latestOf(kid.goals),
        mastered: kid.goals.filter((g) => g.mastered).length,
      };
    },
  );
  students.sort((a, b) => a.name.localeCompare(b.name));

  return {
    year: { id: Number(year.id), name: year.name },
    quarters,
    students,
  };
}
