/**
 * Authentication endpoints (`/api/auth/*`). Public login/OTP/reset flows plus the
 * authenticated `GET /api/auth/me`. Mirrors the legacy Passport `app-login` payload.
 *
 * This file is the reference template for the other `paths/*` modules: every operation
 * carries tags, summary, description, security, request schema+example, and example
 * success + error responses, all built from the `kit` helpers.
 */
import { BEARER, ERR, jsonBody, ok, PUBLIC } from "../kit";
import type { PathsObject } from "../types";

const TAG = "Authentication";

/** The auth payload returned by login / verify-otp (`buildApiAuthPayload`). */
const authPayloadSchema = {
  type: "object",
  properties: {
    id: { type: "integer", example: 42 },
    name: { type: "string", example: "Jane Teacher" },
    role: {
      type: "integer",
      description:
        "1 Admin · 2 Teacher · 3 Kid · 4 Frontend User · 5 School Admin · 7 Parent.",
      example: 2,
    },
    roleName: { type: "string", example: "Teacher" },
    email: {
      type: "string",
      format: "email",
      nullable: true,
      example: "jane@school.org",
    },
    username: { type: "string", nullable: true, example: "jane.t" },
    image: {
      type: "string",
      nullable: true,
      example: "storage/images/users/42.jpg",
    },
    access_token: {
      type: "string",
      description:
        "JWT Bearer token — send as `Authorization: Bearer <access_token>`.",
      example: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiI0MiJ9.abc123",
    },
  },
} as const;

const loginPayloadExample = {
  data: {
    id: 42,
    name: "Jane Teacher",
    role: 2,
    roleName: "Teacher",
    email: "jane@school.org",
    username: "jane.t",
    image: "storage/images/users/42.jpg",
    access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  },
  message: "User logged in successfully",
  status: 200,
};

