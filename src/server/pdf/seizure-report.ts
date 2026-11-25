import "server-only";

/**
 * Seizure medical-log PDF (legacy `TrackSeizureController@downloadTrackSeizure` →
 * `trackSeizure/downloadTrackSeizure.blade.php`). Reproduces the header, the per-event table
 * (date · start · end · type · antecedent · postictal · medication · staff initials), and the
 * seizure-types legend.
 */
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

export interface SeizureLogRow {
  date: string | null;
  start_time: string | null;
  end_time: string | null;
  type_of_seizures: string | null;
  antecedent: string | null;
  postical: string | null;
  medication_given: string | null;
  staff_name: string | null;
}

const LEGEND: [string, string][] = [
  ["Simple Partial Seizure", "Dizziness, numbness, dream state, nausea"],
  ["Complex Partial Seizure", "Impaired consciousness, amnesia"],
  ["Absence", "Blank staring, rapid blinking"],
  ["Atonic", "Loss of muscle control"],
  ["Myoclonic", "Jerking of limbs"],
  ["Clonic", "Repeated muscle jerking"],
  ["Tonic", "Sudden muscle stiffening"],
];

/** "m/d/Y" from a `yyyy-MM-dd` string. */
function usDate(d: string | null): string {
  if (!d) return "";
  const [y, m, day] = d.split("-").map(Number);
  if (!y || !m || !day) return d;
  return `${m}/${day}/${y}`;
}

export function renderSeizureLogPdf(
  studentName: string | null,
  rows: SeizureLogRow[],
): Uint8Array {
  const doc = new jsPDF({ unit: "pt", format: "a4", orientation: "landscape" });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 32;
  let y = margin;

  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(51);
  doc.text(`Student Name: ${studentName ?? ""}`, margin, y);
  y += 22;

  doc.setFontSize(14);
  doc.text("SUPER SCHOOL", pageW / 2, y, { align: "center" });
  y += 16;
  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  for (const line of [
    "Masked Perfection",
    "6820 W Sunrise Blvd",
    "Plantation, FL 33313",
  ]) {
    doc.text(line, pageW / 2, y, { align: "center" });
    y += 12;
  }
  y += 6;
  doc.setFontSize(13);
  doc.setFont("helvetica", "bold");
  doc.text("Seizure Medical Log", pageW / 2, y, { align: "center" });
  y += 10;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [
      [
        "Date (m/d/yr)",
        "Start Time",
        "End Time",
        "Type of Seizure",
        "Antecedent (before)",
        "Postictal (after)",
        "Medication Given & Dosage",
        "Staff Initials",
      ],
    ],
    body: rows.map((r) => [
      usDate(r.date),
      r.start_time ?? "",
      r.end_time ?? "",
      r.type_of_seizures ?? "",
      r.antecedent ?? "",
      r.postical ?? "",
      r.medication_given ?? "",
      r.staff_name ?? "",
    ]),
    styles: { fontSize: 8, cellPadding: 4, overflow: "linebreak" },
    headStyles: { fillColor: [244, 244, 244], textColor: 20 },
    theme: "grid",
  });

  // `lastAutoTable` is attached to the doc by jspdf-autotable.
  const after =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
      ?.finalY ?? y;
  let ly = after + 24;
  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.text("Seizure Types:", margin, ly);
  ly += 14;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  for (const [name, desc] of LEGEND) {
    if (ly > doc.internal.pageSize.getHeight() - 30) {
      doc.addPage();
      ly = margin;
    }
    doc.text(`• ${name}: ${desc}`, margin + 8, ly);
    ly += 13;
  }

  return new Uint8Array(doc.output("arraybuffer") as ArrayBuffer);
}
