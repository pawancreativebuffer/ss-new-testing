/**
 * Messaging endpoints — Direct messages (`/api/messages/*`), Group conversations
 * (`/api/conversations/*`) and Staff groups (`/api/group-messages/*`).
 *
 * The `/api/messages/*` routes require only a valid **Bearer token** (`getBearerUser`) —
 * any authenticated account may message its contacts. The `/api/conversations/*` and
 * `/api/group-messages/*` routes are guarded by `authorizeSchoolApi` — the Bearer account
 * must be in the school tier (Admin / Teacher / School-Admin); other roles receive `403`.
 *
 * Messaging **metadata** (contacts, message rows, groups, members) lives in MySQL, while the
 * live group/staff-group **message bodies** live in Firestore — the group endpoints surface
 * the Firestore-sourced last-message preview + seen status, falling back to empty when
 * Firebase is not configured. Direct 1:1 message bodies persist in MySQL (`messages.message`).
 */
import {
  BEARER,
  created,
  ERR,
  jsonBody,
  ok,
  pathParam,
  queryParam,
} from "../kit";
import type { PathsObject } from "../types";

const MESSAGES = "Messages";
const CONVERSATIONS = "Conversations";
const GROUP_MESSAGES = "Group Messages";

/** One person in the direct-message contact list (`ContactItem`). */
const contactItemSchema = {
  type: "object",
  properties: {
    user_id: { type: "integer", example: 88 },
    name: { type: "string", nullable: true, example: "Maria Parent" },
    role: {
      type: "integer",
      nullable: true,
      description: "1 Admin · 2 Teacher · 5 School Admin · 7 Parent.",
      example: 7,
    },
    role_name: { type: "string", example: "Parent" },
    image_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/images/users/88.jpg",
    },
    last_message: {
      type: "string",
      nullable: true,
      example: "Thank you so much!",
    },
    last_message_at: {
      type: "string",
      format: "date-time",
      nullable: true,
      example: "2024-05-10T14:32:00.000Z",
    },
    last_sender_name: {
      type: "string",
      nullable: true,
      description: "Display name of whoever sent the last message.",
      example: "Maria Parent",
    },
    last_sender_label: {
      type: "string",
      nullable: true,
      description:
        "Short role label for the last sender — Admin · Staff · Parent.",
      example: "Parent",
    },
    unseen_count: {
      type: "integer",
      description:
        "Messages from this contact to the current user that are still unseen.",
      example: 2,
    },
    chat_doc_id: {
      type: "string",
      nullable: true,
      description:
        "Firestore chat document id (staff/admin 1:1 chat); null for direct DB threads.",
      example: null,
    },
    status: {
      type: "string",
      enum: ["unread", "seen", "delivered", "none"],
      example: "unread",
    },
  },
} as const;

/** One message in a thread (`MessageItem`). */
const messageItemSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 5012 },
    sender_id: { type: "integer", nullable: true, example: 42 },
    receiver_id: { type: "integer", nullable: true, example: 88 },
    message: {
      type: "string",
      nullable: true,
      example: "Here are today's photos.",
    },
    file_url: {
      type: "string",
      nullable: true,
      description: "Attachment URL when the message carries a file.",
      example: "/api/uploads/message/1699999999.jpg",
    },
    status: { type: "integer", description: "0 Unseen · 1 Seen.", example: 1 },
    created_at: {
      type: "string",
      format: "date-time",
      nullable: true,
      example: "2024-05-10T14:30:00.000Z",
    },
    is_mine: {
      type: "boolean",
      description: "True when the current user sent it.",
      example: true,
    },
    sender_name: { type: "string", nullable: true, example: "Jane Teacher" },
    sender_image_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/images/users/42.jpg",
    },
  },
} as const;

/** The other party's header for an open thread (`ThreadHeader`). */
const threadHeaderSchema = {
  type: "object",
  properties: {
    user_id: { type: "integer", example: 88 },
    name: { type: "string", nullable: true, example: "Maria Parent" },
    role: { type: "integer", nullable: true, example: 7 },
    role_name: { type: "string", example: "Parent" },
    image_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/images/users/88.jpg",
    },
  },
} as const;

