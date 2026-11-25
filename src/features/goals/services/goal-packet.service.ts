import "server-only";

/**
 * The week's packet as a Word document — the paper the school already prints.
 *
 * One page per assessment: the statement, then a Monday-to-Friday table with a
 * row per item and, in every day's box, one line of prompt levels per attempt,
 * exactly as the school's own file reads. Days already recorded come out filled
 * in — the level that was given is marked — so a printed copy of this week is a
 * record, not a blank form.
 *
 * The file is written by hand rather than through a document library: a .docx
 * is a zip of XML, and the school's layout is a table and a paragraph. Writing
 * the markup keeps the output exactly what the school reads.
 */
import { ApiError } from "@/server/http";
import type { AuthUser } from "@/types";

import { isoDay, parseDay } from "../lib/goal-math";
import type { StudentWeekSheet, WeekGoalSheet } from "../types";
import { getStudentWeek } from "./goals.service";

/** XML text: the five characters a document must never carry raw. */
function xml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function paragraph(
  text: string,
  options: { bold?: boolean; size?: number; align?: string } = {},
): string {
  const size = options.size ?? 20; // half-points — 20 is 10pt
  return `<w:p><w:pPr>${
    options.align ? `<w:jc w:val="${options.align}"/>` : ""
  }</w:pPr><w:r><w:rPr>${
    options.bold ? "<w:b/>" : ""
  }<w:sz w:val="${size}"/></w:rPr><w:t xml:space="preserve">${xml(
    text,
  )}</w:t></w:r></w:p>`;
}

function cell(content: string, width: number): string {
  return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>${content}</w:tc>`;
}

/**
 * One day's box: a line per attempt.
 *
 * The level that was recorded is written on its own, because that is what the
 * teacher circled; an attempt with nothing against it keeps the full choice, so
 * the printed sheet can still be filled in by hand.
 */
function attemptLines(
  levels: string[],
  recorded: (string | null)[],
  attempts: number,
): string {
  const choice = levels.join(" / ");
  return Array.from({ length: attempts }, (_, index) =>
    paragraph(recorded[index] ?? choice, { size: 16 }),
  ).join("");
}

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

function goalTable(goal: WeekGoalSheet, sheet: StudentWeekSheet): string {
  const levels = sheet.prompt_levels.map((level) => level.code);
  const header = [
    cell(paragraph(""), 2200),
    ...WEEKDAYS.map((day) => cell(paragraph(day, { bold: true }), 1700)),
  ].join("");

  const rows = goal.items
    .map((item) => {
      const boxes = goal.days.map((day) => {
        if (day.day_status_label) {
          return cell(paragraph(day.day_status_label, { bold: true }), 1700);
        }
        const recorded = Array.from({ length: item.attempts }, (_, index) => {
          const entry = day.entries.find(
            (value) =>
              value.item_id === item.id &&
              value.attempt_no === index + 1 &&
              value.field_key === null,
          );
          if (!entry) return null;
          return (
            entry.prompt_code ??
            (entry.number_value != null ? `${entry.number_value}%` : null)
          );
        });

        const extras = item.extra_fields
          .map((field) => {
            const entry = day.entries.find(
              (value) =>
                value.item_id === item.id && value.field_key === field.key,
            );
            const written =
              entry?.text_value ??
              (entry?.number_value != null ? String(entry.number_value) : "");
            return paragraph(`${field.label}: ${written}`, { size: 16 });
          })
          .join("");

        return cell(
          attemptLines(levels, recorded, item.attempts) + extras,
          1700,
        );
      });

      return `<w:tr>${cell(paragraph(item.title, { bold: true }), 2200)}${boxes.join(
        "",
      )}</w:tr>`;
    })
    .join("");

  return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${[
    "top",
    "left",
    "bottom",
    "right",
    "insideH",
    "insideV",
  ]
    .map(
      (side) =>
        `<w:${side} w:val="single" w:sz="6" w:space="0" w:color="999999"/>`,
    )
    .join("")}</w:tblBorders></w:tblPr><w:tr>${header}</w:tr>${rows}</w:tbl>`;
}

/** Builds the week's packet for one child. */
export async function buildWeekPacket(
  kidId: number,
  week: string | undefined,
  user: AuthUser,
): Promise<{ filename: string; buffer: Buffer }> {
  const sheet = await getStudentWeek(kidId, week, user);
  if (sheet.goals.length === 0) {
    throw new ApiError("That week has no goals on it yet.", 422);
  }

  const monday = parseDay(sheet.week_of);
  const body: string[] = [
    paragraph(sheet.student_name ?? "Student", { bold: true, size: 32 }),
    paragraph(`Week of: ${isoDay(monday)}`, { bold: true, size: 24 }),
    paragraph(
      sheet.prompt_levels
        .map((level) => `${level.code} - ${level.score}`)
        .join("   "),
      { size: 18 },
    ),
    paragraph(""),
  ];

  let heading: string | null = null;
  for (const goal of sheet.goals) {
    if (goal.group_title && goal.group_title !== heading) {
      heading = goal.group_title;
      body.push(paragraph(heading, { bold: true, size: 26 }));
    }
    body.push(paragraph(goal.statement, { size: 20 }));
    body.push(goalTable(goal, sheet));
    body.push(paragraph(""));
  }

  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body.join(
    "",
  )}<w:sectPr><w:pgSz w:w="15840" w:h="12240" w:orient="landscape"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720"/></w:sectPr></w:body></w:document>`;

  // Loaded here rather than at the top: only this one request needs a zip.
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
  );
  zip.folder("_rels")?.file(
    ".rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
  );
  zip.folder("word")?.file("document.xml", document);

  const buffer = Buffer.from(
    await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }),
  );

  return { filename: packetName(sheet), buffer };
}

/** "Aditi - week of 2026-08-24.docx" — a name a person can file. */
function packetName(sheet: StudentWeekSheet): string {
  const student = (sheet.student_name ?? "Student").replace(
    /[\\/?*[\]:]/g,
    " ",
  );
  return `${student} - week of ${sheet.week_of}.docx`;
}
