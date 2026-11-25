/** Query schemas for the Logs page — shared pagination + search. */
import { z } from "zod";

import { paginationSchema } from "@/lib/validations";

export const logQuerySchema = paginationSchema;
export type LogQuery = z.infer<typeof logQuerySchema>;

/** The audit log: one list, narrowed by what was done and to what. */
export const auditQuerySchema = paginationSchema.extend({
  /** The stored verb — `created`, `approved`, `login`. */
  action: z.string().trim().optional(),
  /** The bare model name — `Kid`, `Incident`. */
  module: z.string().trim().optional(),
});
export type AuditQuery = z.infer<typeof auditQuerySchema>;
