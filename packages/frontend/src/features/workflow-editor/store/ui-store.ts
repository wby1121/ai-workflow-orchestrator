import { create } from "zustand";
import { immer } from "zustand/middleware/immer";

// ─── Types ────────────────────────────────────────────────────────────────────

export type EditorMode = "build" | "tune";

export type RightPanelTab = "properties" | "versions" | null;

interface UIActions {
  setEditorMode: (mode: EditorMode) => void;
  toggleMode: () => void;
  openQuickPanel: (nodeId: string) => void;
  closeQuickPanel: () => void;
  toggleQuickPanel: (nodeId: string) => void;
  setActiveRightPanel: (panel: RightPanelTab) => void;
  toggleRightPanel: (panel: "properties" | "versions") => void;
  closeRightPanel: () => void;
  setRightPanelWidth: (width: number) => void;
  setLeftPanelWidth: (width: number) => void;
  setShowMinimap: (show: boolean) => void;
  toggleMinimap: () => void;
  resetUI: () => void;
}

export interface UIState {
  editorMode: EditorMode;
  isQuickPanelOpen: boolean;
  focusedNodeId: string | null;
  activeRightPanel: RightPanelTab;
  rightPanelWidth: number;
  leftPanelWidth: number;
  showMinimap: boolean;
}

type UIStore = UIState & UIActions;

const DEFAULT_LEFT_PANEL_WIDTH = 280;
const DEFAULT_RIGHT_PANEL_WIDTH = 320;

// ─── Store ────────────────────────────────────────────────────────────────────

export const useUIStore = create<UIStore>()(
  immer((set) => ({
    // ── Initial State ────────────────────────────────────────────────────────
    editorMode: "build",
    isQuickPanelOpen: false,
    focusedNodeId: null,
    activeRightPanel: null,
    rightPanelWidth: DEFAULT_RIGHT_PANEL_WIDTH,
    leftPanelWidth: DEFAULT_LEFT_PANEL_WIDTH,
    showMinimap: true,

    // ── Actions ──────────────────────────────────────────────────────────────

    setEditorMode: (mode: EditorMode) => {
      set((state) => {
        state.editorMode = mode;
      });
    },

    toggleMode: () => {
      set((state) => {
        state.editorMode = state.editorMode === "build" ? "tune" : "build";
      });
    },

    openQuickPanel: (nodeId: string) => {
      set((state) => {
        state.isQuickPanelOpen = true;
        state.focusedNodeId = nodeId;
      });
    },

    closeQuickPanel: () => {
      set((state) => {
        state.isQuickPanelOpen = false;
        state.focusedNodeId = null;
      });
    },

    toggleQuickPanel: (nodeId: string) => {
      set((state) => {
        if (state.isQuickPanelOpen && state.focusedNodeId === nodeId) {
          state.isQuickPanelOpen = false;
          state.focusedNodeId = null;
        } else {
          state.isQuickPanelOpen = true;
          state.focusedNodeId = nodeId;
        }
      });
    },

    setActiveRightPanel: (panel: RightPanelTab) => {
      set((state) => {
        state.activeRightPanel = panel;
      });
    },

    toggleRightPanel: (panel: "properties" | "versions") => {
      set((state) => {
        state.activeRightPanel = state.activeRightPanel === panel ? null : panel;
      });
    },

    closeRightPanel: () => {
      set((state) => {
        state.activeRightPanel = null;
      });
    },

    setRightPanelWidth: (width: number) => {
      set((state) => {
        state.rightPanelWidth = Math.max(240, Math.min(600, width));
      });
    },

    setLeftPanelWidth: (width: number) => {
      set((state) => {
        state.leftPanelWidth = Math.max(200, Math.min(500, width));
      });
    },

    setShowMinimap: (show: boolean) => {
      set((state) => {
        state.showMinimap = show;
      });
    },

    toggleMinimap: () => {
      set((state) => {
        state.showMinimap = !state.showMinimap;
      });
    },

    resetUI: () => {
      set((state) => {
        state.editorMode = "build";
        state.isQuickPanelOpen = false;
        state.focusedNodeId = null;
        state.activeRightPanel = null;
        state.rightPanelWidth = DEFAULT_RIGHT_PANEL_WIDTH;
        state.leftPanelWidth = DEFAULT_LEFT_PANEL_WIDTH;
        state.showMinimap = true;
      });
    },
  })),
);

// ─── Selectors ────────────────────────────────────────────────────────────────

export function useIsBuildMode() {
  return useUIStore((state) => state.editorMode === "build");
}

export function useIsTuneMode() {
  return useUIStore((state) => state.editorMode === "tune");
}

export function useRightPanelOpen() {
  return useUIStore((state) => state.activeRightPanel !== null);
}

export function useQuickPanelFocusedNode() {
  return useUIStore((state) =>
    state.isQuickPanelOpen ? state.focusedNodeId : null,
  );
}
