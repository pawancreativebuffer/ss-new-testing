import "server-only";

/**
 * The report the school already keeps, built from what the app records.
 *
 * The shape is not ours: it is the workbook the school has kept for years —
 * one sheet per goal, four quarter blocks side by side, a row per day, a column
 * per item, and under each column an AVERAGE and the PROMPT LEVEL that average
 * falls into. Nothing here invents a number that is not on that paper.
 *
 * Every value is worked out from the attempts, so a quarter read today and the
 * same quarter read next year say the same thing.
 */
import { ApiError } from "@/server/http";
import * as attendanceRepo from "@/server/repositories/attendance.repository";
import * as repo from "@/server/repositories/goals.repository";
import { userNamesByIds } from "@/server/repositories/recipients.repository";
import type { AuthUser } from "@/types";

import {
  addDays,
  attemptScores,
  averageOf,
  bandFor,
  buildStatement,
  dayPercent,
  isoDay,
  parseDay,
  today,
} from "../lib/goal-math";
import { assertCanReadKid, promptLevelRows } from "./goals.service";

export interface QuarterRef {
  id: number;
  name: string;
  start_date: string;
  end_date: string;
}

/** One line of the block: a date, and what each column says that day. */
export interface ReportRow {
  date: string;
  /** Item id → the day's percentage, or null when there is none. */
  values: Record<number, number | null>;
  /** Set when the day says why instead: "NO SCHOOL", "ABST", "Field trip"… */
  day_status: string | null;
  /** The extra values recorded that day, such as the IXL lesson and grade. */
  fields: Record<string, string>;
  /**
   * Who saved each item's answer that day, and when — the record a reviewer
   * asks for. Keyed by item id; `day` is the day status, when one was saved.
   * Only staff names; read by the same people who can read the record.
   */
  saved: Record<number, SavedBy>;
  day_saved: SavedBy | null;
}

export interface SavedBy {
  by: string | null;
  /** ISO timestamp of the save. */
  at: string | null;
}

export interface ReportColumn {
  item_id: number;
  title: string;
  /** The column's own AVERAGE, as the sheet computes it. */
  average: number | null;
  /** That average read back as a prompt level. */
  prompt_level: string | null;
}

export interface QuarterReport {
  quarter: QuarterRef;
  columns: ReportColumn[];
  rows: ReportRow[];
  /** The block's overall average across its columns, and its prompt level. */
  average: number | null;
  prompt_level: string | null;
  /** How many days were recorded, and how many said why they were not. */
  days_recorded: number;
  days_missed: number;
}

export interface GoalReport {
  student_goal_id: number;
  /** Whose record this is — for the access log, never shown on the sheet. */
  kid_id: number;
  student_name: string | null;
  goal_name: string;
  goal_type: string;
  /** On every child's sheet and printed last — the packet's order follows it. */
  is_fixed: boolean;
  statement: string;
  target: number | null;
  unit: string | null;
  due_date: string | null;
  quarters: QuarterReport[];
}

/**
 * The quarters to report on.
 *
 * The school writes its year down once (`goal_quarters`). Until it has, the
 * goal's own span stands in as a single block, so a report is never empty just
 * because nobody has filled in the calendar yet.
 */
async function quartersFor(goal: {
  start_date: Date;
  due_date: Date | null;
}): Promise<QuarterRef[]> {
  const rows = await repo.quarters(null);

  /*
   * The year this goal was worked in, not the year being taught now.
   *
   * A goal that ran through 2025–26 keeps being read through 2025–26's dates,
   * however many years are written down afterwards — which is the whole reason
   * a year is a record of its own. Only quarters that overlap the goal's own
   * span are kept, so a goal never grows blocks it never lived in.
   */
  const from = goal.start_date;
  const to = goal.due_date ?? new Date();
  const overlapping = rows.filter(
    (q) => q.start_date <= to && q.end_date >= from,
  );
  const chosen = overlapping.length > 0 ? overlapping : [];

  if (chosen.length > 0) {
    return chosen
      .map((q) => ({
        id: Number(q.id),
        name: q.name,
        start_date: isoDay(q.start_date),
        end_date: isoDay(q.end_date),
      }))
      .sort((a, b) => a.start_date.localeCompare(b.start_date));
  }

  // Nothing written down that covers it — the goal's own span stands in, so a
  // report is never empty just because nobody has filled in the calendar.
  return [
    {
      id: 0,
      name: "All",
      start_date: isoDay(goal.start_date),
      end_date: isoDay(goal.due_date ?? new Date()),
    },
  ];
}