/** A person in a group roster (`GroupPerson`). */
const groupPersonSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 42 },
    name: { type: "string", nullable: true, example: "Jane Teacher" },
    image_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/images/users/42.jpg",
    },
  },
} as const;

/** A staff group with its members + Firestore last-message preview (`StaffGroupItem`). */
const staffGroupItemSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 7 },
    name: { type: "string", example: "Sunrise Room Team" },
    conversation_id: {
      type: "string",
      nullable: true,
      description: "Firestore staff-group chat document id.",
      example: "b3d1c9a2-4f7e-4a11-9c2e-1d2f3a4b5c6d",
    },
    members: {
      type: "array",
      items: {
        type: "object",
        properties: {
          staff_id: {
            type: "integer",
            description:
              "`users.id` for admins (role 5) · `teachers.id` for teachers (role 2).",
            example: 17,
          },
          role: {
            type: "string",
            nullable: true,
            description: '"5" Admin · "2" Teacher.',
            example: "2",
          },
          name: { type: "string", nullable: true, example: "Jane Teacher" },
          is_admin: { type: "boolean", example: false },
        },
      },
    },
    last_message: {
      type: "string",
      nullable: true,
      example: "Staff meeting at 3pm.",
    },
    last_sender_name: {
      type: "string",
      nullable: true,
      example: "Anita Admin",
    },
    last_sender_label: { type: "string", nullable: true, example: "Admin" },
    last_activity: {
      type: "string",
      format: "date-time",
      nullable: true,
      example: "2024-05-10T15:00:00.000Z",
    },
    status: {
      type: "string",
      enum: ["unread", "seen", "delivered", "none"],
      example: "delivered",
    },
  },
} as const;

