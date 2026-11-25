import "server-only";

/**
 * Summer-camp registration invoice PDF (legacy `summerCamp/downloadCampInvoice.blade.php`,
 * attached to the parent's "Thanks for the Registration!" email). Reproduces the header and the
 * invoice rows: transaction id, amount, date, student/parent/phone, payment status.
 */
import { jsPDF } from "jspdf";

export interface CampInvoiceData {
  transactionId: string | null;
  amount: number | null;
  date: string | null;
  studentName: string | null;
  parentEmail: string | null;
  phone: string | null;
  paymentStatus: string | null;
}

export function renderCampInvoicePdf(data: CampInvoiceData): Uint8Array {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 48;
  let y = margin;

  doc.setFontSize(16);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(33);
  doc.text("SUPER SCHOOL", pageW / 2, y, { align: "center" });
  y += 18;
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

  y += 18;
  doc.setFontSize(13);
  doc.setFont("helvetica", "bold");
  doc.text("Summer Registration Invoice Detail", margin, y);
  y += 24;

  const rows: [string, string][] = [
    ["Transaction ID", data.transactionId ?? "N/A"],
    ["Amount", data.amount != null ? `$${data.amount.toFixed(2)}` : "N/A"],
    ["Date", data.date ?? "N/A"],
    ["Student Name", data.studentName ?? "N/A"],
    ["Parent Email", data.parentEmail ?? "N/A"],
    ["Phone Number", data.phone ?? "N/A"],
    ["Status", data.paymentStatus ?? "N/A"],
  ];

  doc.setFontSize(11);
  for (const [label, value] of rows) {
    doc.setFont("helvetica", "bold");
    doc.setTextColor(90);
    doc.text(`${label}:`, margin, y);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(33);
    doc.text(value, margin + 130, y);
    y += 22;
  }

  return new Uint8Array(doc.output("arraybuffer") as ArrayBuffer);
}
