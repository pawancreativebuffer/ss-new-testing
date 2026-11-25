import { describe, expect, it } from "vitest";

import {
  attemptScores,
  averageOf,
  bandFor,
  buildStatement,
  dayPercent,
  isoDay,
  mondayOf,
  readableTemplate,
  scheduleStatus,
} from "./goal-math";

/**
 * The two pieces of arithmetic a school actually reads.
 *
 * The sentence at the top of a goal, and whether the child is keeping pace with
 * it. Both are worked out rather than stored, so they are worth pinning down.
 */

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

describe("goal statement", () => {
  it("fills the parts in when the goal is given to a child", () => {
    expect(
      buildStatement(
        "{student} will be able to complete {target} {unit} by {due}.",
        {
          student: "Adam",
          target: 10,
          unit: "IXL lessons",
          due: day("2027-06-30"),
        },
      ),
    ).toBe("Adam will be able to complete 10 IXL lessons by June 2027.");
  });

  it("falls back to a sentence rather than showing tokens", () => {
    expect(
      buildStatement(null, {
        student: "Aditi",
        target: 6,
        unit: "skills",
        due: day("2027-01-31"),
      }),
    ).toBe("Aditi will be able to complete this by January 2027.");
  });

  /*
   * The frame is the school's, not the writer's.
   *
   * A goal is read the same way every time — whose it is, what it is, and when
   * it is due — so the sentence is written plainly now and the name and the date
   * are put where they belong.
   */
  it("puts the child first and the date last, whatever was typed", () => {
    expect(
      buildStatement("will identify and match dollar bills", {
        student: "Adam",
        target: null,
        unit: null,
        due: day("2027-06-30"),
      }),
    ).toBe("Adam will identify and match dollar bills by June 2027.");
  });

  it("says it without a date when no date was agreed", () => {
    expect(
      buildStatement("will read three sentences aloud", {
        student: "Sam",
        target: null,
        unit: null,
        due: null,
      }),
    ).toBe("Sam will read three sentences aloud.");
  });

  it("does not leave a double space where a part is missing", () => {
    const sentence = buildStatement("{student} will work on {unit} by {due}.", {
      student: "Sam",
      target: null,
      unit: "money",
      due: null,
    });
    expect(sentence).not.toMatch(/ {2}/);
    expect(sentence).toBe("Sam will work on money.");
  });
});

describe("a stored sentence, shown to the person editing it", () => {
  /*
   * Braces are not words.
   *
   * The setup form hands the stored sentence to the textarea, so a goal from
   * before the sentence was plain English put its tokens in front of whoever
   * opened it. What it knows about itself is filled in; the name and the date
   * come out, because they are added wherever the goal is read.
   */
  it("fills in what the goal knows and drops what is added for it", () => {
    expect(
      readableTemplate(
        "{student} will be able to complete {target} {unit} by {due}.",
        { target: 10, unit: "IXL lessons" },
      ),
    ).toBe("will be able to complete 10 IXL lessons");
  });

  it("leaves no braces behind, whatever else was written in them", () => {
    expect(
      readableTemplate("{student} will line up with {room} by {due}.", {
        target: null,
        unit: null,
      }),
    ).toBe("will line up with");
  });

  it("does not leave a gap where a part the goal has not got would go", () => {
    const sentence = readableTemplate("{student} will count {target} {unit}", {
      target: null,
      unit: null,
    });
    expect(sentence).not.toMatch(/ {2}/);
    expect(sentence).toBe("will count");
  });

  it("leaves a plainly written sentence exactly as it is", () => {
    expect(
      readableTemplate("will identify and match dollar bills", {
        target: null,
        unit: null,
      }),
    ).toBe("will identify and match dollar bills");
  });

  it("has nothing to show for a goal with no sentence", () => {
    expect(readableTemplate(null, { target: 5, unit: "lessons" })).toBe("");
    expect(readableTemplate("", { target: 5, unit: "lessons" })).toBe("");
  });

  /*
   * The reading is not the record.
   *
   * What goes back to the database when nobody retypes the field is the stored
   * sentence itself, and it is still read through `buildStatement` — so the
   * tokens a goal was written with go on working for every child it is given
   * to.
   */
  it("does not change how the goal reads for a child", () => {
    const stored =
      "{student} will be able to complete {target} {unit} by {due}.";
    expect(
      buildStatement(stored, {
        student: "Aditi",
        target: 12,
        unit: "IXL lessons",
        due: day("2027-06-30"),
      }),
    ).toBe("Aditi will be able to complete 12 IXL lessons by June 2027.");
  });
});

