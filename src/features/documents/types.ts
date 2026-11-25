/**
 * Documents feature DTOs — JSON-safe. Mirror the legacy `documents` + `document_users` +
 * `user_sign_documents` (CLAUDE.md §6). A `document` is either a **Form & Request** (`type = 1`,
 * audience in `send_to`) or a **Document** (`type = 0`, audience in `assign_to`). Specific
 * recipients (teachers + parents) are listed in `document_users`; signers are recorded in
 * `user_sign_documents`.
 */
import { ROLE } from "@/config/constants";

export const DOCUMENT_TYPE = {
  DOCUMENT: 0,
  FORM_REQUEST: 1,
} as const;

/** Sort dropdown (legacy `orderBy`): "" = default (date desc), 1–4 = date/size asc/desc. */
export const DOCUMENT_SORT_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "Sort" },
  { value: "1", label: "By Date ASC" },
  { value: "2", label: "By Date DESC" },
  { value: "3", label: "By Size ASC" },
  { value: "4", label: "By Size DESC" },
];

/**
 * Audience roles a document can be sent to (legacy `send_to` / `assign_to`).
 *
 * Staff, or named children. "All parents" was a third choice and is gone: it
 * made every form a broadcast to the whole school, with nobody able to say who
 * a given form was actually about. A form for a child still reaches that
 * child's family — the child is named on it, and the family is who receives it.
 */
export const DOCUMENT_AUDIENCE: { value: string; label: string }[] = [
  { value: String(ROLE.KID), label: "Students" },
  { value: String(ROLE.TEACHER), label: "Staff" },
];

export function audienceLabel(role: number | null): string {
  if (role === ROLE.TEACHER) return "Staff";
  // Kept for the documents already sent that way, before the choice went.
  if (role === ROLE.PARENT) return "Parents";
  if (role === ROLE.KID) return "Students";
  return "-";
}

export interface DocumentListItem {
  id: number;
  type: number;
  attachment: string | null;
  attachment_url: string | null;
  attachment_size: string | null;
  /** Audience label from `send_to` (forms) or `assign_to` (documents). */
  audience: string;
  signed_count: number;
  /**
   * The child this copy is about, when the reader is their family.
   *
   * Null for the office and for staff — they read the school's list, where the
   * question does not arise — and null on anything sent before the child was
   * recorded against the recipient.
   */
  student_name: string | null;
  created_at: string | null; // "MMM d, yyyy, h:mm A"
}

/** A row in a document's approval list (legacy `documentDetail` → `user_sign_documents`). */
export interface DocumentSignItem {
  id: number;
  signed_file_name: string | null;
  signed_url: string | null;
  size: string | null;
  signer_user_id: number | null;
  student_name: string | null;
  guardian_name: string | null;
  guardian_email: string | null;
  image_url: string | null;
  created_at: string | null;
}

export interface DocumentDetail extends DocumentListItem {
  send_to: number | null;
  assign_to: number | null;
  signers: DocumentSignItem[];
}