export const messagesPaths: PathsObject = {
  "/api/messages/contact-list": {
    get: {
      tags: [MESSAGES],
      summary: "List messageable contacts",
      description:
        "Return the teachers + parents the current user can direct-message (legacy " +
        "`MessageController::getContactList`), each annotated with the last message, sender " +
        "label and unseen count, ordered most-recent-conversation first. `search` filters by " +
        "name. **Requires a Bearer token** (any authenticated account).",
      security: BEARER,
      parameters: [
        queryParam(
          "search",
          "Filter contacts by name.",
          { type: "string" },
          { example: "maria" },
        ),
      ],
      responses: {
        "200": ok(
          "The contact list.",
          { type: "array", items: contactItemSchema },
          {
            example: {
              data: [
                {
                  user_id: 88,
                  name: "Maria Parent",
                  role: 7,
                  role_name: "Parent",
                  image_url: "/api/uploads/images/users/88.jpg",
                  last_message: "Thank you so much!",
                  last_message_at: "2024-05-10T14:32:00.000Z",
                  last_sender_name: "Maria Parent",
                  last_sender_label: "Parent",
                  unseen_count: 2,
                  chat_doc_id: null,
                  status: "unread",
                },
              ],
              message: "OK",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "500": ERR.serverError,
      },
    },
  },

  "/api/messages/single-user-message/{id}/{role}": {
    get: {
      tags: [MESSAGES],
      summary: "Get thread with a user",
      description:
        "Return the direct-message thread between the current user and user `id` (legacy " +
        "`getSingleUserMessage`). **Opening the thread marks the other party's messages to you " +
        "as seen.** `role` is accepted for legacy URL parity only — the other user is resolved " +
        "by `id`. **Requires a Bearer token** (any authenticated account).",
      security: BEARER,
      parameters: [
        pathParam("id", "The other user's id.", { type: "integer" }, 88),
        pathParam(
          "role",
          "The other user's role (legacy URL parity only; ignored server-side).",
          { type: "integer" },
          7,
        ),
      ],
      responses: {
        "200": ok(
          "The thread — the other party's header plus the ordered messages.",
          {
            type: "object",
            properties: {
              contact: threadHeaderSchema,
              messages: { type: "array", items: messageItemSchema },
            },
          },
          {
            example: {
              data: {
                contact: {
                  user_id: 88,
                  name: "Maria Parent",
                  role: 7,
                  role_name: "Parent",
                  image_url: "/api/uploads/images/users/88.jpg",
                },
                messages: [
                  {
                    id: 5012,
                    sender_id: 42,
                    receiver_id: 88,
                    message: "Here are today's photos.",
                    file_url: "/api/uploads/message/1699999999.jpg",
                    status: 1,
                    created_at: "2024-05-10T14:30:00.000Z",
                    is_mine: true,
                    sender_name: "Jane Teacher",
                    sender_image_url: "/api/uploads/images/users/42.jpg",
                  },
                ],
              },
              message: "OK",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "404": ERR.notFound,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/messages/seen-status/{user_id}": {
    get: {
      tags: [MESSAGES],
      summary: "Mark a contact's messages seen",
      description:
        "Mark all messages from `user_id` to the current user as seen (legacy " +
        "`MessageController::seenStatus`). Returns `data: null`. **Requires a Bearer token** " +
        "(any authenticated account).",
      security: BEARER,
      parameters: [
        pathParam(
          "user_id",
          "The sender's user id whose messages are marked seen.",
          { type: "integer" },
          88,
        ),
      ],
      responses: {
        "200": ok(
          "Seen status updated.",
          { type: "object", nullable: true, example: null },
          {
            message: "Message status changed successfully.",
            example: {
              data: null,
              message: "Message status changed successfully.",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/messages/store": {
    post: {
      tags: [MESSAGES],
      summary: "Send a direct message",
      description:
        "Send a 1:1 direct message (legacy `MessageController::store`). Accepts JSON " +
        "`{ receiver_id, message }` **or** `multipart/form-data` with `receiver_id`, `message` " +
        "and an optional `file`. A `message` and/or a `file` is required. The body persists in " +
        "MySQL and an FCM push is sent to the recipient. **Requires a Bearer token** (any " +
        "authenticated account).",
      security: BEARER,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["receiver_id"],
          properties: {
            receiver_id: {
              type: "integer",
              description: "Recipient user id.",
              example: 88,
            },
            message: {
              type: "string",
              nullable: true,
              description:
                "Message body. Required unless a `file` is uploaded (multipart only).",
              example: "Here are today's photos.",
            },
          },
        },
        { example: { receiver_id: 88, message: "Here are today's photos." } },
      ),
      responses: {
        "200": ok(
          "Message sent — returns the created message.",
          messageItemSchema,
          {
            message: "Message sent successfully.",
            example: {
              data: {
                id: 5013,
                sender_id: 42,
                receiver_id: 88,
                message: "Here are today's photos.",
                file_url: null,
                status: 0,
                created_at: "2024-05-10T15:10:00.000Z",
                is_mine: true,
                sender_name: "Jane Teacher",
                sender_image_url: "/api/uploads/images/users/42.jpg",
              },
              message: "Message sent successfully.",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/conversations/get-group-members": {
    get: {
      tags: [CONVERSATIONS],
      summary: "Open a student's group",
      description:
        "Fetch (or first-create) a kid's School / Office group and return its auto-populated " +
        "roster — School Admins, the kid's parents, and (School only) the kid's room teachers — " +
        "plus any private parent conversations (legacy `ConversationGroupController::" +
        "getGroupMembersByKidId`). Group message bodies live in Firestore under `group_uuid`. " +
        "**Requires a Bearer token** for a school-tier account (Admin / Teacher / School-Admin); " +
        "other roles receive `403`.",
      security: BEARER,
      parameters: [
        queryParam(
          "student_id",
          "The kid (student) id.",
          { type: "integer" },
          { required: true, example: 128 },
        ),
        queryParam(
          "chatType",
          "Which group to open.",
          { type: "string", enum: ["school", "office"], default: "school" },
          { example: "school" },
        ),
      ],
      responses: {
        "200": ok(
          "The group with its roster and private conversations.",
          {
            type: "object",
            properties: {
              group_id: { type: "integer", example: 34 },
              group_uuid: {
                type: "string",
                nullable: true,
                example: "9f2c1a7b-6e4d-4a90-8b12-0c3d4e5f6a7b",
              },
              chat_type: {
                type: "string",
                enum: ["school", "office"],
                example: "school",
              },
              group_type: {
                type: "integer",
                description: "1 School · 2 Office.",
                example: 1,
              },
              student: groupPersonSchema,
              admins: { type: "array", items: groupPersonSchema },
              parents: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    ...groupPersonSchema.properties,
                    is_private: {
                      type: "boolean",
                      description:
                        "True when this parent switched to a private 1:1 chat.",
                      example: false,
                    },
                  },
                },
              },
              teachers: { type: "array", items: groupPersonSchema },
              conversations: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    conversation_id: {
                      type: "string",
                      nullable: true,
                      example: "c1d2e3f4-5678-49ab-9cde-f0123456789a",
                    },
                    parent_id: { type: "integer", nullable: true, example: 88 },
                    parent_name: {
                      type: "string",
                      nullable: true,
                      example: "Maria Parent",
                    },
                  },
                },
              },
            },
          },
          {
            example: {
              data: {
                group_id: 34,
                group_uuid: "9f2c1a7b-6e4d-4a90-8b12-0c3d4e5f6a7b",
                chat_type: "school",
                group_type: 1,
                student: {
                  id: 128,
                  name: "Alex Kid",
                  image_url: "/api/uploads/images/kids/128.jpg",
                },
                admins: [
                  {
                    id: 3,
                    name: "Anita Admin",
                    image_url: "/api/uploads/images/users/3.jpg",
                  },
                ],
                parents: [
                  {
                    id: 88,
                    name: "Maria Parent",
                    image_url: "/api/uploads/images/users/88.jpg",
                    is_private: false,
                  },
                ],
                teachers: [
                  {
                    id: 42,
                    name: "Jane Teacher",
                    image_url: "/api/uploads/images/users/42.jpg",
                  },
                ],
                conversations: [],
              },
              message: "OK",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "404": ERR.notFound,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/conversations/update-conversation-type": {
    post: {
      tags: [CONVERSATIONS],
      summary: "Toggle a parent conversation public/private",
      description:
        "Switch a parent's group conversation between **public (0)** and **private (1)** " +
        "(legacy `ConversationGroupController::updateConversationType`). Flips the parent's " +
        "`group_member.type` and creates / soft-deletes the matching private `conversations` " +
        "row. `admin_id` defaults to the caller when omitted. Returns `data: null`. **Requires " +
        "a Bearer token** for a school-tier account; other roles receive `403`.",
      security: BEARER,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["group_id", "parent_id", "convo_type"],
          properties: {
            group_id: { type: "integer", example: 34 },
            parent_id: { type: "integer", example: 88 },
            convo_type: {
              type: "integer",
              enum: [0, 1],
              description: "0 Public · 1 Private.",
              example: 1,
            },
            admin_id: {
              type: "integer",
              nullable: true,
              description: "Defaults to the caller.",
              example: 3,
            },
            teacher_id: { type: "integer", nullable: true, example: 42 },
          },
        },
        { example: { group_id: 34, parent_id: 88, convo_type: 1 } },
      ),
      responses: {
        "200": ok(
          "Conversation type updated.",
          { type: "object", nullable: true, example: null },
          {
            message: "Conversation type updated successfully.",
            example: {
              data: null,
              message: "Conversation type updated successfully.",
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

  "/api/group-messages/create-staff-groups": {
    post: {
      tags: [GROUP_MESSAGES],
      summary: "Create a staff group",
      description:
        "Create a staff group with a Firestore `conversation_id` (legacy " +
        "`StaffGroupController::storeGroupWithMembers`). Every School Admin is added " +
        "automatically; supply the teachers via `teacher_ids` (or the legacy " +
        "`members: [{ staff_id }]` shape). **Requires a Bearer token** for School Admin — " +
        "a group is started by the office; every other role receives `403`.",
      security: BEARER,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["name"],
          properties: {
            name: {
              type: "string",
              minLength: 1,
              maxLength: 255,
              example: "Sunrise Room Team",
            },
            teacher_ids: {
              type: "array",
              items: { type: "integer" },
              description: "Teacher (`teachers.id`) members to add.",
              example: [17, 21],
            },
            members: {
              type: "array",
              description: "Legacy alternative to `teacher_ids`.",
              items: {
                type: "object",
                properties: { staff_id: { type: "integer", example: 17 } },
              },
            },
          },
        },
        { example: { name: "Sunrise Room Team", teacher_ids: [17, 21] } },
      ),
      responses: {
        "201": created(
          "Staff group created — returns the new group id.",
          {
            type: "object",
            properties: { id: { type: "integer", example: 7 } },
          },
          {
            message: "Staff group created successfully",
            example: {
              data: { id: 7 },
              message: "Staff group created successfully",
              status: 201,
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

  "/api/group-messages/staff-groups-with-members": {
    get: {
      tags: [GROUP_MESSAGES],
      summary: "List staff groups with members",
      description:
        "Return every staff group with its resolved members (admins + teachers) and the " +
        "Firestore-sourced last-message preview / seen status (legacy " +
        "`StaffGroupController::getGroupsWithMembers`). **Requires a Bearer token** for a " +
        "school-tier account; other roles receive `403`.",
      security: BEARER,
      responses: {
        "200": ok(
          "The staff groups.",
          { type: "array", items: staffGroupItemSchema },
          {
            example: {
              data: [
                {
                  id: 7,
                  name: "Sunrise Room Team",
                  conversation_id: "b3d1c9a2-4f7e-4a11-9c2e-1d2f3a4b5c6d",
                  members: [
                    {
                      staff_id: 3,
                      role: "5",
                      name: "Anita Admin",
                      is_admin: true,
                    },
                    {
                      staff_id: 17,
                      role: "2",
                      name: "Jane Teacher",
                      is_admin: false,
                    },
                  ],
                  last_message: "Staff meeting at 3pm.",
                  last_sender_name: "Anita Admin",
                  last_sender_label: "Admin",
                  last_activity: "2024-05-10T15:00:00.000Z",
                  status: "delivered",
                },
              ],
              message: "OK",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "500": ERR.serverError,
      },
    },
  },

  "/api/group-messages/staff-group/{id}": {
    delete: {
      tags: [GROUP_MESSAGES],
      summary: "Delete a staff group",
      description:
        "Soft-delete a staff group and its members (legacy `StaffGroupController::deleteGroup`; " +
        "writes an activity-log entry). Returns `data: null`. **Requires a Bearer token** for a " +
        "school-tier account; other roles receive `403`.",
      security: BEARER,
      parameters: [pathParam("id", "Staff group id.", { type: "integer" }, 7)],
      responses: {
        "200": ok(
          "Staff group deleted.",
          { type: "object", nullable: true, example: null },
          {
            message: "Staff group and its members deleted successfully",
            example: {
              data: null,
              message: "Staff group and its members deleted successfully",
              status: 200,
            },
          },
        ),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "404": ERR.notFound,
        "500": ERR.serverError,
      },
    },
  },

  "/api/group-messages/staff-groups/{groupId}/remove-members": {
    post: {
      tags: [GROUP_MESSAGES],
      summary: "Remove members from a staff group",
      description:
        "Remove the given members from a staff group (legacy " +
        "`StaffGroupController::removeGroupMembers`). Returns `data: null`. **Requires a Bearer " +
        "token** for a school-tier account; other roles receive `403`.",
      security: BEARER,
      parameters: [
        pathParam("groupId", "Staff group id.", { type: "integer" }, 7),
      ],
      requestBody: jsonBody(
        {
          type: "object",
          required: ["member_ids"],
          properties: {
            member_ids: {
              type: "array",
              minItems: 1,
              items: { type: "integer" },
              description:
                "Member ids to remove (`staff_id` values from the group's members).",
              example: [17, 21],
            },
          },
        },
        { example: { member_ids: [17, 21] } },
      ),
      responses: {
        "200": ok(
          "Members removed.",
          { type: "object", nullable: true, example: null },
          {
            message: "Selected members removed from the group successfully",
            example: {
              data: null,
              message: "Selected members removed from the group successfully",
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
};