describe("keeping pace", () => {
  const start = day("2026-09-01");
  const due = day("2026-11-30");

  it("does not call a brand-new goal 'at risk'", () => {
    // Three days in, the plan expects a third of a lesson. Nobody has done a
    // third of a lesson; being inside one unit of the plan is on track.
    const pace = scheduleStatus(0, 10, start, due, day("2026-09-03"));
    expect(pace.status).toBe("on_track");
  });

  it("shares what is left over the weeks that are left", () => {
    // Half way through, 3 of 10 done: 7 left over roughly 6 weeks.
    const pace = scheduleStatus(3, 10, start, due, day("2026-10-19"));
    expect(pace.weeks_remaining).toBe(6);
    expect(pace.weekly_target).toBeCloseTo(1.2, 1);
  });

  it("says behind before it says at risk", () => {
    // Eight weeks of thirteen gone, so the plan expects about six lessons.
    // Five is short of that but within reach; two is not.
    const behind = scheduleStatus(5, 10, start, due, day("2026-10-27"));
    expect(behind.status).toBe("behind");

    const atRisk = scheduleStatus(2, 10, start, due, day("2026-10-27"));
    expect(atRisk.status).toBe("at_risk");
  });

  it("is done once the target is reached, whatever the date says", () => {
    const pace = scheduleStatus(10, 10, start, due, day("2026-09-15"));
    expect(pace.status).toBe("done");
    expect(pace.weekly_target).toBe(0);
  });

  it("reports on track when there is no date to be late against", () => {
    const pace = scheduleStatus(0, 10, start, null, day("2026-09-15"));
    expect(pace.status).toBe("on_track");
    expect(pace.weekly_target).toBeNull();
  });
});

describe("the school week", () => {
  it("starts on Monday, whichever day is asked about", () => {
    expect(isoDay(mondayOf(day("2026-08-26")))).toBe("2026-08-24"); // Wednesday
    expect(isoDay(mondayOf(day("2026-08-24")))).toBe("2026-08-24"); // Monday
    expect(isoDay(mondayOf(day("2026-08-30")))).toBe("2026-08-24"); // Sunday
  });

  it("reads a stored day back as the day it was stored", () => {
    // A DATE column comes back as midnight UTC; reading it in local time is how
    // Tuesday's lesson ends up filed under Monday.
    expect(isoDay(day("2026-08-25"))).toBe("2026-08-25");
  });
});

describe("the school's own arithmetic", () => {
  const levels = [
    { code: "IND", min_average: 86 },
    { code: "GP", min_average: 66 },
    { code: "VP", min_average: 46 },
    { code: "PP", min_average: 26 },
    { code: "FP", min_average: 1 },
  ];

  it("writes a day down the way the workbook does", () => {
    // Every number in the school's sheets is one of these: the average of the
    // day's attempts, truncated. IND/GP/GP is 86, never 87.
    expect(dayPercent([100, 80, 80])).toBe(86);
    expect(dayPercent([80, 60, 60])).toBe(66);
    expect(dayPercent([80, 80, 60])).toBe(73);
    expect(dayPercent([60, 60, 40])).toBe(53);
    expect(dayPercent([100, 100, 80])).toBe(93);
    expect(dayPercent([20, 20, 40])).toBe(26);
    // Five attempts, as the scissors goal keeps.
    expect(dayPercent([80, 80, 80, 80, 60])).toBe(76);
    expect(dayPercent([])).toBeNull();
  });

  it("reads an average back as a prompt level", () => {
    expect(bandFor(79.75, levels)).toBe("GP");
    expect(bandFor(51.11, levels)).toBe("VP");
    expect(bandFor(86, levels)).toBe("IND");
    expect(bandFor(85, levels)).toBe("GP"); // over 85, not 85 itself
    expect(bandFor(0, levels)).toBeNull();
    expect(bandFor(null, levels)).toBeNull();
  });

  it("scores an attempt by its prompt level, or by the number typed in", () => {
    const scores = new Map([
      ["IND", 100],
      ["GP", 80],
      ["VP", 60],
    ]);

    // The money sheet: three attempts, each a prompt level.
    expect(
      attemptScores(
        [
          { field_key: null, prompt_code: "IND", number_value: null },
          { field_key: null, prompt_code: "VP", number_value: null },
        ],
        scores,
      ),
    ).toEqual([100, 60]);

    // The IXL sheet: the percentage itself, with the lesson and the grade/area
    // beside it — those describe the work and are never scored.
    expect(
      attemptScores(
        [
          { field_key: null, prompt_code: null, number_value: 80 },
          { field_key: "lesson", prompt_code: null, number_value: null },
          { field_key: "grade_area", prompt_code: null, number_value: null },
        ],
        scores,
      ),
    ).toEqual([80]);

    // A day the school wrote a word on carries no score at all.
    expect(
      attemptScores(
        [
          {
            field_key: null,
            prompt_code: null,
            number_value: null,
            day_status: "field_trip",
          },
        ],
        scores,
      ),
    ).toEqual([]);
  });

  it("averages a column the way the sheet totals it", () => {
    expect(averageOf([80, 80, 79, 80])).toBe(79.75);
    expect(averageOf([])).toBeNull();
  });
});
