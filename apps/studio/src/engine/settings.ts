/** What of the local engine is on. Kept on this device; everything works with all of it off. */
import { createStore, useStore } from "zustand";

const KEY = "rune.engine";
export const MODULES = ["quality", "generate", "styles"] as const;
export type ModuleId = (typeof MODULES)[number];
export const EFFECTS = ["auto", "full", "reduced"] as const;
export type Effects = (typeof EFFECTS)[number];

export interface EngineSettings {
  effects: Effects;
  /** Modules that were switched off. */
  off: readonly ModuleId[];
  /** Optional and off until the person sets it up (docs/architecture/0025-online-ai.md). */
  onlineAi: boolean;
}

/** Stored text is untrusted: anything unknown falls back to the default. */
export function readSettings(text: string | null): EngineSettings {
  let raw: Partial<Record<keyof EngineSettings, unknown>> = {};
  try {
    const value: unknown = JSON.parse(text ?? "{}");
    if (typeof value === "object" && value !== null) raw = value;
  } catch {}
  const off = Array.isArray(raw.off) ? raw.off : [];
  return {
    effects: EFFECTS.find((e) => e === raw.effects) ?? "auto",
    off: MODULES.filter((id) => off.includes(id)),
    onlineAi: raw.onlineAi === true,
  };
}

const stored = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

export const engineSettings = createStore<EngineSettings>(() => readSettings(stored()));
engineSettings.subscribe((state) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // The choice still holds until the window closes.
  }
});

export const setEffects = (effects: Effects) => engineSettings.setState({ effects });
export const setModule = (id: ModuleId, on: boolean) =>
  engineSettings.setState(({ off }) => ({
    off: on ? off.filter((m) => m !== id) : [...off.filter((m) => m !== id), id],
  }));

export const setOnlineAi = (onlineAi: boolean) => engineSettings.setState({ onlineAi });

export const useEngineSettings = () => useStore(engineSettings);

/** Drops the entries (panels, commands) of modules that are off; others always stay. */
export function useEnabled<T extends { id: string }>(items: readonly T[]): T[] {
  const { off, onlineAi } = useEngineSettings();
  return items.filter(
    (item) => !off.some((id) => id === item.id) && (onlineAi || item.id !== "online-ai"),
  );
}
