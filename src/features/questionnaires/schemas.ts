/**
 * Zod schemas for the Questionnaires feature — shared by the web forms/actions and the
 * `/api/questionnaire` route handlers. Ports the legacy `QuestionnaireController` validation:
 * a question requires text + an input type; Multiple Choice requires at least one option.
 */
import { z } from "zod";

import { paginationSchema } from "@/lib/validations";

const inputType = z.enum(["Input", "Multiple Choice"]);

/** Create/update a question (web). Options are ignored unless the type is Multiple Choice. */
export const questionStoreSchema = z
  .object({
    question: z.string().trim().min(1, "Question is required").max(255),
    input_type: inputType,
    options: z.array(z.string().trim()).optional().default([]),
  })
  .superRefine((val, ctx) => {
    if (val.input_type === "Multiple Choice") {
      const filled = val.options.filter((o) => o.trim() !== "");
      if (filled.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["options"],
          message: "Add at least one option.",
        });
      }
    }
  });
export type QuestionStoreInput = z.infer<typeof questionStoreSchema>;

export const questionUpdateSchema = z
  .object({
    id: z.coerce.number().int().positive(),
    question: z.string().trim().min(1, "Question is required").max(255),
    input_type: inputType,
    options: z.array(z.string().trim()).optional().default([]),
  })
  .superRefine((val, ctx) => {
    if (val.input_type === "Multiple Choice") {
      const filled = val.options.filter((o) => o.trim() !== "");
      if (filled.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["options"],
          message: "Add at least one option.",
        });
      }
    }
  });
export type QuestionUpdateInput = z.infer<typeof questionUpdateSchema>;

export const questionListQuerySchema = paginationSchema;
export type QuestionListQuery = z.infer<typeof questionListQuerySchema>;

export const responseListQuerySchema = paginationSchema;
export type ResponseListQuery = z.infer<typeof responseListQuerySchema>;

/* -------------------------------- API: answers ------------------------------ */

/** One answer in a response submission (legacy `storeQuestionnaireAns`). */
const answerSchema = z.object({
  question_id: z.coerce.number().int().positive(),
  options_ids: z.array(z.coerce.string()).optional(),
  answer: z.string().optional().nullable(),
});

/** Submit a set of answers for the authenticated user. */
export const storeAnswersSchema = z.object({
  data: z.array(answerSchema).min(1),
});
export type StoreAnswersInput = z.infer<typeof storeAnswersSchema>;

/** Replace a given user's answers (legacy `updateUserQuestions`). */
export const updateUserAnswersSchema = z.object({
  data: z.object({
    user_id: z.coerce.number().int().positive(),
    answers: z.array(answerSchema).min(1),
  }),
});
export type UpdateUserAnswersInput = z.infer<typeof updateUserAnswersSchema>;
