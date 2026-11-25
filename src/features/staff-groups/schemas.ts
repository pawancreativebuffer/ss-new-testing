/**
 * Zod schemas for Staff Groups — shared by the web actions and `/api/group-messages` route
 * handlers. Mirrors the legacy `StaffGroupController` validation (name + a teacher-id array).
 */
import { z } from "zod";

export const staffGroupStoreSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(255),
  teacher_ids: z.array(z.coerce.number().int().positive()).default([]),
});
export type StaffGroupStoreInput = z.infer<typeof staffGroupStoreSchema>;

export const staffGroupUpdateSchema = staffGroupStoreSchema.extend({
  id: z.coerce.number().int().positive(),
});
export type StaffGroupUpdateInput = z.infer<typeof staffGroupUpdateSchema>;

export const removeMembersSchema = z.object({
  member_ids: z.array(z.coerce.number().int().positive()).min(1),
});
export type RemoveMembersInput = z.infer<typeof removeMembersSchema>;