/** The whole report for one assigned goal, quarter by quarter. */
export async function buildGoalReport(
  studentGoalId: number,
  user: AuthUser,
): Promise<GoalReport | null> {
  const goal = await repo.findStudentGoal(studentGoalId);
  if (!goal) return null;
  await assertCanReadKid(Number(goal.kid_id), user);

  const [template, names, levels, items, entries, statuses] = await Promise.all(
    [
      repo.templateOfGoal(Number(goal.template_id)),
      repo.kidNames([Number(goal.kid_id)]),
      promptLevelRows(),
      repo.templateItems(Number(goal.template_id)),
      repo.allEntries(studentGoalId),
      repo.dayStatuses(),
    ],
  );

  /*
   * Columns the school has since dropped still belong in the year they were
   * worked in — otherwise a quarter read next year would quietly lose one and
   * its averages would change. Anything with an entry against it is kept.
   */
  const liveIds = new Set(items.map((item) => Number(item.id)));
  const retiredIds = [
    ...new Set(
      entries
        .map((entry) => Number(entry.item_id))
        .filter((id) => Number.isFinite(id) && id > 0 && !liveIds.has(id)),
    ),
  ];
  const allItems = [...items, ...(await repo.itemsByIds(retiredIds))].sort(
    (a, b) => a.sort_order - b.sort_order || Number(a.id) - Number(b.id),
  );

  const statusLabel = new Map(statuses.map((s) => [s.code, s.label]));
  const savers = await userNamesByIds(
    entries.map((e) => (e.recorded_by === null ? null : Number(e.recorded_by))),
  );
  /* The latest save among some entries — they are saved a day and item at a
     time, so these share one author and one moment. */
  const savedOf = (list: typeof entries): SavedBy | null => {
    const latest = list.reduce<(typeof entries)[number] | null>(
      (found, e) =>
        found === null ||
        (e.created_at?.getTime() ?? 0) > (found.created_at?.getTime() ?? 0)
          ? e
          : found,
      null,
    );
    if (!latest) return null;
    return {
      by:
        latest.recorded_by === null
          ? null
          : (savers.get(Number(latest.recorded_by)) ?? null),
      at: latest.created_at ? latest.created_at.toISOString() : null,
    };
  };
  const scoreOf = new Map(levels.map((l) => [l.code, l.score]));
  const bands = levels.map((l) => ({
    code: l.code,
    min_average: l.min_average,
  }));
  const name = names.get(Number(goal.kid_id)) ?? "";

  const quarters = await quartersFor(goal);
  const blocks: QuarterReport[] = [];

  const now = today();
  const goalStart = goal.start_date;

  for (const quarter of quarters) {
    const from = parseDay(quarter.start_date);
    const to = parseDay(quarter.end_date);
    const inRange = entries.filter(
      (e) => e.entry_date >= from && e.entry_date <= to,
    );

    /*
     * The columns this quarter was actually worked in.
     *
     * On the school's sheet a quarter carries the skills the child was on at
     * the time — money starts with three identification columns and only later
     * gains the matching ones — so a block shows what was worked on in it,
     * never the whole list with empty columns beside it. The quarter running
     * now is the exception: it shows everything, because those are the boxes
     * still waiting to be filled.
     */
    const worked = new Set(
      inRange
        .filter((e) => e.item_id !== null && e.day_status === null)
        .map((e) => Number(e.item_id)),
    );
    const isCurrentOrAhead = to >= now;
    const blockItems =
      isCurrentOrAhead || worked.size === 0
        ? allItems.filter(
            (item) => item.deleted_at === null || worked.has(Number(item.id)),
          )
        : allItems.filter((item) => worked.has(Number(item.id)));

    /*
     * A row per school day, whether anything was recorded or not.
     *
     * The paper sheet has every Monday-to-Friday date printed down the page,
     * and a blank line is itself information — it says nobody wrote anything
     * that day. Days before the goal was given are left out; there was nothing
     * to record then.
     */
    const dates: string[] = [];
    /*
     * Start at the goal's own start date — or earlier, if something was
     * recorded before it. A date that was backdated by hand is still a day the
     * child worked, and a report that quietly left it out would not add up.
     */
    const earliest = inRange.reduce<Date | null>(
      (found, entry) =>
        found === null || entry.entry_date < found ? entry.entry_date : found,
      null,
    );
    let begin = from > goalStart ? from : goalStart;
    if (earliest && earliest < begin) begin = earliest;

    for (let day = begin; day <= to; day = addDays(day, 1)) {
      // 0 is Sunday and 6 is Saturday — the school does not meet on either.
      const weekday = day.getUTCDay();
      if (weekday === 0 || weekday === 6) continue;
      dates.push(isoDay(day));
    }
    const absentDays = new Set(
      dates.length > 0
        ? await attendanceRepo.absentDaysForKid(
            Number(goal.kid_id),
            dates[0]!,
            dates[dates.length - 1]!,
          )
        : [],
    );

    const rows: ReportRow[] = [];
    const perItem = new Map<number, number[]>();
    let missed = 0;
    let recorded = 0;

    for (const date of dates) {
      const dayEntries = inRange.filter((e) => isoDay(e.entry_date) === date);
      const off = dayEntries.find((e) => e.day_status);
      const values: Record<number, number | null> = {};
      const fields: Record<string, string> = {};
      const saved: Record<number, SavedBy> = {};
      let hasValue = false;

      for (const item of blockItems) {
        const id = Number(item.id);
        const attempts = attemptScores(
          dayEntries
            .filter((e) => Number(e.item_id) === id)
            .map((e) => ({
              field_key: e.field_key,
              prompt_code: e.prompt_code,
              number_value:
                e.number_value === null ? null : Number(e.number_value),
              day_status: e.day_status,
            })),
          scoreOf,
        );

        const percent = dayPercent(attempts);
        values[id] = percent;
        const who = savedOf(dayEntries.filter((e) => Number(e.item_id) === id));
        if (who) saved[id] = who;
        if (percent != null) {
          hasValue = true;
          perItem.set(id, [...(perItem.get(id) ?? []), percent]);
        }
      }

      for (const entry of dayEntries) {
        if (entry.field_key) {
          fields[entry.field_key] =
            entry.text_value ??
            (entry.number_value != null ? String(entry.number_value) : "");
        }
      }

      /* A day the child was marked absent and nothing was recorded reads as
         the school's own word for it, the same as on the week sheet. */
      const absent = dayEntries.length === 0 && absentDays.has(date);
      if (off || absent) missed += 1;
      if (hasValue) recorded += 1;
      rows.push({
        date,
        values,
        day_status: off?.day_status
          ? (statusLabel.get(off.day_status) ?? off.day_status)
          : absent
            ? (statusLabel.get("absent") ?? "Absent")
            : null,
        fields,
        saved,
        day_saved: off ? savedOf(dayEntries.filter((e) => e.day_status)) : null,
      });
    }

    const columns: ReportColumn[] = blockItems.map((item) => {
      const average = averageOf(perItem.get(Number(item.id)) ?? []);
      return {
        item_id: Number(item.id),
        title: item.title,
        average,
        prompt_level: bandFor(average, bands),
      };
    });

    /*
     * The block's own average is the average of its columns, not of every
     * number in it — which is what `=AVERAGE(O50:T50)` does at the foot of the
     * school's sheet. A column with more days does not get more say.
     */
    const columnAverages = columns
      .map((c) => c.average)
      .filter((a): a is number => a != null);
    const blockAverage = averageOf(columnAverages);

    blocks.push({
      quarter,
      columns,
      rows,
      average: blockAverage,
      prompt_level: bandFor(blockAverage, bands),
      days_recorded: recorded,
      days_missed: missed,
    });
  }

  return {
    student_goal_id: studentGoalId,
    kid_id: Number(goal.kid_id),
    student_name: name || null,
    goal_name: template?.name ?? "Goal",
    goal_type: template?.goal_type ?? "",
    is_fixed: template?.is_fixed === 1,
    statement:
      goal.statement_override ??
      buildStatement(template?.statement_template ?? null, {
        student: name,
        target: goal.target,
        unit: goal.unit,
        due: goal.due_date,
      }),
    target: goal.target,
    unit: goal.unit,
    due_date: goal.due_date ? isoDay(goal.due_date) : null,
    quarters: blocks,
  };
}

