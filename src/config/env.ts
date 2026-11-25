/**
 * Type-safe, validated environment variables.
 *
 * Uses `@t3-oss/env-nextjs` (chosen over hand-rolled `process.env` access because it
 * validates at build/boot time, gives full TypeScript inference, and enforces the
 * server/client boundary — server secrets can never leak into client bundles).
 *
 * Add new variables here AND to `.env.example`. Never read `process.env` directly
 * elsewhere in the app — import from `@/config/env` instead.
 */
import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

export const env = createEnv({
  /**
   * Server-only secrets. Never exposed to the browser.
   */
  server: {
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),

    // Database (legacy MySQL `school_management_new` during migration; see CLAUDE.md §6)
    DATABASE_URL: z.string().url().optional(),

    // Auth
    AUTH_SECRET: z.string().min(1).optional(),
    JWT_SECRET: z.string().min(1).optional(),

    // Payments
    STRIPE_SECRET_KEY: z.string().optional(),
    STRIPE_WEBHOOK_SECRET: z.string().optional(),
    SQUARE_ACCESS_TOKEN: z.string().optional(),
    SQUARE_LOCATION_ID: z.string().optional(),

    // SMS / OTP
    TWILIO_ACCOUNT_SID: z.string().optional(),
    TWILIO_AUTH_TOKEN: z.string().optional(),
    TWILIO_VERIFY_SID: z.string().optional(),
    /**
     * Where a plain SMS is sent from — a Twilio number, or a Messaging Service.
     *
     * Verify sends the OTP and needs neither; anything the school writes itself
     * (an unread-message nudge, say) does. With neither set, those messages are
     * simply not sent rather than half-sent.
     */
    TWILIO_FROM_NUMBER: z.string().optional(),
    TWILIO_MESSAGING_SERVICE_SID: z.string().optional(),
    DEFAULT_COUNTRY_CODE: z.string().default("+1"),
    // Dev-only OTP bypass: comma-separated local phone numbers that can log in with
    // OTP_BYPASS_CODE instead of a real Twilio SMS. Hard-disabled in production
    // (see otp.service.ts) so it can never become a backdoor like the legacy app.
    OTP_BYPASS_NUMBERS: z.string().optional(),
    OTP_BYPASS_CODE: z.string().default("000000"),

    // Firebase Admin (Firestore chat + FCM push)
    FIREBASE_PROJECT_ID: z.string().optional(),
    FIREBASE_CLIENT_EMAIL: z.string().optional(),
    FIREBASE_PRIVATE_KEY: z.string().optional(),
    /** Firestore collection holding chat documents (legacy `chats`). */
    FIREBASE_CHAT_COLLECTION: z.string().default("chats"),
    /** Per-chat-type Firestore collections (legacy dev: *-dev). */
    FIREBASE_GROUP_CHAT_COLLECTION: z.string().default("group-chat"),
    FIREBASE_CONVERSATION_COLLECTION: z.string().default("conversations"),
    FIREBASE_STAFF_GROUP_CHAT_COLLECTION: z
      .string()
      .default("staff-group-chat"),
    FIREBASE_ADMIN_CHAT_COLLECTION: z.string().default("admin-chat"),
    FIREBASE_STAFF_CHAT_COLLECTION: z.string().default("chat"),

    // Realtime
    PUSHER_APP_ID: z.string().optional(),
    PUSHER_SECRET: z.string().optional(),

    // AWS S3 Storage
    STORAGE_DRIVER: z.enum(["local", "s3"]).default("s3"),
    AWS_REGION: z.string().default("us-east-2"),
    AWS_BUCKET_NAME: z
      .string()
      .default("superschool-164397838027-us-east-2-an"),
    AWS_ACCESS_KEY_ID: z.string().optional(),
    AWS_SECRET_ACCESS_KEY: z.string().optional(),
    AWS_S3_CUSTOM_DOMAIN: z.string().optional(),
    AWS_S3_PRESIGNED_EXPIRY_SECONDS: z.coerce.number().int().default(3600),

    // Email (SendGrid SMTP by default; SMTP_* overrides for any provider)
    SENDGRID_API_KEY: z.string().optional(),
    MAIL_FROM_ADDRESS: z.string().email().optional(),
    MAIL_FROM_NAME: z.string().default("Super School"),
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().optional(),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    /** Comma-separated hiring inbox for job applications (legacy teena@/caitlyn@). */
    JOB_APPLICATION_RECIPIENTS: z.string().optional(),
    /** Comma-separated admin inbox for new summer-camp registrations (legacy teena@/caitlyn@/pawan@). */
    CAMP_ADMIN_RECIPIENTS: z.string().optional(),
    /**
     * Shared secret guarding the `/api/cron/*` background-job endpoints (Phase 11). An external
     * scheduler must send it as `Authorization: Bearer <secret>` (or `?secret=`). When unset, the
     * endpoints refuse to run, so jobs are never publicly triggerable.
     */
    CRON_SECRET: z.string().optional(),
    /** Optional override for shift-reminder email recipient (legacy hardcoded a single inbox). */
    SHIFT_REMINDER_RECIPIENT: z.string().optional(),
  },

  /**
   * Client-exposed variables. MUST be prefixed with `NEXT_PUBLIC_`.
   */
  client: {
    NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
    NEXT_PUBLIC_API_BASE_URL: z.string().default("/api"),
    NEXT_PUBLIC_PUSHER_KEY: z.string().optional(),
    NEXT_PUBLIC_PUSHER_CLUSTER: z.string().optional(),
  },

  /**
   * Destructured here because Next.js bundles `NEXT_PUBLIC_*` statically.
   */
  runtimeEnv: {
    NODE_ENV: process.env.NODE_ENV,
    DATABASE_URL: process.env.DATABASE_URL,
    AUTH_SECRET: process.env.AUTH_SECRET,
    JWT_SECRET: process.env.JWT_SECRET,
    STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY,
    STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET,
    SQUARE_ACCESS_TOKEN: process.env.SQUARE_ACCESS_TOKEN,
    SQUARE_LOCATION_ID: process.env.SQUARE_LOCATION_ID,
    TWILIO_ACCOUNT_SID: process.env.TWILIO_ACCOUNT_SID,
    TWILIO_AUTH_TOKEN: process.env.TWILIO_AUTH_TOKEN,
    TWILIO_VERIFY_SID: process.env.TWILIO_VERIFY_SID,
    TWILIO_FROM_NUMBER: process.env.TWILIO_FROM_NUMBER,
    TWILIO_MESSAGING_SERVICE_SID: process.env.TWILIO_MESSAGING_SERVICE_SID,
    DEFAULT_COUNTRY_CODE: process.env.DEFAULT_COUNTRY_CODE,
    OTP_BYPASS_NUMBERS: process.env.OTP_BYPASS_NUMBERS,
    OTP_BYPASS_CODE: process.env.OTP_BYPASS_CODE,
    FIREBASE_PROJECT_ID: process.env.FIREBASE_PROJECT_ID,
    FIREBASE_CLIENT_EMAIL: process.env.FIREBASE_CLIENT_EMAIL,
    FIREBASE_PRIVATE_KEY: process.env.FIREBASE_PRIVATE_KEY,
    FIREBASE_CHAT_COLLECTION: process.env.FIREBASE_CHAT_COLLECTION,
    FIREBASE_GROUP_CHAT_COLLECTION: process.env.FIREBASE_GROUP_CHAT_COLLECTION,
    FIREBASE_CONVERSATION_COLLECTION:
      process.env.FIREBASE_CONVERSATION_COLLECTION,
    FIREBASE_STAFF_GROUP_CHAT_COLLECTION:
      process.env.FIREBASE_STAFF_GROUP_CHAT_COLLECTION,
    FIREBASE_ADMIN_CHAT_COLLECTION: process.env.FIREBASE_ADMIN_CHAT_COLLECTION,
    FIREBASE_STAFF_CHAT_COLLECTION: process.env.FIREBASE_STAFF_CHAT_COLLECTION,
    PUSHER_APP_ID: process.env.PUSHER_APP_ID,
    PUSHER_SECRET: process.env.PUSHER_SECRET,
    STORAGE_DRIVER: process.env.STORAGE_DRIVER,
    AWS_REGION: process.env.AWS_REGION,
    AWS_BUCKET_NAME: process.env.AWS_BUCKET_NAME,
    AWS_ACCESS_KEY_ID: process.env.AWS_ACCESS_KEY_ID,
    AWS_SECRET_ACCESS_KEY: process.env.AWS_SECRET_ACCESS_KEY,
    AWS_S3_CUSTOM_DOMAIN: process.env.AWS_S3_CUSTOM_DOMAIN,
    AWS_S3_PRESIGNED_EXPIRY_SECONDS:
      process.env.AWS_S3_PRESIGNED_EXPIRY_SECONDS,
    SENDGRID_API_KEY: process.env.SENDGRID_API_KEY,
    MAIL_FROM_ADDRESS: process.env.MAIL_FROM_ADDRESS,
    MAIL_FROM_NAME: process.env.MAIL_FROM_NAME,
    SMTP_HOST: process.env.SMTP_HOST,
    SMTP_PORT: process.env.SMTP_PORT,
    SMTP_USER: process.env.SMTP_USER,
    SMTP_PASS: process.env.SMTP_PASS,
    JOB_APPLICATION_RECIPIENTS: process.env.JOB_APPLICATION_RECIPIENTS,
    CAMP_ADMIN_RECIPIENTS: process.env.CAMP_ADMIN_RECIPIENTS,
    CRON_SECRET: process.env.CRON_SECRET,
    SHIFT_REMINDER_RECIPIENT: process.env.SHIFT_REMINDER_RECIPIENT,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_API_BASE_URL: process.env.NEXT_PUBLIC_API_BASE_URL,
    NEXT_PUBLIC_PUSHER_KEY: process.env.NEXT_PUBLIC_PUSHER_KEY,
    NEXT_PUBLIC_PUSHER_CLUSTER: process.env.NEXT_PUBLIC_PUSHER_CLUSTER,
  },

  /**
   * Skip validation when needed (e.g. Docker builds, linting).
   */
  skipValidation: !!process.env.SKIP_ENV_VALIDATION,
  emptyStringAsUndefined: true,
});
