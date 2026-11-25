import { db } from "@/server/db";
import { apiHandler, jsonError, jsonOk } from "@/server/http";

/**
 * Database readiness probe — verifies the Prisma client can reach the legacy DB.
 * Always dynamic (never cached) so it reflects live connectivity.
 */
export const dynamic = "force-dynamic";

export const GET = apiHandler(async () => {
  try {
    const result = await db.$queryRaw<{ ok: number }[]>`SELECT 1 AS ok`;
    return jsonOk(
      { database: "up", probe: result[0]?.ok ?? null },
      "Database reachable",
    );
  } catch (error) {
    return jsonError(
      error instanceof Error ? error.message : "Database unreachable",
      503,
    );
  }
});
