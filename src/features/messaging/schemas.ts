/**
 * Zod schemas for the Messaging feature — shared by the web actions and the `/api/messages`
 * route handlers. Mirrors the legacy `MessageController` validation (a message needs a
 * `receiver_id`, plus a body and/or a file).
 */
import { z } from "zod";

export const contactListQuerySchema = z.object({
  search: z.string().trim().optional(),
});
export type ContactListQuery = z.infer<typeof contactListQuerySchema>;

/** Send a direct message (the JSON body; the web action also accepts a file part). */
export const sendMessageSchema = z.object({
  receiver_id: z.coerce.number().int().positive(),
  message: z.string().trim().optional().nullable(),
});
export type SendMessageInput = z.infer<typeof sendMessageSchema>;
