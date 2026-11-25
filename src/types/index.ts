/**
 * Global, cross-feature domain & utility types.
 * Feature-specific types live in `features/<name>/types.ts`.
 */
import type { Role } from "@/config/constants";

/** Authenticated user as exposed to the client (no secrets). */
export interface AuthUser {
  id: number;
  name: string;
  email: string | null;
  username: string | null;
  phone: string | null;
  /** Integer role (1–7). Nullable because the legacy `users.role` column allows null. */
  role: Role | null;
  /** Legacy string `type` column, distinct from `role` (CLAUDE.md §5). */
  type: string | null;
  image: string | null;
}

/** Generic option for selects/filters. */
export interface SelectOption<T = string> {
  label: string;
  value: T;
  disabled?: boolean;
}

/** Standard paginated list response. */
export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** Common async UI state. */
export type AsyncStatus = "idle" | "loading" | "success" | "error";

/** Make selected keys optional. */
export type WithOptional<T, K extends keyof T> = Omit<T, K> &
  Partial<Pick<T, K>>;

/** Anything with a numeric id + timestamps (matches the legacy Eloquent base). */
export interface BaseEntity {
  id: number;
  created_at: string | null;
  updated_at: string | null;
  deleted_at: string | null;
}
