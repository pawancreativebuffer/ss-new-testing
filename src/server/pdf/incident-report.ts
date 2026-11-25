import "server-only";

/**
 * Incident report PDF (legacy `IncidentController@downloadIncidentPdf` →
 * `incidents/export.blade.php`, file name `exportIncidentReport.pdf`). Reproduces the same
 * fields/order: students involved, staff present, nature/date-time, notes, first aid, parents
 * notified, attachment photo, and the three signatures (admin / staff / parent).
 */
import { jsPDF } from "jspdf";

import { loadUploadImage } from "./index";

export interface IncidentReportData {
  students: { id: number; name: string | null }[];
  teacher_name: string | null;
  nature_of_injury: string | null;
  incident_date: string | null;
  incident_time: string | null;
  note: string | null;
  first_aid_administered: string | null;
  parent_notified: number | string | null;
  incident_pic: string | null;
  admin_sign_file: string | null;
  teacher_sign_file: string | null;
  parent_sign_file: string | null;
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "F j, Y" — e.g. "March 9, 2026". */
function longDate(d: string | null): string {
  if (!d) return "N/A";
  const [y, m, day] = d.split("-").map(Number);
  if (!y || !m || !day) return d;
  return `${MONTHS[m - 1]} ${day}, ${y}`;
}

/** "h:i A" — e.g. "03:45 PM". */
function clockTime(t: string | null): string {
  if (!t) return "";
  const parts = t.split(":").map(Number);
  const hh = parts[0];
  const mm = parts[1] ?? 0;
  if (hh == null || Number.isNaN(hh)) return t;
  const ampm = hh >= 12 ? "PM" : "AM";
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${String(h12).padStart(2, "0")}:${String(mm).padStart(2, "0")} ${ampm}`;
}

export async function renderIncidentReportPdf(
  data: IncidentReportData,
): Promise<Uint8Array> {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 40;
  let y = margin;

  const text = (label: string, value: string, opts?: { gap?: number }) => {
    doc.setFontSize(10);
    doc.setTextColor(102);
    doc.setFont("helvetica", "normal");
    doc.text(label, margin, y);
    const labelW = doc.getTextWidth(label);
    doc.setTextColor(51);
    doc.setFont("helvetica", "bold");
    const wrapped = doc.splitTextToSize(
      value || "N/A",
      pageW - margin * 2 - labelW - 8,
    );
    doc.text(wrapped, margin + labelW + 8, y);
    y += 16 * wrapped.length + (opts?.gap ?? 4);
  };

  // Header
  doc.setFontSize(16);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(51);
  doc.text("Incident Report From Super School", pageW / 2, y, {
    align: "center",
  });
  y += 28;

  const studentNames =
    data.students
      .map((s) => s.name)
      .filter(Boolean)
      .join(", ") || "N/A";
  text("Student involved in incident:", studentNames);
  text("Staff present:", data.teacher_name ?? "N/A", { gap: 10 });

  text("Nature of Injury/Incident:", data.nature_of_injury ?? "N/A");
  text(
    "Date/time:",
    `${longDate(data.incident_date)}${data.incident_time ? `, ${clockTime(data.incident_time)}` : ""}`,
  );
  text("Additional Notes:", data.note ?? "N/A");
  text("First Aid Administered:", data.first_aid_administered ?? "N/A");
  text(
    "Parents Notified:",
    data.parent_notified == null
      ? "N/A"
      : String(data.parent_notified) === "1"
        ? "Yes"
        : "No",
    { gap: 10 },
  );

  // Attachment photo (best-effort).
  const pic = await loadUploadImage(data.incident_pic);
  if (pic) {
    doc.setFontSize(10);
    doc.setTextColor(102);
    doc.setFont("helvetica", "normal");
    doc.text("Incident Attachment", margin, y);
    y += 8;
    try {
      /* Compressed: drawn raw, a phone photo made a one-page report over ten megabytes. */
      doc.addImage(
        pic.dataUri,
        pic.format,
        margin,
        y,
        160,
        120,
        undefined,
        "FAST",
      );
      y += 132;
    } catch {
      /* skip unrenderable image */
    }
  }

  text("Report Completed by:", data.teacher_name ?? "N/A", { gap: 8 });

  // Signatures.
  const signatures: [string, string | null][] = [
    ["Admin Signature", data.admin_sign_file],
    ["Staff Signature", data.teacher_sign_file],
    ["Parent Signature", data.parent_sign_file],
  ];
  for (const [label, file] of signatures) {
    if (y > doc.internal.pageSize.getHeight() - 80) {
      doc.addPage();
      y = margin;
    }
    doc.setFontSize(10);
    doc.setTextColor(102);
    doc.setFont("helvetica", "normal");
    doc.text(label, margin, y);
    const img = await loadUploadImage(file);
    if (img) {
      try {
        doc.addImage(
          img.dataUri,
          img.format,
          margin + 110,
          y - 18,
          100,
          40,
          undefined,
          "FAST",
        );
      } catch {
        /* skip */
      }
    }
    y += 48;
  }

  return new Uint8Array(doc.output("arraybuffer") as ArrayBuffer);
}
