/** A completed website donation (subset of the `donations` row used by the UI). */
export interface DonationView {
  id: number;
  amount: number;
  donate_type: string | null;
  dedicatees_name: string | null;
  donation_status: string | null;
  receipt_url: string | null;
  created_at: string | null;
}

/** Preset donation amounts (legacy donate-form radio buttons: $25 / $50 / $100 / $250). */
export const DONATION_PRESETS = [25, 50, 100, 250] as const;

export const DEDICATION_TYPES = ["In Honor Of", "In Memory Of"] as const;
export type DedicationType = (typeof DEDICATION_TYPES)[number];
