import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { documentListQuerySchema } from "@/features/documents/schemas";
import { listDocuments } from "@/features/documents/services/documents.service";

export const dynamic = "force-dynamic";

/** POST /api/documents/document-list — Documents (type 0), role-scoped (legacy `getDocumentList`). */
export const POST = apiHandler(async (request: Request) => {
  const auth = await authorizeAnyApi(request, { module: "documents" });
  if (auth.response) return auth.response;
  const user = auth.user;

  const body = (await request.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  const parsed = documentListQuerySchema.safeParse({ ...body, type: 0 });
  if (!parsed.success)
    return jsonError("Please check the details and try again.", 422);

  const result = await listDocuments(parsed.data, user);
  return jsonOk(result, "OK");
});
