import { create } from "zustand";
import type { AuthMode } from "./messages.ts";

interface AuthDialogState {
  open: boolean;
  mode: AuthMode;
  show(mode?: AuthMode): void;
  close(): void;
  setMode(mode: AuthMode): void;
}

export const useAuthDialog = create<AuthDialogState>((set) => ({
  open: false,
  mode: "signIn",
  show: (mode = "signIn") => set({ open: true, mode }),
  close: () => set({ open: false }),
  setMode: (mode) => set({ mode }),
}));
