/**
 * Zod schemas for the Documents feature — shared by the web form/actions and the
 * `/api/documents` route handlers. Ports the legacy `DocumentsController` validation: type
 * (0 Document / 1 Form & Request) + attachment required; forms require `send_to`, documents
 * require `assign_to`; optional teacher/kid recipient lists feed `document_users`.
 */
import { z } from "zod";

import { paginationSchema } from "@/lib/validations";

const idArray = z
  .array(z.coerce.number().int().positive())
  .optional()
  .default([]);

/** Create payload (JSON `payload` of the multipart form; the `attachment` file is separate). */
export const documentCreateSchema = z
  .object({
    type: z.coerce
      .number()
      .int()
      .refine((v) => v === 0 || v === 1, {
        message: "Choose Document or Form & Request.",
      }),
    send_to: z.coerce.number().int().positive().optional().nullable(),
    assign_to: z.coerce.number().int().positive().optional().nullable(),
    teacher_ids: idArray,
    kid_ids: idArray,
  })
  .superRefine((val, ctx) => {
    if (val.type === 1 && !val.send_to) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["send_to"],
        message: "Choose who this is for.",
      });
    }
    if (val.type === 0 && !val.assign_to) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["assign_to"],
        message: "Choose who this is for.",
      });
    }
  });
export type DocumentCreateInput = z.infer<typeof documentCreateSchema>;

/** List query — `type` selects Forms (1) vs Documents (0); optional sort (legacy `orderBy`). */
export const documentListQuerySchema = paginationSchema.extend({
  type: z.coerce.number().int().min(0).max(1).default(1),
  orderBy: z.coerce.number().int().min(1).max(4).optional(),
  /** Uploaded between these days, inclusive (`YYYY-MM-DD`). */
  start_date: z.string().trim().optional(),
  end_date: z.string().trim().optional(),
  /** `1` only the ones somebody has signed, `0` only the ones nobody has. */
  signed: z.coerce.number().int().min(0).max(1).optional(),
  /**
   * A `kids.id` — for a family reading one child at a time.
   *
   * Only a Parent / Kid is narrowed by it; the office and the staff see the
   * school's whole list either way.
   */
  student_id: z.coerce.number().int().positive().optional(),
});
export type DocumentListQuery = z.infer<typeof documentListQuerySchema>;

/** Sign a document (legacy `signedDocument`) — the signed file travels as a FormData part. */
export const signDocumentSchema = z.object({
  document_id: z.coerce.number().int().positive(),
});
export type SignDocumentInput = z.infer<typeof signDocumentSchema>;
