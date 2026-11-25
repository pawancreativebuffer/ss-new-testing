import "server-only";

/**
 * A child's goal progress for a school year, as one printable page.
 *
 * What a parent meeting needs: every goal, its figure for each quarter and the
 * year as a percentage and the prompt level it reads as, whether it is
 * mastered, and the goal itself written out underneath. The numbers are the
 * overview's, so the page and the screen agree.
 */
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

import type {
  OverviewCell,
  OverviewStudent,
} from "@/features/goals/services/goal-overview.service";
import type { QuarterRef } from "@/features/goals/services/goal-report.service";

export interface GoalProgressPdfData {
  /** Set when the page covers one assessment rather than the whole year. */
  assessment: string | null;
  yearName: string;
  quarters: QuarterRef[];
  student: OverviewStudent;
}

function figure(cell: OverviewCell | undefined): string {
  if (!cell || cell.average == null) return "—";
  const level = cell.prompt_level ? ` ${cell.prompt_level}` : "";
  return `${Math.round(cell.average)}%${level}`;
}

function longDate(d: Date): string {
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function renderGoalProgressPdf(data: GoalProgressPdfData): Uint8Array {
  const doc = new jsPDF({
    unit: "pt",
    format: "letter",
    orientation: "landscape",
  });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 36;
  let y = margin;

  doc.setFontSize(16);
  doc.setFont("helvetica", "bold");
  doc.text("SUPER SCHOOL", pageW / 2, y, { align: "center" });
  y += 14;
  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  doc.text("6820 W Sunrise Blvd, Plantation, FL 33313", pageW / 2, y, {
    align: "center",
  });
  y += 20;
  doc.setFontSize(12);
  doc.setFont("helvetica", "bold");
  doc.text(
    data.assessment
      ? `${data.assessment} — ${data.yearName}`
      : `Goal Progress Report — ${data.yearName}`,
    pageW / 2,
    y,
    {
      align: "center",
    },
  );
  y += 16;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    body: [
      [
        "Student:",
        data.student.name,
        "Date:",
        longDate(new Date()),
        "Goals mastered:",
        `${data.student.mastered} of ${data.student.goals.length}`,
      ],
    ],
    styles: { fontSize: 10, cellPadding: 5 },
    columnStyles: {
      0: { fontStyle: "bold", cellWidth: 60 },
      2: { fontStyle: "bold", cellWidth: 40 },
      4: { fontStyle: "bold", cellWidth: 100 },
    },
    theme: "grid",
  });
  y = afterTable(doc, y) + 14;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [
      [
        "#",
        "Goal",
        ...data.quarters.map((q) => q.name),
        data.yearName,
        "Mastered",
      ],
    ],
    body: [
      ...data.student.goals.map((goal, index) => [
        String(index + 1),
        goal.assessment ? `${goal.name}\n${goal.assessment}` : goal.name,
        ...data.quarters.map((q) => figure(goal.quarters[q.id])),
        figure(goal.year),
        goal.mastered ? "Yes" : "Not yet",
      ]),
      [
        "",
        "All goals",
        ...data.quarters.map((q) => figure(data.student.quarters[q.id])),
        figure(data.student.year),
        "",
      ],
    ],
    styles: { fontSize: 9, cellPadding: 5, overflow: "linebreak" },
    headStyles: { fillColor: [255, 153, 0], textColor: 0, fontStyle: "bold" },
    columnStyles: { 0: { cellWidth: 24 }, 1: { cellWidth: 200 } },
    didParseCell: (cell) => {
      if (
        cell.section === "body" &&
        cell.row.index === data.student.goals.length
      ) {
        cell.cell.styles.fontStyle = "bold";
      }
    },
    theme: "grid",
  });
  y = afterTable(doc, y) + 10;

  doc.setFontSize(8);
  doc.setFont("helvetica", "normal");
  doc.text(
    "Each figure is the average for those dates, read as a prompt level: IND above 85, GP above 65, VP above 45, PP above 25, FP above 0.",
    margin,
    y,
  );
  y += 18;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [["#", "The goal"]],
    body: data.student.goals.map((goal, index) => [
      String(index + 1),
      goal.statement,
    ]),
    styles: { fontSize: 9, cellPadding: 5, overflow: "linebreak" },
    headStyles: { fillColor: [244, 244, 244], textColor: 20 },
    columnStyles: { 0: { cellWidth: 24 } },
    theme: "grid",
  });
  y = afterTable(doc, y) + 50;

  const pageH = doc.internal.pageSize.getHeight();
  if (y > pageH - 60) {
    doc.addPage();
    y = margin + 40;
  }
  signature(doc, margin, y, "Staff signature");
  signature(doc, margin + 220, y, "Parent signature");
  signature(doc, pageW - margin - 180, y, "Date");

  return new Uint8Array(doc.output("arraybuffer") as ArrayBuffer);
}

function afterTable(doc: jsPDF, fallback: number): number {
  return (
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
      ?.finalY ?? fallback
  );
}

function signature(doc: jsPDF, x: number, y: number, label: string): void {
  doc.setDrawColor(120);
  doc.line(x, y, x + 180, y);
  doc.setFontSize(9);
  doc.text(label, x, y + 12);
}
