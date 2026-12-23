import { createStore } from "zustand/vanilla";
import { type OwnPreset, OwnPresetSchema, PRESET_EXTENSION } from "./format.ts";

/** Own presets and favourites, kept on this device. */

const OWN = "rune.presets";
const FAVOURITES = "rune.preset-favourites";
export const OWN_LIMIT = 200;

function read(key: string): unknown[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export interface Library {
  own: OwnPreset[];
  favourites: string[];
  /** Saves under a free name. Returns why it could not, or null. */
  add(preset: OwnPreset): string | null;
  rename(name: string, to: string): string | null;
  remove(name: string): string | null;
  toggleFavourite(key: string): void;
}

export function freeName(taken: readonly string[], name: string): string {
  if (!taken.includes(name)) return name;
  let n = 2;
  while (taken.includes(`${name.slice(0, 74)} ${n}`)) n++;
  return `${name.slice(0, 74)} ${n}`;
}

export function createLibrary() {
  const load = () =>
    read(OWN)
      .slice(0, OWN_LIMIT)
      .flatMap((raw) => {
        const parsed = OwnPresetSchema.safeParse(raw);
        return parsed.success ? [parsed.data] : [];
      });
  const save = (key: string, value: unknown): string | null => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return null;
    } catch {
      return "This device has no room to keep it.";
    }
  };
  return createStore<Library>((set, get) => {
    const put = (own: OwnPreset[]) => {
      const problem = save(OWN, own);
      if (!problem) set({ own });
      return problem;
    };
    return {
      own: load(),
      favourites: read(FAVOURITES).filter((v): v is string => typeof v === "string"),
      add(preset) {
        const { own } = get();
        if (own.length >= OWN_LIMIT) return `At most ${OWN_LIMIT} presets fit.`;
        const name = freeName(
          own.map((p) => p.name),
          preset.name,
        );
        return put([...own, { ...preset, name }]);
      },
      rename(name, to) {
        const next = to.trim().slice(0, 80);
        const { own, favourites } = get();
        if (!next || next === name) return null;
        if (own.some((p) => p.name === next)) return "That name is in use.";
        const problem = put(own.map((p) => (p.name === name ? { ...p, name: next } : p)));
        if (!problem && favourites.includes(`own:${name}`)) {
          const moved = favourites.map((f) => (f === `own:${name}` ? `own:${next}` : f));
          save(FAVOURITES, moved);
          set({ favourites: moved });
        }
        return problem;
      },
      remove(name) {
        const { own, favourites } = get();
        const kept = favourites.filter((f) => f !== `own:${name}`);
        save(FAVOURITES, kept);
        set({ favourites: kept });
        return put(own.filter((p) => p.name !== name));
      },
      toggleFavourite(key) {
        const { favourites } = get();
        const next = favourites.includes(key)
          ? favourites.filter((f) => f !== key)
          : [...favourites, key];
        save(FAVOURITES, next);
        set({ favourites: next });
      },
    };
  });
}

export const presetFileName = (name: string) =>
  `${name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "preset"}${PRESET_EXTENSION}`;

export const presetFile = (preset: OwnPreset) =>
  new Blob([JSON.stringify(preset, null, 2)], { type: "application/json" });
