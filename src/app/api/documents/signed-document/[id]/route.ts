import { authorizeAnyApi } from "@/server/auth/api-guard";
import { apiHandler, fileOrKey, jsonError, jsonOk } from "@/server/http";
import { signDocument } from "@/features/documents/services/documents.service";

/**
 * POST /api/documents/signed-document/{id} — record a signature against a document
 * (legacy `signedDocument`). Multipart with the signed `file`. The FPDI signature-image
 * stamping is deferred to Phase 9; this stores the uploaded signed file.
 */
export const POST = apiHandler(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const auth = await authorizeAnyApi(request, {
      module: "documents",
      needed: "write",
    });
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

    const form = await request.formData().catch(() => null);
    const file = form ? await fileOrKey(form, "file") : null;
    if (!file) {
      return jsonError("A signed file is required.", 422);
    }

    const result = await signDocument({ document_id: documentId }, user, file);
    if (!result.ok) return jsonError(result.error ?? "Sign failed.", 404);
    return jsonOk(
      { file_path: result.url },
      "Signed document saved successfully.",
    );
  },
);
