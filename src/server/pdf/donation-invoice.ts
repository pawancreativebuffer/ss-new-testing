import "server-only";

/**
 * Website-donation invoice PDF (legacy `fundraising/downloadInvoice.blade.php`, served by
 * `FundraisingController@downloadinvoicePdf`). Mirrors the camp-invoice layout: header + a
 * label/value list of the donation's details.
 */
import { jsPDF } from "jspdf";

export interface DonationInvoiceData {
  id: number;
  amount: number | null;
  dedicatees_name: string | null;
  dedicatees_email: string | null;
  recipient_email: string | null;
  transection_id: string | null;
  donate_type: string | null;
  created_at: string | null;
}

export function renderDonationInvoicePdf(
  data: DonationInvoiceData,
): Uint8Array {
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
  doc.text("Donation Invoice", margin, y);
  y += 24;

  const date = data.created_at
    ? new Date(data.created_at).toLocaleDateString("en-US", {
        month: "short",
        day: "2-digit",
        year: "numeric",
      })
    : "N/A";

  const rows: [string, string][] = [
    ["Invoice No", `#${data.id}`],
    ["Transaction ID", data.transection_id ?? "N/A"],
    ["Amount", data.amount != null ? `$${data.amount}` : "N/A"],
    ["Date", date],
    ["Dedicatee's Name", data.dedicatees_name ?? "N/A"],
    ["Email", data.dedicatees_email ?? "N/A"],
    ["Recipient Email", data.recipient_email ?? "N/A"],
    ["Donation Type", data.donate_type ?? "N/A"],
  ];

  doc.setFontSize(11);
  for (const [label, value] of rows) {
    doc.setFont("helvetica", "bold");
    doc.setTextColor(90);
    doc.text(`${label}:`, margin, y);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(33);
    doc.text(value, margin + 150, y);
    y += 22;
  }

  return new Uint8Array(doc.output("arraybuffer") as ArrayBuffer);
}
