import "server-only";

/**
 * Database barrel. Import the client as `import { db } from "@/server/db"`.
 * Prisma model & input types live in `@/generated/prisma` (generated, gitignored —
 * run `npm run db:generate` after `npm install`).
 */
export { db } from "./client";
