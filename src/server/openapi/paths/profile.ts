/**
 * Profile & Settings endpoints (`/api/profile`, `/api/update-profile`).
 * Both require a Bearer token (legacy `HomeControlller@profile/updateProfile`).
 */
import { BEARER, ERR, jsonBody, ok } from "../kit";
import type { PathsObject } from "../types";

const TAG = "Profile & Settings";

const profileSchema = {
  type: "object",
  properties: {
    user_id: { type: "integer", example: 42 },
    role: { type: "integer", example: 2 },
    role_label: { type: "string", example: "Teacher" },
    is_teacher: { type: "boolean", example: true },
    teacher_id: { type: "integer", nullable: true, example: 17 },
    staff_id: { type: "string", nullable: true, example: "T-017" },
    name: { type: "string", nullable: true, example: "Jane Teacher" },
    email: { type: "string", nullable: true, example: "jane@school.org" },
    phone: { type: "string", nullable: true, example: "(305) 555-1234" },
    image: {
      type: "string",
      nullable: true,
      example: "storage/images/users/42.jpg",
    },
    image_url: {
      type: "string",
      nullable: true,
      example: "/api/uploads/images/users/42.jpg",
    },
    gender: { type: "string", nullable: true, example: "Female" },
    dob: { type: "string", nullable: true, example: "1990-04-12" },
    joining_date: { type: "string", nullable: true, example: "2021-08-01" },
    work_days: {
      type: "string",
      nullable: true,
      example: "1,3,5",
      description: "Weekdays worked; null is every weekday. Set by the office.",
    },
    experience: { type: "string", nullable: true, example: "5 years" },
    qualification: { type: "string", nullable: true, example: "M.Ed" },
    disease: { type: "integer", nullable: true, example: null },
    address: { type: "string", nullable: true, example: "123 Main St" },
    city: { type: "string", nullable: true, example: "Fort Lauderdale" },
    state: { type: "string", nullable: true, example: "FL" },
    country: { type: "string", nullable: true, example: "USA" },
    zipcode: { type: "string", nullable: true, example: "33301" },
  },
} as const;

export const profilePaths: PathsObject = {
  "/api/profile": {
    get: {
      tags: [TAG],
      summary: "Get my profile",
      description:
        "Return the authenticated user's profile (with teacher fields when applicable). **Requires a token.**",
      security: BEARER,
      responses: {
        "200": ok("The user's profile.", profileSchema),
        "401": ERR.unauthorized,
        "404": ERR.notFound,
        "500": ERR.serverError,
      },
    },
  },

  "/api/update-profile": {
    post: {
      tags: [TAG],
      summary: "Update my profile",
      description:
        "Update the authenticated user's profile (JSON only; avatar upload is web-only). " +
        "For **teachers/parents**, email/phone changes are routed to admin approval and are " +
        "not applied immediately; other fields save right away. **Requires a token.**",
      security: BEARER,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["name", "email"],
          properties: {
            name: { type: "string", example: "Jane Teacher" },
            email: {
              type: "string",
              format: "email",
              example: "jane@school.org",
            },
            phone: {
              type: "string",
              description: "Optional; blank or a 10-digit number.",
              example: "3055551234",
            },
            gender: { type: "string", nullable: true, example: "Female" },
            dob: { type: "string", nullable: true, example: "1990-04-12" },
            joining_date: {
              type: "string",
              nullable: true,
              example: "2021-08-01",
            },
            experience: { type: "string", nullable: true, example: "5 years" },
            qualification: { type: "string", nullable: true, example: "M.Ed" },
            address: { type: "string", nullable: true, example: "123 Main St" },
            city: {
              type: "string",
              nullable: true,
              example: "Fort Lauderdale",
            },
            state: { type: "string", nullable: true, example: "FL" },
            country: { type: "string", nullable: true, example: "USA" },
            zipcode: { type: "string", nullable: true, example: "33301" },
          },
        },
        {
          example: {
            name: "Jane Teacher",
            email: "jane@school.org",
            phone: "3055551234",
          },
        },
      ),
      responses: {
        "200": ok(
          "Profile updated (returns the refreshed profile).",
          profileSchema,
          {
            message: "Profile updated successfully.",
          },
        ),
        "401": ERR.unauthorized,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },
};
