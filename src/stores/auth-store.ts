/**
 * Auth state (Zustand). Foundation placeholder — holds the current user and token in
 * memory. Replace setters with real login/logout flows during the auth migration.
 */
import { create } from "zustand";

import type { AuthUser } from "@/types";

interface AuthState {
  user: AuthUser | null;
  token: string | null;
  setUser: (user: AuthUser | null) => void;
  setToken: (token: string | null) => void;
  reset: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  token: null,
  setUser: (user) => set({ user }),
  setToken: (token) => set({ token }),
  reset: () => set({ user: null, token: null }),
}));
