/**
 * Global UI state (Zustand) — sidebar collapse, command palette, etc.
 * Persisted to localStorage so layout preferences survive reloads.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";

import { STORAGE_KEYS } from "@/config/constants";

interface UiState {
  sidebarCollapsed: boolean;
  /**
   * Whether the person has said how they want it.
   *
   * Until they do, the screen decides: the rail is 256px, and on a tablet that
   * leaves too little beside it — every new iPad opened in the bad state and
   * stayed there, because nothing ever collapsed it. Once somebody has set it
   * themselves, that stands on every screen size.
   */
  sidebarSetByUser: boolean;
  toggleSidebar: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  /** What the viewport asks for — applied only while nobody has chosen. */
  applyViewportDefault: (collapsed: boolean) => void;
  /** Command palette (⌘K) visibility — session-only, never persisted. */
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      sidebarCollapsed: false,
      sidebarSetByUser: false,
      toggleSidebar: () =>
        set((s) => ({
          sidebarCollapsed: !s.sidebarCollapsed,
          sidebarSetByUser: true,
        })),
      setSidebarCollapsed: (sidebarCollapsed) =>
        set({ sidebarCollapsed, sidebarSetByUser: true }),
      applyViewportDefault: (collapsed) =>
        set((s) =>
          s.sidebarSetByUser ? s : { ...s, sidebarCollapsed: collapsed },
        ),
    }),
    {
      name: STORAGE_KEYS.SIDEBAR_STATE,
      // Only the layout preference is persisted; transient UI (command palette) is not.
      partialize: (s) => ({
        sidebarCollapsed: s.sidebarCollapsed,
        sidebarSetByUser: s.sidebarSetByUser,
      }),
    },
  ),
);
