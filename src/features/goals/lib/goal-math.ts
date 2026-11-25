import { SCHEDULE_STATUS } from "../types";

/**
 * The arithmetic behind a goal — dates, the sentence, and keeping pace.
 *
 * Kept out of the service so it can be read and tested on its own: these are
 * the numbers a school actually reads, and none of them touch the database.
 */

/*
 * Dates here are days, not moments.
 *
 * `entry_date` is a MySQL DATE, which Prisma hands back as midnight UTC. Doing
 * the arithmetic in local time shifts every one of them: east of Greenwich a
 * local midnight is the previous day in UTC, so Tuesday's lesson was filed
 * under Monday and a day's own entries could not find themselves again.
 *
 * So every day in this module is midnight UTC, and "today" is the school's
 * calendar day turned into one.
 */

/** A day as `YYYY-MM-DD`, read the way it was stored. */
export function isoDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** `YYYY-MM-DD` → midnight UTC, which is what a DATE column holds. */
export function parseDay(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/** Today, as the school's calendar reads it, at midnight UTC. */
export function today(): Date {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return parseDay(
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
  );
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

/** The Monday of whatever week a date falls in — the school week starts there. */
export function mondayOf(date: Date): Date {
  const day = date.getUTCDay(); // 0 = Sunday
  const back = day === 0 ? 6 : day - 1;
  return addDays(date, -back);
}

export const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
];

/**
 * The middle of the sentence: the tokens filled in, the leftovers tidied away.
 *
 * `{student}` and `{due}` are dropped rather than filled — wherever a goal is
 * read, the child's name is put at the front and the date at the back, so a
 * sentence that names either of them itself would say it twice.
 */
function fillTokens(
  template: string,
  parts: { target: number | null; unit: string | null },
): string {
  return (
    template
      .replaceAll("{student}", "")
      .replaceAll("{target}", parts.target != null ? String(parts.target) : "")
      .replaceAll("{unit}", parts.unit ?? "")
      .replaceAll("{due}", "")
      // A sentence written with tokens leaves "by ." behind once they are gone.
      .replace(/\bby\s*[.]?\s*$/i, "")
      .replace(/\s+/g, " ")
      .replace(/\s*[.]\s*$/, "")
      .trim()
  );
}

/**
 * A stored sentence as a person should be shown it.
 *
 * Goals written before the sentence was plain English carry tokens, and the
 * setup form hands whatever is stored straight to the textarea — so an office
 * opening one of those was shown `{student} … {target} {unit} by {due}` and
 * asked to edit around the braces. Here they are filled in from what the goal
 * itself knows and the automatic parts come out, which leaves the piece
 * somebody actually typed.
 *
 * Nothing is rewritten by showing it: a sentence left alone is saved back as it
 * was stored, and `buildStatement` goes on filling its tokens in for every
 * child it was given to.
 */
export function readableTemplate(
  template: string | null,
  defaults: { target: number | null; unit: string | null },
): string {
  if (!template) return "";
  /* Known tokens first; any other — `{room}`, or whatever a school wrote by
     hand — has nothing behind it here, so it comes out rather than being left
     on screen in braces. */
  return fillTokens(template, defaults)
    .replace(/\{[a-z_]+\}/gi, "")
    .replace(/\s+/g, " ")
    .replace(/\s*[.]\s*$/, "")
    .trim();
}

/**
 * The sentence a school reads at the top of a goal.
 *
 * Generated from the parts rather than typed out, so fixing the wording once
 * fixes it everywhere — and stored only when somebody deliberately writes their
 * own (`statement_override`).
 */
export function buildStatement(
  template: string | null,
  parts: {
    student: string;
    target: number | null;
    unit: string | null;
    due: Date | null;
  },
): string {
  const due = parts.due
    ? parts.due.toLocaleDateString("en-US", { month: "long", year: "numeric" })
    : "";

  /*
   * Old goals were written with tokens in them; new ones are written plainly.
   *
   * Both are read the same way here — whatever tokens a stored sentence still
   * carries are filled in, and the sentence is then framed the way the school
   * reads a goal: the child's name at the front, the date it is due at the
   * back. Nobody arranges that by hand any more.
   */
  const body = fillTokens(template ?? "will be able to complete this", {
    target: parts.target,
    unit: parts.unit,
  });

  const name = parts.student.trim();
  const sentence = [name, body].filter(Boolean).join(" ").trim();
  if (!sentence) return "";
  return due ? `${sentence} by ${due}.` : `${sentence}.`;
}

/**
 * Where a goal stands against its own dates.
 *
 * The pace is recalculated from what is left, not fixed at the start: a child
 * who misses a fortnight is not marked "behind" forever, the weekly share
 * simply grows. Nothing is failed automatically — this reports, it does not
 * enforce.
 */
export function scheduleStatus(
  completed: number,
  target: number | null,
  start: Date,
  due: Date | null,
  today: Date,
): {
  status: string;
  weekly_target: number | null;
  weeks_remaining: number | null;
} {
  if (target == null || due == null) {
    return {
      status: SCHEDULE_STATUS.ON_TRACK,
      weekly_target: null,
      weeks_remaining: null,
    };
  }
  if (completed >= target) {
    return {
      status: SCHEDULE_STATUS.DONE,
      weekly_target: 0,
      weeks_remaining: 0,
    };
  }

  const msPerWeek = 7 * 24 * 60 * 60 * 1000;
  const weeksLeft = Math.max(
    0,
    Math.ceil((due.getTime() - today.getTime()) / msPerWeek),
  );
  const remaining = target - completed;
  const weeklyTarget = weeksLeft > 0 ? remaining / weeksLeft : remaining;

  const totalWeeks = Math.max(
    1,
    Math.ceil((due.getTime() - start.getTime()) / msPerWeek),
  );
  const elapsedWeeks = Math.max(
    0,
    Math.min(totalWeeks, (today.getTime() - start.getTime()) / msPerWeek),
  );
  const expected = (target * elapsedWeeks) / totalWeeks;
  const ratio = expected > 0 ? completed / expected : 1;

  /*
   * Being a fraction of a lesson behind is not being behind.
   *
   * Three days into a goal the plan expects 0.3 of a lesson; nobody has done
   * a third of a lesson, so a strict ratio marks every new goal "at risk" on
   * its first morning. A goal is only behind once it is a whole unit short of
   * where the plan says it should be.
   */
  const shortfall = expected - completed;
  const status =
    weeksLeft === 0
      ? SCHEDULE_STATUS.AT_RISK
      : shortfall < 1 || ratio >= 0.95
        ? SCHEDULE_STATUS.ON_TRACK
        : ratio >= 0.75
          ? SCHEDULE_STATUS.BEHIND
          : SCHEDULE_STATUS.AT_RISK;

  return {
    status,
    weekly_target: Math.round(weeklyTarget * 10) / 10,
    weeks_remaining: weeksLeft,
  };
}

/* -------------------------- scores, the school's way ------------------------ */

/**
 * A day's percentage: the average of that day's attempts, rounded down.
 *
 * The school's workbook writes three attempts of IND/GP/GP as 86, not 87 —
 * `=AVERAGE(...)` displayed to no decimals, which truncates. Rounding up would
 * put a child in a higher band than the paper record does, and the two have to
 * agree.
 */
/**
 * What the attempts on one day scored.
 *
 * Two kinds of box on the same sheet: most items are scored by how much help
 * the child needed (IND, GP, VP…), and IXL is scored as a percentage written
 * straight into the box. Both end up as a number out of 100, so a day, a
 * column and a quarter are worked out the same way whichever kind it is.
 *
 * Extra values (the lesson's name, its grade/area) carry a `field_key` and are
 * never scored — they describe the work, they are not the work.
 */
export function attemptScores(
  entries: {
    field_key: string | null;
    prompt_code: string | null;
    number_value: number | null;
    day_status?: string | null;
  }[],
  levels: Map<string, number>,
): number[] {
  const out: number[] = [];
  for (const entry of entries) {
    if (entry.field_key !== null || entry.day_status) continue;
    if (entry.prompt_code) {
      const score = levels.get(entry.prompt_code);
      if (score !== undefined) out.push(score);
    } else if (entry.number_value != null) {
      out.push(entry.number_value);
    }
  }
  return out;
}

export function dayPercent(scores: number[]): number | null {
  if (scores.length === 0) return null;
  return Math.floor(scores.reduce((a, b) => a + b, 0) / scores.length);
}

/**
 * An average read back as a prompt level.
 *
 * The workbook's own ladder: over 85 is IND, over 65 GP, over 45 VP, over 25
 * PP, anything above zero FP. The thresholds live in `goal_prompt_levels`, so a
 * school that moves them does not need a release.
 */
export function bandFor(
  average: number | null,
  levels: { code: string; min_average: number }[],
): string | null {
  if (average == null) return null;
  const ladder = [...levels].sort((a, b) => b.min_average - a.min_average);
  return ladder.find((level) => average >= level.min_average)?.code ?? null;
}

/** The plain average of a column of day percentages, to two decimals. */
export function averageOf(values: number[]): number | null {
  if (values.length === 0) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.round(mean * 100) / 100;
}

/**
 * Whether a goal is mastered, by the rule it was written with.
 *
 * With no streak the average decides, as it always has. With one, the latest
 * `streak` recorded days must each reach the threshold — "85% on 3 days in a
 * row" — so one good week after a poor term cannot carry it, and a goal with
 * fewer recorded days than the streak is not mastered yet.
 */
export function isMastered(rule: {
  average: number | null;
  /** The goal's own percentage for each recorded day, any order. */
  days: { date: string; percent: number }[];
  threshold: number;
  streak: number;
}): boolean {
  if (rule.streak <= 0) {
    return rule.average != null && rule.average >= rule.threshold;
  }
  const latest = [...rule.days]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, rule.streak);
  return (
    latest.length === rule.streak &&
    latest.every((day) => day.percent >= rule.threshold)
  );
}
