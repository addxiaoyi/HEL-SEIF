import { create } from "zustand";
import type { SetStateAction } from "react";

export type AssetSelection = Record<string, boolean>;

interface AssetSelectionState {
  selection: AssetSelection;
  setSelection: (selection: SetStateAction<AssetSelection>) => void;
}

export const useAssetSelectionStore = create<AssetSelectionState>((set) => ({
  selection: {},
  setSelection: (selection) =>
    set((state) => {
      const next = typeof selection === "function" ? selection(state.selection) : selection;
      return next === state.selection ? state : { selection: next };
    }),
}));
