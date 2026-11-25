import "server-only";

/**
 * Prisma client (Prisma 7, engine-less `prisma-client` generator + driver adapter).
 *
 * We reuse the legacy MySQL/MariaDB database during migration (CLAUDE.md §6), introspected
 * via `prisma db pull`. Prisma 7 requires a driver adapter at runtime — XAMPP ships MariaDB,
 * so we use `@prisma/adapter-mariadb`.
 *
 * A single client instance is cached on `globalThis` to survive Next.js dev hot-reloads
 * (which would otherwise exhaust the connection pool).
 */
import { PrismaMariaDb } from "@prisma/adapter-mariadb";

import { PrismaClient } from "@/generated/prisma/client";

function createPrismaClient() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL is not set. Add it to .env.local before using the database.",
    );
  }

  const adapter = new PrismaMariaDb(url);

  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

type PrismaClientSingleton = ReturnType<typeof createPrismaClient>;

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClientSingleton | undefined;
};

/** The one client, made the first time somebody actually asks the database. */
function client(): PrismaClientSingleton {
  const existing = globalForPrisma.prisma;
  if (existing) return existing;

  /* Cached either way — in dev it also has to survive a hot reload, which is
     what putting it on `globalThis` is for. */
  const created = createPrismaClient();
  globalForPrisma.prisma = created;
  return created;
}

/**
 * Built on first use, not on import.
 *
 * This used to be created the moment the module was loaded, which meant every
 * build needed a database: `next build` walks each route to collect its data,
 * loading this file on the way, and a machine with no `DATABASE_URL` — a CI
 * runner, a Docker build — stopped there with "DATABASE_URL is not set" before
 * a single page was written.
 *
 * A build has no business connecting to a school's database. The proxy hands
 * every call through to a real client, made on the first property anybody
 * reads, so `db.kids.findMany()` reads exactly as it did and nothing is
 * constructed until something is asked.
 */
export const db: PrismaClientSingleton = new Proxy(
  {} as PrismaClientSingleton,
  {
    get(_target, property) {
      const value = Reflect.get(client(), property) as unknown;
      // `$transaction` and friends are methods: they need their own client as
      // `this`, not the proxy standing in front of it.
      return typeof value === "function" ? value.bind(client()) : value;
    },
    has(_target, property) {
      return Reflect.has(client(), property);
    },
  },
);
