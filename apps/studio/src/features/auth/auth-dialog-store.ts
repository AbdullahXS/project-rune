import { create } from "zustand";
import type { AuthMode } from "./messages.ts";

/** From an invitation link. A server with closed sign-ups takes this address with this token. */
export interface Invited {
  token: string;
  email: string;
}

interface AuthDialogState {
  open: boolean;
  mode: AuthMode;
  invited: Invited | null;
  show(mode?: AuthMode, invited?: Invited): void;
  close(): void;
  setMode(mode: AuthMode): void;
}

export const useAuthDialog = create<AuthDialogState>((set) => ({
  open: false,
  mode: "signIn",
  invited: null,
  show: (mode = "signIn", invited) => set({ open: true, mode, invited: invited ?? null }),
  close: () => set({ open: false, invited: null }),
  setMode: (mode) => set({ mode }),
}));
