/** Gift Cards + pledge Order DTOs — JSON-safe. */
export interface GiftCardItem {
  id: number;
  name: string;
  type: string | null;
  variety: string;
  price: number;
  discount: number;
  image: string | null;
  image_url: string | null;
  description: string | null;
}

export interface PledgeOrder {
  id: number;
  pledge_id: string;
  card_name: string | null;
  price: number;
  quantity: number;
  name: string | null;
  email: string | null;
  child_name: string | null;
  card_status: string | null;
  pledge_type: string | null;
  variety: string;
  created_at: string | null;
}

/** Gift-card varieties (legacy `variety` column). */
export const GIFT_VARIETY = {
  PLEDGE: "Pledge Gift Cards",
  SHOE: "Donate Shoe",
} as const;
