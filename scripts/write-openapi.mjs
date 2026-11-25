/**
 * Writes `public/api-docs/superschool.openapi.json` from the definitions the
 * routes are documented with.
 *
 *     npm run docs:openapi
 *
 * The file beside the Swagger page used to be maintained by hand, and a
 * hand-maintained copy of something the server already knows goes out of date
 * quietly: it went months describing endpoints as open that had since been
 * closed. `GET /api/docs` builds the same document at runtime; this writes it
 * down so the static viewer, Postman and the mobile repo's references all read
 * the same thing.
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(
  HERE,
  "..",
  "public",
  "api-docs",
  "superschool.openapi.json",
);

const { buildOpenApiDocument } =
  await import("../src/server/openapi/document.ts");
const doc = buildOpenApiDocument();
writeFileSync(OUT, `${JSON.stringify(doc, null, 2)}\n`);
console.log(`Wrote ${Object.keys(doc.paths ?? {}).length} paths to ${OUT}`);
