/**
 * Zod schemas for Group Conversations — shared by the web actions and `/api/conversations` route
 * handlers. Mirrors the legacy `ConversationGroupController` validation.
 */
import { z } from "zod";

import { paginationSchema } from "@/lib/validations";

export const studentListQuerySchema = paginationSchema;
export type StudentListQuery = z.infer<typeof studentListQuerySchema>;

export const chatTypeSchema = z.enum(["school", "office"]);

/** Contact-list query for the Parent Messaging tabs (School / Office). */
export const contactListQuerySchema = paginationSchema.extend({
  chat_type: chatTypeSchema.default("school"),
});
export type ContactListQuery = z.infer<typeof contactListQuerySchema>;

export const groupQuerySchema = z.object({
  student_id: z.coerce.number().int().positive(),
  chat_type: chatTypeSchema.default("school"),
});
export type GroupQuery = z.infer<typeof groupQuerySchema>;

/**
 * "New Message" broadcast validation (legacy `sendMessageBroadcast`). The kid ids + attachment are
 * read straight off `FormData` in the action (multi-value / File); this validates the scalar shape.
 */
export const broadcastSchema = z.object({
  chat_type: chatTypeSchema.default("school"),
  has_target: z.coerce.boolean(),
  has_content: z.coerce.boolean(),
});
export type BroadcastInput = z.infer<typeof broadcastSchema>;

/** Toggle a parent's conversation between public (0) and private (1). */
export const conversationTypeSchema = z.object({
  group_id: z.coerce.number().int().positive(),
  parent_id: z.coerce.number().int().positive(),
  convo_type: z.coerce.number().int().min(0).max(1),
  admin_id: z.coerce.number().int().positive().optional().nullable(),
  teacher_id: z.coerce.number().int().positive().optional().nullable(),
});
export type ConversationTypeInput = z.infer<typeof conversationTypeSchema>;
