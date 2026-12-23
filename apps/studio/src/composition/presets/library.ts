import { useStore } from "zustand";
import { createLibrary, type Library } from "./storage.ts";

let library: ReturnType<typeof createLibrary> | null = null;

/** One library for the whole app: own presets are a person's, not a project's. */
export const presetLibrary = () => {
  library ??= createLibrary();
  return library;
};

export const useLibrary = <T>(selector: (l: Library) => T): T =>
  useStore(presetLibrary(), selector);
