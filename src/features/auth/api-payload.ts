import type { AuthUser } from "@/types";

import { roleName } from "./types";

/**
 * Shape of the mobile API auth payload — mirrors the legacy `app-login` response
 * (CLAUDE.md §5/§7) so existing mobile clients keep working.
 */
export function buildApiAuthPayload(user: AuthUser, accessToken: string) {
  return {
    id: user.id,
    name: user.name,
    role: user.role,
    roleName: roleName(user.role),
    email: user.email,
    username: user.username,
    image: user.image,
    access_token: accessToken,
  };
}
