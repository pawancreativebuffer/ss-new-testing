import "server-only";

/**
 * Stamp a signature image onto an existing PDF (legacy `DocumentsController@signedDocument`,
 * which used FPDI to draw the user's `sign` image onto the last page, bottom-right). jsPDF
 * cannot modify an existing PDF, so this uses `pdf-lib` (load → embed image → draw → save).
 */
import { PDFDocument } from "pdf-lib";

export async function stampSignatureOnPdf(
  basePdf: Uint8Array | ArrayBuffer,
  signatureImage: Uint8Array,
  mime: string,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(basePdf);
  const image = mime.includes("png")
    ? await pdf.embedPng(signatureImage)
    : await pdf.embedJpg(signatureImage);

  const pages = pdf.getPages();
  const last = pages[pages.length - 1];
  if (last) {
    const { width } = last.getSize();
    // Bottom-right corner, ~110pt wide signature with a margin (legacy placed a 40mm box there).
    const w = 110;
    const h = (image.height / image.width) * w;
    last.drawImage(image, { x: width - w - 40, y: 40, width: w, height: h });
  }
  return pdf.save();
}
