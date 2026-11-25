// Prisma CLI configuration (Prisma 7).
// We keep `.env.local` as the single source of env vars (consistent with Next.js),
// so load it explicitly here instead of the default `.env`.
import { config as loadEnv } from "dotenv";
import { defineConfig } from "prisma/config";

loadEnv({ path: ".env.local" });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env["DATABASE_URL"],
  },
});
