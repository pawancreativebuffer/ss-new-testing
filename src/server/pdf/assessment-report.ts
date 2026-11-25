import "server-only";

/**
 * Student assessment PDF (legacy `schoolManagement\AssessmentController@generateAssessmentPDF`
 * → `assessments/assessmentPdf.blade.php`). Reproduces the header (school identity + period),
 * the student/teacher/dob/date info box, the goals table (Goal # · Type · Goal), the Summary
 * Notes block, and the parent/teacher signature lines.
 */
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

export interface AssessmentPdfGoal {
  /** Skill/Type name (legacy "Type" column). */
  skill_name: string | null;
  /** Task/Goal name (legacy "Goal" column). */
  task_name: string | null;
}

export interface AssessmentPdfData {
  studentName: string | null;
  teacherName: string | null;
  /** Date of birth (Date or parseable string); rendered as "MMM d, yyyy". */
  dob: string | Date | null;
  /** Period label, e.g. "Jan, 2024 - Jun, 2024". */
  period: string | null;
  summary: string | null;
  goals: AssessmentPdfGoal[];
}

const MONTH_ABBR = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** "MMM d, yyyy" — matches the legacy Carbon `M d, Y` format. */
function longDate(d: string | Date | null): string {
  if (!d) return "";
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return typeof d === "string" ? d : "";
  return `${MONTH_ABBR[date.getUTCMonth()]} ${date.getUTCDate()}, ${date.getUTCFullYear()}`;
}

export function renderAssessmentPdf(data: AssessmentPdfData): Uint8Array {
  const doc = new jsPDF({ unit: "pt", format: "a4", orientation: "portrait" });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 36;
  let y = margin;

  // ---- School identity header ----
  doc.setFontSize(16);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(0);
  doc.text("SUPER SCHOOL", pageW / 2, y, { align: "center" });
  y += 14;
  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  for (const line of [
    "Masked Perfection",
    "6820 W Sunrise Blvd, Plantation, FL 33313",
  ]) {
    doc.text(line, pageW / 2, y, { align: "center" });
    y += 12;
  }
  y += 6;
  if (data.period) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text(data.period, pageW / 2, y, { align: "center" });
    y += 16;
  }

  // ---- Student / teacher / dob / date info box ----
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    body: [
      [
        "Student:",
        data.studentName ?? "N/A",
        "Staff:",
        data.teacherName ?? "N/A",
      ],
      ["DOB:", longDate(data.dob), "Date:", longDate(new Date())],
    ],
    styles: { fontSize: 10, cellPadding: 5, overflow: "linebreak" },
    columnStyles: {
      0: { fontStyle: "bold", cellWidth: 70 },
      2: { fontStyle: "bold", cellWidth: 70 },
    },
    theme: "grid",
  });
  y = afterTable(doc, y) + 18;

  // ---- Goals table ----
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [["Goal #", "Type", "Goal"]],
    body: data.goals.map((g, i) => [
      String(i + 1),
      g.skill_name ?? "",
      g.task_name ?? "",
    ]),
    columnStyles: {
      0: { cellWidth: 50 },
      1: { cellWidth: 140 },
    },
    styles: { fontSize: 9, cellPadding: 5, overflow: "linebreak" },
    headStyles: { fillColor: [244, 244, 244], textColor: 20 },
    theme: "grid",
  });
  y = afterTable(doc, y) + 24;

  // ---- Summary notes ----
  doc.setFontSize(13);
  doc.setFont("helvetica", "bold");
  doc.text("Summary Notes:", margin, y);
  y += 16;
  doc.setFontSize(10);
  doc.setFont("helvetica", "normal");
  const summaryLines = doc.splitTextToSize(
    data.summary ?? "",
    pageW - margin * 2,
  );
  doc.text(summaryLines, margin, y);
  y += summaryLines.length * 13 + 60;

  // ---- Signature lines ----
  const pageH = doc.internal.pageSize.getHeight();
  if (y > pageH - 120) {
    doc.addPage();
    y = margin + 40;
  }
  drawSignatureLine(doc, margin, y, "Parent Name");
  drawSignatureLine(doc, pageW - margin - 140, y, "Date");
  y += 70;
  drawSignatureLine(doc, margin, y, "Staff Name");
  drawSignatureLine(doc, pageW - margin - 140, y, "Date");

  return new Uint8Array(doc.output("arraybuffer") as ArrayBuffer);
}

/** Y after the most recent autoTable. */
function afterTable(doc: jsPDF, fallback: number): number {
  return (
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
      ?.finalY ?? fallback
  );
}

function drawSignatureLine(
  doc: jsPDF,
  x: number,
  y: number,
  label: string,
): void {
  doc.setDrawColor(120);
  doc.line(x, y, x + 140, y);
  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  doc.text(label, x, y + 12);
}
