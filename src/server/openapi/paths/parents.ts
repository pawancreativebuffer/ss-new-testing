/**
 * Parents endpoints (`/api/parents`). A "parent" is a `kid_second_parents` row — a
 * guardian linked to a kid — exactly as the legacy `ParentController` lists them
 * (CLAUDE.md §4). The directory is **read-only** on the API/web: parents are created and
 * edited through the Student wizard, not here.
 *
 * The single operation is guarded by `authorizeSchoolApi` — a valid **Bearer token**
 * whose account is in the school tier (Admin / Teacher / School-Admin) is required; other
 * roles receive `403`.
 */
import {
  BEARER,
  ERR,
  jsonBody,
  ok,
  pageResultSchema,
  paginationBody,
} from "../kit";
import type { PathsObject } from "../types";

const TAG = "Parents";

/** One row in the paginated parents list (`ParentListItem`). */
const parentListItemSchema = {
  type: "object",
  properties: {
    id: {
      type: "integer",
      description: "`kid_second_parents.id`.",
      example: 84,
    },
    name: {
      type: "string",
      nullable: true,
      description:
        "Parent name, falling back to the kid's `guardian_name` (legacy COALESCE).",
      example: "Maria Gomez",
    },
    student_id: {
      type: "integer",
      nullable: true,
      description: "Linked kid id (`kid_id`).",
      example: 128,
    },
    student_name: {
      type: "string",
      nullable: true,
      example: "Diego Gomez",
    },
    phone_number: {
      type: "string",
      nullable: true,
      example: "3055557890",
    },
    image: {
      type: "string",
      nullable: true,
      description: "Linked user's profile image (relative storage path).",
      example: "storage/images/users/59.jpg",
    },
  },
} as const;

export const parentsPaths: PathsObject = {
  "/api/parents": {
    post: {
      tags: [TAG],
      summary: "List parents",
      description:
        "Return a server-paginated parent directory — a read-only view over " +
        "`kid_second_parents` joined to the kid and the linked user, mirroring the legacy " +
        "`ParentController::getParentsList`. Each row carries the parent's name (falling " +
        "back to the kid's `guardian_name`), the associated student, the phone number, and " +
        "the linked user's profile image. Pagination, debounced `search` and allow-listed " +
        "sorting are supplied in the JSON request body (all fields optional). " +
        "**Requires a Bearer token** for a school-tier account " +
        "(Admin / Teacher / School-Admin); other roles receive `403`.",
      security: BEARER,
      requestBody: jsonBody(paginationBody, {
        required: false,
        description: "Pagination, search and sort parameters (all optional).",
        example: { page: 1, pageSize: 20, search: "gomez", sortDir: "asc" },
      }),
      responses: {
        "200": ok(
          "Paginated parents list.",
          pageResultSchema(parentListItemSchema),
          {
            example: {
              data: {
                items: [
                  {
                    id: 84,
                    name: "Maria Gomez",
                    student_id: 128,
                    student_name: "Diego Gomez",
                    phone_number: "3055557890",
                    image: "storage/images/users/59.jpg",
                  },
                  {
                    id: 85,
                    name: "James Carter",
                    student_id: 130,
                    student_name: "Ava Carter",
                    phone_number: "9545551234",
                    image: null,
                  },
                ],
                page: 1,
                pageSize: 20,
                total: 96,
                totalPages: 5,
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
};
