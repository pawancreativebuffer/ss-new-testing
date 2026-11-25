import { NextResponse } from "next/server";

import { buildOpenApiDocument } from "@/server/openapi/document";

/**
 * GET /api/docs — the full OpenAPI 3.0.3 specification (JSON).
 *
 * This is the URL to import into Postman ("Import → Link" → `<app-url>/api/docs`) and the
 * source the Swagger UI page at `/api-docs` renders. Public so mobile developers and tooling
 * can fetch it without a token; it documents the API surface but contains no secrets.
 */
export const dynamic = "force-static";

export function GET() {
  const doc = buildOpenApiDocument();
  return NextResponse.json(doc, {
    headers: {
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
