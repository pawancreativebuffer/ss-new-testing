/**
 * Notifications endpoints (`/api/notification/*`). The in-app notification center over the
 * legacy `notifications` table (CLAUDE.md §6, §8): list rows addressed to the caller
 * (`receiver_user_id`), mark them seen, and report the unseen count. Live FCM push delivery is
 * a Phase 9 integration — these endpoints serve the in-app rows.
 *
 * Every operation resolves the caller from the **Bearer access token** (`getBearerUser`); an
 * absent or invalid token yields `401`.
 */
import {
  BEARER,
  ERR,
  ok,
  pageResultSchema,
  paginationParams,
  queryParam,
} from "../kit";
import type { PathsObject } from "../types";

const TAG = "Notifications";

/** One in-app notification row (`NotificationItem`). */
const notificationItemSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 9012 },
    title: {
      type: "string",
      nullable: true,
      example: "New note from Jane Teacher",
    },
    body: {
      type: "string",
      nullable: true,
      example: "Leo had a great morning in the Sunrise Room.",
    },
    data: {
      type: "object",
      nullable: true,
      additionalProperties: true,
      description:
        "Parsed `data` JSON payload (e.g. `{ url, type }`), or null.",
      example: { url: "/notes/451", type: "note" },
    },
    seen: {
      type: "boolean",
      description: "True once seen (`seen_status = 1`).",
      example: false,
    },
    created_at: {
      type: "string",
      nullable: true,
      example: "2024-05-10 09:30 AM",
    },
  },
} as const;

export const notificationsPaths: PathsObject = {
  "/api/notification/get-notification": {
    get: {
      tags: [TAG],
      summary: "List notifications",
      description:
        "Return a server-paginated list of the caller's in-app notifications, newest first " +
        "(mirrors legacy `getNotification`). Reads the `notifications` table by " +
        "`receiver_user_id`. **Requires a Bearer token**; an absent or invalid token " +
        "yields `401`.",
      security: BEARER,
      parameters: [...paginationParams],
      responses: {
        "200": ok(
          "Paginated notifications.",
          pageResultSchema(notificationItemSchema),
          {
            example: {
              data: {
                items: [
                  {
                    id: 9012,
                    title: "New note from Jane Teacher",
                    body: "Leo had a great morning in the Sunrise Room.",
                    data: { url: "/notes/451", type: "note" },
                    seen: false,
                    created_at: "2024-05-10 09:30 AM",
                  },
                ],
                page: 1,
                pageSize: 20,
                total: 34,
                totalPages: 2,
              },
              message: "OK",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/notification/seen-notification": {
    get: {
      tags: [TAG],
      summary: "Mark notifications seen",
      description:
        "Mark one notification seen when `id` is supplied, or **all** of the caller's " +
        "notifications seen when `id` is omitted (mirrors legacy `seenNotification`). Only " +
        "rows addressed to the caller (`receiver_user_id`) are affected. **Requires a Bearer " +
        "token**; an absent or invalid token yields `401`.",
      security: BEARER,
      parameters: [
        queryParam(
          "id",
          "Notification id to mark seen. Omit to mark all of the caller's notifications seen.",
          { type: "integer" },
          { example: 9012 },
        ),
      ],
      responses: {
        "200": ok(
          "Notification(s) marked seen.",
          { type: "object", nullable: true, example: null },
          {
            message: "Notification marked as seen.",
            example: {
              data: null,
              message: "Notification marked as seen.",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/notification/unseen-notification-count": {
    get: {
      tags: [TAG],
      summary: "Unseen notification count",
      description:
        "Return the number of unseen (`seen_status = 0`) notifications addressed to the " +
        "caller (mirrors legacy `unseenNotificationcount`). Used to render the header badge. " +
        "**Requires a Bearer token**; an absent or invalid token yields `401`.",
      security: BEARER,
      responses: {
        "200": ok(
          "The unseen notification count.",
          {
            type: "object",
            properties: { count: { type: "integer", example: 3 } },
          },
          {
            example: { data: { count: 3 }, message: "OK", status: 200 },
          },
        ),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "500": ERR.serverError,
      },
    },
  },
};
