/**
 * Public surface of the Notifications feature. The server-only service
 * (`./services/notifications.service`) — including `notify()` for other features — is imported
 * directly by route handlers/services, never here.
 */
export { NotificationsCenter } from "./components/notifications-center";

export {
  listNotificationsAction,
  unseenCountAction,
  markSeenAction,
  markAllSeenAction,
} from "./actions";

export type { NotificationItem } from "./types";
