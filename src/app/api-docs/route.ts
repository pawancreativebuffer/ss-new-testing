/**
 * GET /api-docs — Swagger UI for the Super School API.
 *
 * Renders the interactive API explorer, loading the spec from `/api/docs`. Implemented as
 * a route handler (not a page) so it bypasses the app's root layout/theme. Swagger UI assets
 * are loaded from a pinned CDN (jsdelivr); the "Authorize" button lets you paste a Bearer
 * token and try every endpoint live.
 *
 * To import into Postman instead: Import → Link → `<app-url>/api/docs`.
 */
const SWAGGER_VERSION = "5.17.14";

const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Super School API — Reference</title>
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@${SWAGGER_VERSION}/swagger-ui.css" />
    <link rel="icon" href="data:," />
    <style>
      body { margin: 0; background: #fafafa; }
      .topbar { display: none; }
      #swagger-ui { max-width: 1460px; margin: 0 auto; }
    </style>
  </head>
  <body>
    <div id="swagger-ui"></div>
    <script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@${SWAGGER_VERSION}/swagger-ui-bundle.js" crossorigin></script>
    <script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@${SWAGGER_VERSION}/swagger-ui-standalone-preset.js" crossorigin></script>
    <script>
      window.onload = function () {
        window.ui = SwaggerUIBundle({
          url: "/api/docs",
          dom_id: "#swagger-ui",
          deepLinking: true,
          persistAuthorization: true,
          tryItOutEnabled: true,
          filter: true,
          presets: [SwaggerUIBundle.presets.apis, SwaggerUIStandalonePreset],
          layout: "StandaloneLayout",
        });
      };
    </script>
  </body>
</html>`;

export function GET() {
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}
