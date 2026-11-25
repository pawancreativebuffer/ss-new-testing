/**
 * Notifications feature DTOs — JSON-safe. Mirror the legacy `notifications` table (CLAUDE.md §6,
 * §8). The in-app center reads rows addressed to `receiver_user_id`; live FCM push delivery is a
 * Phase 9 integration. `seen_status`: 0 = unseen, 1 = seen.
 */

export interface NotificationItem {
  id: number;
  title: string | null;
  body: string | null;
  /** Parsed `data` JSON (e.g. `{ url, type }`), or null. */
  data: Record<string, unknown> | null;
  seen: boolean;
  created_at: string | null;
}
