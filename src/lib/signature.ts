/**
 * Signature-pad helpers — shared by the attendance mark/QR forms (client) and the
 * server signature persistence (`saveBase64Upload`). A captured signature is a
 * `data:image/png;base64,…` PNG data-URI; these utilities validate and lightly normalize
 * it so the client never posts an empty/garbage payload and the server can trust the shape.
 *
 * Pure, isomorphic functions — no React, no DOM, no Node-only APIs.
 */

const DATA_URI_RE = /^data:(image\/[a-z+]+);base64,([A-Za-z0-9+/=\s]+)$/i;

/** True when `value` looks like a non-empty base64 PNG/JPEG signature data-URI. */
export function isSignatureDataUri(value: string | null | undefined): boolean {
  if (!value) return false;
  const match = DATA_URI_RE.exec(value.trim());
  if (!match?.[2]) return false;
  // Reject the "blank canvas" case: a few bytes of base64 is never a real signature.
  return match[2].replace(/\s+/g, "").length > 64;
}

/** Trim surrounding whitespace from a data-URI, or null if it isn't a valid signature. */
export function normalizeSignature(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return isSignatureDataUri(trimmed) ? trimmed : null;
}

/**
 * Convert a base64 image data-URI (e.g. a Signature Pad capture) to a `File` so it can be
 * appended to `FormData` and posted to a server action — mirroring how the legacy attendance
 * forms uploaded the signature image. Browser-only (uses `atob`/`File`).
 */
export function dataUriToFile(
  dataUri: string,
  filename = "signature.png",
): File {
  const match = DATA_URI_RE.exec(dataUri.trim());
  if (!match?.[1] || !match[2]) throw new Error("Invalid signature data-URI.");
  const mime = match[1].toLowerCase();
  const binary = atob(match[2].replace(/\s+/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], filename, { type: mime });
}
