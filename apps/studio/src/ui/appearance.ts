/** How the whole interface looks to this person. Kept on this device, applied to the root at once. */
import { useSyncExternalStore } from "react";
import { createStore, useStore } from "zustand";

const KEY = "rune.appearance";
export const SIZE = { min: 90, max: 150, step: 5 } as const;

export interface Appearance {
  /** Interface size in percent. */
  size: number;
  contrast: boolean;
  /** Stops movement even where the system does not ask for it. */
  still: boolean;
  /** Hues that differ in lightness too, for people who see fewer of them. */
  safeHues: boolean;
  largeTargets: boolean;
  names: boolean;
}

/** Stored text is untrusted: anything unknown falls back to the default. */
export function readAppearance(text: string | null): Appearance {
  let raw: Record<string, unknown> = {};
  try {
    const value: unknown = JSON.parse(text ?? "{}");
    if (typeof value === "object" && value !== null) raw = value as Record<string, unknown>;
  } catch {}
  const size = typeof raw.size === "number" && Number.isFinite(raw.size) ? raw.size : 100;
  return {
    size: Math.min(SIZE.max, Math.max(SIZE.min, Math.round(size))),
    contrast: raw.contrast === true,
    still: raw.still === true,
    safeHues: raw.safeHues === true,
    largeTargets: raw.largeTargets === true,
    names: raw.names === true,
  };
}

const stored = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

export const appearance = createStore<Appearance>(() => readAppearance(stored()));

function show(look: Appearance) {
  const root = document.documentElement;
  if (look.size === 100) root.style.removeProperty("--ui-scale");
  else root.style.setProperty("--ui-scale", String(look.size / 100));
  const flag = (name: string, on: boolean, value: string) => {
    if (on) root.dataset[name] = value;
    else delete root.dataset[name];
  };
  flag("scaled", look.size !== 100, "");
  flag("contrast", look.contrast, "more");
  flag("motion", look.still, "reduced");
  flag("hues", look.safeHues, "safe");
  flag("targets", look.largeTargets, "large");
  flag("names", look.names, "shown");
}
show(appearance.getState());

/** A larger interface leaves less room: the top bar then folds as it does in a narrow window. */
function fit() {
  const { size } = appearance.getState();
  const tight = size > 100 && window.innerWidth / (size / 100) < 900;
  document.documentElement.toggleAttribute("data-tight", tight);
}
fit();
window.addEventListener("resize", fit);
appearance.subscribe((state) => {
  show(state);
  fit();
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // The choice still holds until the window closes.
  }
});

export const useAppearance = <T>(pick: (look: Appearance) => T): T => useStore(appearance, pick);

const query = "(prefers-reduced-motion: reduce)";
/** The system or this person asks for stillness. */
export const wantsStillness = () =>
  appearance.getState().still || Boolean(window.matchMedia?.(query).matches);

export const useStillness = () =>
  useSyncExternalStore((notify) => {
    const media = window.matchMedia?.(query);
    media?.addEventListener("change", notify);
    const stop = appearance.subscribe(notify);
    return () => {
      media?.removeEventListener("change", notify);
      stop();
    };
  }, wantsStillness);
