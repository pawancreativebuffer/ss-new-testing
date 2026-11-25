/** Fundraising DTOs — JSON-safe (no Prisma `BigInt`/`Date`). */

export interface EventListItem {
  id: number;
  name: string | null;
  slug: string | null;
  date: string | null;
  status: number;
  created_at: string | null;
}

export interface SponsoredImage {
  id: number;
  image: string | null;
  url: string | null;
}

export interface EventDetail {
  id: number;
  name: string | null;
  slug: string | null;
  date: string | null;
  start_time: string | null;
  end_time: string | null;
  time: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  zip_code: number | null;
  goal_total_amount: number | null;
  main_heading: string | null;
  sub_heading: string | null;
  donation_text: string | null;
  background_image: string | null;
  background_image_url: string | null;
  banner_image: string | null;
  banner_image_url: string | null;
  banner_image2: string | null;
  banner_image2_url: string | null;
  donation_image: string | null;
  donation_image_url: string | null;
  status: number;
  created_at: string | null;
  sponsored_images: SponsoredImage[];
}

export interface EventTotals {
  totalSponsorships: number;
  totalTickets: number;
  totalOrderAmount: number;
  totalDonations: number;
  totalAchieved: number;
}

/** A row in the Website Donations ("All Donators") table. */
export interface WebsiteDonationItem {
  id: number;
  email: string | null;
  amount: number | null;
  /** Resolved per legacy rule: "Anonymous" when the donor opted out. */
  dedicatees_name: string | null;
  recipient_email: string | null;
  donate_type: string | null;
  created_at: string | null;
}

/** The four single-image slots an event carries (used by the upload form + image delete). */
export type EventImageField =
  | "background_image"
  | "banner_image"
  | "banner_image2"
  | "donation_image";
