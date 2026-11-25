/**
 * Zod schemas for the Gift Cards storefront (legacy `HomeController` gift-card flow). The
 * pledge captures the donor's contact + the cart's delivery options; the gift-card id +
 * quantity drive a server-side price re-check.
 */
import { z } from "zod";

import { emailSchema } from "@/lib/validations";

export const giftCardListQuerySchema = z.object({
  variety: z.string().optional(),
  search: z.string().optional(),
  maxDiscount: z.coerce.number().optional(),
});
export type GiftCardListQuery = z.infer<typeof giftCardListQuerySchema>;

export const pledgeSchema = z.object({
  gift_card_id: z.coerce.number().int().positive(),
  quantity: z.coerce.number().int().min(1).default(1),
  name: z
    .string()
    .trim()
    .min(1, "Your name is required")
    .max(255, "Keep the name to 255 characters"),
  phone: z.string().trim().min(1, "Phone is required").max(50),
  email: emailSchema,
  child_name: z.string().trim().min(1, "Child's name is required").max(255),
  /** 0 = use the card discount; 1 = donate the full price. */
  accept_discount: z.coerce.number().int().min(0).max(1).default(0),
  delivery_option: z.string().trim().max(50).default("send-as-gift"),
  delivery_mode: z.string().trim().max(50).default("email"),
});
export type PledgeInput = z.infer<typeof pledgeSchema>;
