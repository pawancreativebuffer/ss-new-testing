/**
 * Client-side list exports (CSV + PDF) — the equivalent of the legacy DataTables "Export"
 * buttons (CLAUDE.md §9). Browser-only (uses `document`); `jspdf` is loaded on demand so it
 * stays out of the main bundle.
 */
type Cell = string | number | null | undefined;

export interface ExportDataset {
  /** Base file name (no extension). */
  filename: string;
  /** Document title shown at the top of the PDF. */
  title: string;
  headers: string[];
  rows: Cell[][];
}

/** A cell Excel and Sheets read as the start of a formula rather than as text. */
const FORMULA_LEAD = /^[=+\-@\t\r]/;
/** A number, which must stay a number — a negative figure is not a formula. */
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

function escapeCell(value: Cell): string {
  const s = value == null ? "" : String(value);
  /*
   * A name is text, even when it opens with a minus sign.
   *
   * Names and free-text remarks go into these files as they were typed, and a
   * spreadsheet runs any cell that begins with `=`, `+`, `-`, `@` or a tab: the
   * office opens the roster and finds a formula, an error, or a cell that
   * quietly fetched something. A leading apostrophe is the spreadsheet's own
   * way of saying "this is text". Figures are left alone so a negative amount
   * stays a number to sum.
   */
  const safe =
    FORMULA_LEAD.test(s) && !PLAIN_NUMBER.test(s) && typeof value !== "number"
      ? `'${s}`
      : s;
  /* A tab is quoted too: unquoted, it is what a spreadsheet splits a pasted
     cell on. */
  return /[",\n\r\t]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** The file's text, built apart from the browser so the escaping can be tested. */
export function toCsv(headers: string[], rows: Cell[][]): string {
  return [headers, ...rows]
    .map((row) => row.map(escapeCell).join(","))
    .join("\r\n");
}

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: Cell[][],
): void {
  // Prepend a BOM so Excel reads UTF-8 correctly.
  const blob = new Blob(["﻿" + toCsv(headers, rows)], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/** Generate and download a PDF table (mirrors the legacy DataTables PDF export). */
export async function downloadPdf(dataset: ExportDataset): Promise<void> {
  const [{ default: JsPDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);

  const doc = new JsPDF({ orientation: "landscape" });
  doc.setFontSize(14);
  doc.text(dataset.title, 14, 16);

  autoTable(doc, {
    head: [dataset.headers],
    body: dataset.rows.map((row) =>
      row.map((cell) => (cell == null ? "" : String(cell))),
    ),
    startY: 22,
    styles: { fontSize: 8 },
    headStyles: { fillColor: [216, 90, 48] }, // terracotta brand colour
  });

  doc.save(`${dataset.filename}.pdf`);
}

export function downloadCsvDataset(dataset: ExportDataset): void {
  downloadCsv(`${dataset.filename}.csv`, dataset.headers, dataset.rows);
}
