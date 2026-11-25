import "server-only";

/**
 * Excel (.xlsx) generation (Phase 9) — replaces the legacy `maatwebsite/excel` exports
 * (`AttendanceExport`, `TeacherAttendanceExport`, …). Uses `exceljs`, a pure-JS workbook
 * writer that runs server-side. Route handlers stream the returned bytes as an
 * `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` download.
 */
import ExcelJS from "exceljs";

export type Cell = string | number | null | undefined;

export interface SheetSpec {
  sheetName: string;
  headers: string[];
  rows: Cell[][];
}

export const XLSX_CONTENT_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Build a single-sheet workbook (bold header row, auto-ish column widths) → xlsx bytes. */
export async function buildSheet(spec: SheetSpec): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Super School";
  const ws = wb.addWorksheet(spec.sheetName.slice(0, 31) || "Sheet1");

  ws.addRow(spec.headers);
  ws.getRow(1).font = { bold: true };
  for (const row of spec.rows) {
    ws.addRow(row.map((c) => (c == null ? "" : c)));
  }

  // Width each column to the longest cell (capped), so the sheet is readable.
  ws.columns.forEach((col, i) => {
    let max = spec.headers[i]?.length ?? 10;
    for (const row of spec.rows) {
      const v = row[i];
      if (v != null) max = Math.max(max, String(v).length);
    }
    col.width = Math.min(Math.max(max + 2, 10), 48);
  });

  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf as ArrayBuffer);
}
