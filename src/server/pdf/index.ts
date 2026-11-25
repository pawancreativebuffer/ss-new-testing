import "server-only";

/**
 * PDF generation infrastructure — replaces the legacy DomPDF/FPDI stack. Uses
 * `jspdf` (+ `jspdf-autotable`), a pure-JS renderer that runs server-side with no headless
 * browser, so it works in any Node runtime. Feature renderers live alongside this module
 * (`incident-report.ts`, `seizure-report.ts`) and return raw PDF bytes for a route handler to
 * stream back as `application/pdf`.
 */
import path from "node:path";

import { readUpload } from "@/server/storage";

export interface LoadedImage {
  dataUri: string;
  /** jsPDF image format. */
  format: "PNG" | "JPEG";
}

const FORMAT_BY_EXT: Record<string, LoadedImage["format"]> = {
  ".png": "PNG",
  ".jpg": "JPEG",
  ".jpeg": "JPEG",
};

const MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
};

/**
 * Read an uploaded image (from AWS S3 or local fallback) and return it as a base64 data URI
 * for embedding with `doc.addImage`. Best-effort: returns null if the file is missing or an
 * unsupported type, so a PDF renders fine even when a signature/photo is absent.
 */
export async function loadUploadImage(
  relPath: string | null | undefined,
): Promise<LoadedImage | null> {
  if (!relPath) return null;
  const ext = path.extname(relPath).toLowerCase();
  const format = FORMAT_BY_EXT[ext];
  const mime = MIME_BY_EXT[ext];
  if (!format || !mime) return null;

  try {
    const bytes = await readUpload(relPath);
    if (!bytes) return null;
    const base64 = Buffer.from(bytes).toString("base64");
    return { dataUri: `data:${mime};base64,${base64}`, format };
  } catch {
    return null;
  }
}
