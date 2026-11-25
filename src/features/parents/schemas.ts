/**
 * Zod schema for the Parents list query (pagination + search). Parents are read-only on
 * the web, so there is no create/update schema.
 */
import type { z } from "zod";

import { paginationSchema } from "@/lib/validations";

export const parentListQuerySchema = paginationSchema;
export type ParentListQuery = z.infer<typeof parentListQuerySchema>;