export const authPaths: PathsObject = {
  "/api/auth/login": {
    post: {
      tags: [TAG],
      summary: "Password login (mobile)",
      description:
        "Authenticate with **username or email + password** and receive a Bearer access " +
        "token. Mirrors the legacy Passport `app-login`. Provide either `username` or " +
        "`email` (at least one) plus `password`. **Public** — no token required.",
      security: PUBLIC,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["password"],
          properties: {
            username: {
              type: "string",
              description: "Username (or provide `email`).",
              example: "jane.t",
            },
            email: {
              type: "string",
              format: "email",
              description: "Email (or provide `username`).",
              example: "jane@school.org",
            },
            password: {
              type: "string",
              format: "password",
              example: "Secret123",
            },
          },
        },
        { example: { email: "jane@school.org", password: "Secret123" } },
      ),
      responses: {
        "200": ok(
          "Login succeeded — returns the user and access token.",
          authPayloadSchema,
          {
            message: "User logged in successfully",
            example: loginPayloadExample,
          },
        ),
        "401": ERR.unauthorized,
        "403": ERR.forbidden,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/auth/send-otp": {
    post: {
      tags: [TAG],
      summary: "Send login OTP",
      description:
        "Send a one-time code via Twilio Verify (SMS) to a **registered** phone number. " +
        "Allowed for Admin/Teacher/Kid/School-Admin/Parent accounts. 60-second resend " +
        "cooldown. **Public** — no token required.",
      security: PUBLIC,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["phone"],
          properties: {
            phone: {
              type: "string",
              description: "Phone number (any format; normalized server-side).",
              example: "+13055551234",
            },
          },
        },
        { example: { phone: "+13055551234" } },
      ),
      responses: {
        "200": ok(
          "OTP sent.",
          { type: "object", example: {} },
          { message: "OTP sent successfully" },
        ),
        "404": ERR.notFound,
        "422": ERR.validation,
        "429": {
          description: "Resend cooldown active (wait 60 seconds).",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ApiEnvelope" },
              example: {
                data: null,
                message: "Please wait before requesting another code.",
                status: 429,
              },
            },
          },
        },
        "502": {
          description: "OTP provider (Twilio) error.",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ApiEnvelope" },
              example: {
                data: null,
                message: "Could not send code.",
                status: 502,
              },
            },
          },
        },
        "503": {
          description: "OTP not configured on the server.",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ApiEnvelope" },
              example: {
                data: null,
                message: "OTP is not configured.",
                status: 503,
              },
            },
          },
        },
      },
    },
  },

  "/api/auth/verify-otp": {
    post: {
      tags: [TAG],
      summary: "Verify OTP and log in",
      description:
        "Verify the 6-digit code sent by `POST /api/auth/send-otp` and receive a Bearer " +
        "access token (same payload as password login). **Public** — no token required.",
      security: PUBLIC,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["phone", "code"],
          properties: {
            phone: { type: "string", example: "+13055551234" },
            code: {
              type: "string",
              description: "6-digit code.",
              example: "123456",
            },
          },
        },
        { example: { phone: "+13055551234", code: "123456" } },
      ),
      responses: {
        "200": ok(
          "OTP verified — returns the user and access token.",
          authPayloadSchema,
          {
            message: "User logged in successfully",
            example: loginPayloadExample,
          },
        ),
        "401": ERR.unauthorized,
        "404": ERR.notFound,
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/auth/forgot-password": {
    post: {
      tags: [TAG],
      summary: "Request a password reset",
      description:
        "Email a password-reset link if the account exists. Always returns `200` (no " +
        "account enumeration). **Public** — no token required.",
      security: PUBLIC,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["email"],
          properties: {
            email: {
              type: "string",
              format: "email",
              example: "jane@school.org",
            },
          },
        },
        { example: { email: "jane@school.org" } },
      ),
      responses: {
        "200": ok(
          "Reset link sent if the email exists.",
          { type: "object", example: {} },
          { message: "If the email exists, a reset link has been sent." },
        ),
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/auth/reset-password": {
    post: {
      tags: [TAG],
      summary: "Reset password with a token",
      description:
        "Set a new password using the token from the reset email. `password` and " +
        "`confirmPassword` must match. **Public** — no token required.",
      security: PUBLIC,
      requestBody: jsonBody(
        {
          type: "object",
          required: ["token", "email", "password", "confirmPassword"],
          properties: {
            token: { type: "string", example: "a1b2c3d4..." },
            email: {
              type: "string",
              format: "email",
              example: "jane@school.org",
            },
            password: {
              type: "string",
              format: "password",
              minLength: 8,
              example: "NewSecret123",
            },
            confirmPassword: {
              type: "string",
              format: "password",
              example: "NewSecret123",
            },
          },
        },
        {
          example: {
            token: "a1b2c3d4",
            email: "jane@school.org",
            password: "NewSecret123",
            confirmPassword: "NewSecret123",
          },
        },
      ),
      responses: {
        "200": ok(
          "Password updated.",
          { type: "object", example: {} },
          { message: "Password updated successfully" },
        ),
        "400": {
          description: "Invalid or expired reset token.",
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/ApiEnvelope" },
              example: {
                data: null,
                message:
                  "That reset link is no longer valid. Please ask for a new one.",
                status: 400,
              },
            },
          },
        },
        "422": ERR.validation,
        "500": ERR.serverError,
      },
    },
  },

  "/api/auth/logout": {
    post: {
      tags: [TAG],
      summary: "Log out",
      description:
        "Stateless for JWT Bearer tokens — the client should discard the token. Always " +
        "returns success. Send the token so the intent is auditable.",
      security: BEARER,
      responses: {
        "200": ok(
          "Logged out.",
          { type: "object", example: {} },
          { message: "Successfully logged out" },
        ),
        "500": ERR.serverError,
      },
    },
  },

  "/api/auth/me": {
    get: {
      tags: [TAG],
      summary: "Current user",
      description:
        "Return the user resolved from the Bearer access token. **Requires a token.**",
      security: BEARER,
      responses: {
        "200": ok(
          "The authenticated user.",
          { $ref: "#/components/schemas/AuthUser" },
          {
            example: {
              data: {
                id: 42,
                name: "Jane Teacher",
                role: 2,
                roleName: "Teacher",
                email: "jane@school.org",
                username: "jane.t",
                image: "storage/images/users/42.jpg",
              },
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
  "/api/auth/access": {
    get: {
      tags: [TAG],
      summary: "What the signed-in role reaches",
      description:
        "For staff under a written role (role 8): every module with its level (`none`, `read`, `write`, `admin`) and the students it is about (`all`, `rooms`, `assigned`, `own_children`, `none`), read fresh on every call so a change on the Roles page reaches the app the next time it asks. For the built-in roles `access` is `null` — the app keeps their own rules. **Requires a token.**",
      security: BEARER,
      responses: {
        "200": ok(
          "The role and its access.",
          {
            type: "object",
            required: ["role", "access"],
            properties: {
              role: { type: "integer", example: 8 },
              access: {
                type: "object",
                nullable: true,
                additionalProperties: {
                  type: "object",
                  required: ["level", "scope"],
                  properties: {
                    level: {
                      type: "string",
                      enum: ["none", "read", "write", "admin"],
                    },
                    scope: {
                      type: "string",
                      enum: [
                        "all",
                        "rooms",
                        "assigned",
                        "own_children",
                        "none",
                      ],
                    },
                  },
                },
              },
            },
          },
          {
            example: {
              data: {
                role: 8,
                access: {
                  students: { level: "read", scope: "rooms" },
                  notes: { level: "write", scope: "rooms" },
                  payroll: { level: "none", scope: "none" },
                },
              },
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
};