/**
 * The report as the school's own workbook — one sheet per goal.
 *
 * Laid out the way the paper is: the quarters side by side, a date column at
 * the head of each block, a column per item, and AVERAGE + PROMPT LEVEL under
 * them. Anybody who has used the spreadsheet can read this without being told.
 */
export async function exportGoalReports(
  studentGoalIds: number[],
  user: AuthUser,
): Promise<{ filename: string; buffer: Buffer }> {
  if (studentGoalIds.length === 0) {
    throw new ApiError("Choose at least one goal to export.", 422);
  }

  // Loaded here rather than at the top: `exceljs` is heavy and only this one
  // request needs it.
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  workbook.created = new Date();

  const reports: GoalReport[] = [];
  for (const id of studentGoalIds) {
    const report = await buildGoalReport(id, user);
    if (report) reports.push(report);
  }

  /*
   * IXL last, however the caller asked for them.
   *
   * The school's packet ends with the lesson count — it is filled in at the end
   * of the week, after everything that was worked on daily — so the workbook is
   * ordered the same way and reads like the paper it replaces.
   */
  reports.sort((a, b) => (a.is_fixed ? 1 : 0) - (b.is_fixed ? 1 : 0));

  /*
   * The school's own layout, cell for cell.
   *
   * Row 1 names each quarter, row 2 is DATE and the item columns (orange, as
   * on their sheet), a row per school day under that, then AVERAGE and PROMPT
   * LEVEL. The quarters sit side by side with one empty column between them,
   * and the quarter's own average goes in that empty column on the AVERAGE
   * row — where the school's `=AVERAGE(O50:T50)` sits. Averages are written
   * as formulas with their values, so the file still adds up if somebody
   * corrects a cell by hand.
   */
  const font = { name: "Arial" };
  const headerFill = {
    type: "pattern" as const,
    pattern: "solid" as const,
    fgColor: { argb: "FFFF9900" },
  };
  const letter = (column: number) => {
    let name = "";
    for (let n = column; n > 0; n = Math.floor((n - 1) / 26)) {
      name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
    }
    return name;
  };

  let student = "";
  for (const report of reports) {
    student = report.student_name ?? student;

    // Excel forbids \\ / ? * [ ] : in a sheet name, and stops at 31 characters.
    const safe =
      report.goal_name.replace(/[\\/?*[\]:]/g, " ").slice(0, 28) || "Goal";
    const sheet = workbook.addWorksheet(safe);

    let left = 1;
    for (const block of report.quarters) {
      const fieldKeys = [
        ...new Set(block.rows.flatMap((row) => Object.keys(row.fields))),
      ];
      const itemFrom = left + 1;
      const itemTo = left + block.columns.length;
      const width = 1 + block.columns.length + fieldKeys.length;

      const title = sheet.getCell(1, left);
      title.value = block.quarter.name;
      title.font = { ...font, bold: true };

      ["DATE", ...block.columns.map((c) => c.title), ...fieldKeys].forEach(
        (text, index) => {
          const cell = sheet.getCell(2, left + index);
          cell.value = text;
          cell.font = { ...font, bold: true };
          cell.fill = headerFill;
        },
      );

      block.rows.forEach((row, index) => {
        const line = 3 + index;
        const date = sheet.getCell(line, left);
        date.value = parseDay(row.date);
        date.numFmt = "m/d/yy";
        date.font = font;
        block.columns.forEach((column, at) => {
          const cell = sheet.getCell(line, itemFrom + at);
          cell.value = row.day_status ?? row.values[column.item_id] ?? null;
          cell.font = font;
        });
        fieldKeys.forEach((key, at) => {
          const cell = sheet.getCell(line, itemTo + 1 + at);
          cell.value = row.fields[key] || null;
          cell.font = font;
        });
      });

      const lastRow = 2 + Math.max(block.rows.length, 1);
      const averageRow = lastRow + 2;
      const label = (line: number, text: string) => {
        const cell = sheet.getCell(line, left);
        cell.value = text;
        cell.font = { ...font, bold: true };
      };
      label(averageRow, "AVERAGE");
      label(averageRow + 1, "PROMPT LEVEL");

      block.columns.forEach((column, at) => {
        const col = letter(itemFrom + at);
        const average = sheet.getCell(averageRow, itemFrom + at);
        average.value =
          column.average == null
            ? null
            : {
                formula: `AVERAGE(${col}3:${col}${lastRow})`,
                result: column.average,
              };
        average.font = { ...font, bold: true };
        const level = sheet.getCell(averageRow + 1, itemFrom + at);
        level.value = column.prompt_level;
        level.font = { ...font, bold: true };
      });

      // The quarter's own average, in the gap after the block.
      if (block.average != null && block.columns.length > 0) {
        const gap = left + width;
        const average = sheet.getCell(averageRow, gap);
        average.value = {
          formula: `AVERAGE(${letter(itemFrom)}${averageRow}:${letter(itemTo)}${averageRow})`,
          result: block.average,
        };
        average.font = { ...font, bold: true };
        const level = sheet.getCell(averageRow + 1, gap);
        level.value = block.prompt_level;
        level.font = { ...font, bold: true };
      }

      sheet.getColumn(left).width = 12;
      for (let at = 1; at < width; at += 1) {
        sheet.getColumn(left + at).width = 13;
      }
      left += width + 1;
    }
  }

  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  /*
   * A name somebody can file: who it is about, what it is, and when it was
   * taken. Spaces and all — this lands in Downloads, not in a URL.
   */
  const who = (student || "Student").replace(/[\\/?*[\]:]/g, " ").trim();
  return {
    filename: `${who} - goal report - ${isoDay(new Date())}.xlsx`,
    buffer,
  };
}
