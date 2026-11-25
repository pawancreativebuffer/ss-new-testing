import { mintApiToken } from "@/server/auth/session";
import { apiHandler, jsonError, jsonOk } from "@/server/http";
import { buildApiAuthPayload } from "@/features/auth/api-payload";
import { apiLoginSchema } from "@/features/auth/schemas";
import { authenticate } from "@/features/auth/services/auth.service";

/** POST /api/auth/login — mobile password login (Passport-equivalent). */
export const POST = apiHandler(async (request: Request) => {
  const body = await request.json().catch(() => null);
  const parsed = apiLoginSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("Please check the details and try again.", 422);
  }

  const identifier = parsed.data.username ?? parsed.data.email ?? "";
  const result = await authenticate({
    identifier,
    password: parsed.data.password,
    surface: "api",
  });
  if (!result.ok) {
    return jsonError(
      result.message,
      result.code === "FORBIDDEN_ROLE" ? 403 : 401,
    );
  }

  const token = await mintApiToken(result.user);
  return jsonOk(
    buildApiAuthPayload(result.user, token),
    "User logged in successfully",
  );
});
