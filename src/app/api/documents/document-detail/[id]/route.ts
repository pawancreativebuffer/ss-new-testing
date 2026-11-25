import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { getDocumentDetail } from "@/features/documents/services/documents.service";

export const dynamic = "force-dynamic";

/**
 * GET /api/documents/document-detail/{id} — a document + its signer/approval list
 * (legacy `documentDetail`, SCHOOL_ADMIN only).
 */
export const GET = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAnyApi(request, { module: "documents" });
    if (auth.response) return auth.response;
    const user = auth.user;

    const { id } = await params;
    const documentId = Number(id);
    if (!Number.isInteger(documentId) || documentId <= 0) {
      return jsonError(
        "We could not open that. Please go back to the list and try again.",
        422,
      );
    }

    const detail = await getDocumentDetail(documentId, user);
    if (!detail)
      return jsonError(
        "We could not find that document, or it is not shared with you.",
        403,
      );
    return jsonOk(detail, "OK");
  },
);
