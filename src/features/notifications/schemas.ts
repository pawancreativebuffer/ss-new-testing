/**
 * Zod schemas for the Notifications feature — shared by the web actions and `/api/notification`
 * route handlers.
 */
import { type z } from "zod";

import { paginationSchema } from "@/lib/validations";

export const notificationListQuerySchema = paginationSchema;
export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;
