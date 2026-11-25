import { apiHandler, jsonOk } from "@/server/http";

/**
 * POST /api/auth/logout — stateless for JWT Bearer tokens; the client discards the token.
 * (A token denylist can be added later if hard revocation is required.)
 */
export const POST = apiHandler(() => {
  return jsonOk({}, "Successfully logged out");
});
