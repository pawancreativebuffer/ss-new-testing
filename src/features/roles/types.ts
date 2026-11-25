import type { AccessLevel, RoleScope } from "./modules";

export interface RoleListItem {
  id: number;
  name: string;
  description: string | null;
  scope: RoleScope;
  /** Built in: what a School admin, Staff or Parent account does. */
  is_system: boolean;
  /**
   * Which built-in role: `school_admin` stays as it is so the school always
   * has someone in charge; the others can have their levels changed.
   */
  system_key: string | null;
  /** People holding it by assignment (built-in roles are held by account type). */
  holders: number;
  /** Every module, "none" filled in. */
  access: Record<string, AccessLevel>;
}
