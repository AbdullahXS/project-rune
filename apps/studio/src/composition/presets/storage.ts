import { createStore } from "zustand/vanilla";
import { reportError } from "../../engine/errors.ts";
import type { RecordStore } from "../../platform/types.ts";
import { type OwnPreset, OwnPresetSchema, PRESET_EXTENSION } from "./format.ts";

/**
 * Own presets and favourites, kept in this device's store: each preset is a record of its own, the
 * favourites are one list. Up to version 0.4 both were in `localStorage`; they are brought over.
 */

export const PRESETS = "presets";
const STARS = "preset-favourites";
const STARS_KEY = "list";
const OLD = { own: "rune.presets", favourites: "rune.preset-favourites" };
export const OWN_LIMIT = 200;

function readOld(key: string): unknown[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}
const forgetOld = (key: string) => {
  try {
    localStorage.removeItem(key);
  } catch {
    // A browser that keeps nothing has nothing to forget.
  }
};

const valid = (raw: unknown): OwnPreset[] => {
  const parsed = OwnPresetSchema.safeParse(raw);
  return parsed.success ? [parsed.data] : [];
};
const strings = (raw: unknown) =>
  (Array.isArray(raw) ? raw : []).filter((v): v is string => typeof v === "string");

export interface Library {
  own: OwnPreset[];
  favourites: string[];
  /** Resolves when what is stored has been read. */
  ready: Promise<void>;
  /** Saves under a free name. Resolves to why it could not, or null. */
  add(preset: OwnPreset): Promise<string | null>;
  rename(name: string, to: string): Promise<string | null>;
  remove(name: string): Promise<string | null>;
  toggleFavourite(key: string): Promise<string | null>;
}

export function freeName(taken: readonly string[], name: string): string {
  if (!taken.includes(name)) return name;
  let n = 2;
  while (taken.includes(`${name.slice(0, 74)} ${n}`)) n++;
  return `${name.slice(0, 74)} ${n}`;
}

export function createLibrary(records: () => RecordStore) {
  /** Key of each preset's record, by its name. */
  const keys = new Map<string, string>();
  const newKey = () => crypto.randomUUID();

  return createStore<Library>((set, get) => {
    /** One after another: two quick changes must not both start from the same state. */
    let last: Promise<unknown> = Promise.resolve();
    const inTurn = (work: () => Promise<string | null>): Promise<string | null> => {
      const done = last.then(work).catch((error: unknown) => {
        reportError(error, "own presets");
        return "This device could not keep it.";
      });
      last = done;
      return done;
    };
    const star = async (favourites: string[]) => {
      await records().put(STARS, STARS_KEY, favourites);
      set({ favourites });
    };

    const load = async () => {
      const own: OwnPreset[] = [];
      for (const { key, value } of await records().list(PRESETS)) {
        for (const preset of valid(value)) {
          if (keys.has(preset.name)) continue;
          keys.set(preset.name, key);
          own.push(preset);
        }
      }
      const stored = strings(await records().get(STARS, STARS_KEY));
      const old = readOld(OLD.own)
        .slice(0, OWN_LIMIT)
        .flatMap(valid)
        .filter((p) => !keys.has(p.name));
      const stars = strings(readOld(OLD.favourites)).filter((f) => !stored.includes(f));
      const favourites = [...stored, ...stars];
      // Shown even when bringing them over fails below.
      set({
        own: [...own, ...old].sort((a, b) => a.name.localeCompare(b.name)),
        favourites,
      });
      for (const preset of old) {
        const key = newKey();
        await records().put(PRESETS, key, preset);
        keys.set(preset.name, key);
      }
      if (stars.length) await records().put(STARS, STARS_KEY, favourites);
      // Only now that all of it is safe in its new place.
      forgetOld(OLD.own);
      forgetOld(OLD.favourites);
    };
    const ready = inTurn(async () => {
      await load();
      return null;
    }).then(() => {});

    return {
      own: [],
      favourites: [],
      ready,
      add: (preset) =>
        inTurn(async () => {
          const { own } = get();
          if (own.length >= OWN_LIMIT) return `At most ${OWN_LIMIT} presets fit.`;
          const names = own.map((p) => p.name);
          const made = { ...preset, name: freeName(names, preset.name) };
          const key = newKey();
          await records().put(PRESETS, key, made);
          keys.set(made.name, key);
          set({ own: [...own, made] });
          return null;
        }),
      rename: (name, to) =>
        inTurn(async () => {
          const next = to.trim().slice(0, 80);
          const { own, favourites } = get();
          const preset = own.find((p) => p.name === name);
          const key = keys.get(name) ?? newKey();
          if (!next || next === name || !preset) return null;
          if (own.some((p) => p.name === next)) return "That name is in use.";
          const made = { ...preset, name: next };
          await records().put(PRESETS, key, made);
          keys.delete(name);
          keys.set(next, key);
          set({ own: own.map((p) => (p === preset ? made : p)) });
          if (favourites.includes(`own:${name}`)) {
            await star(favourites.map((f) => (f === `own:${name}` ? `own:${next}` : f)));
          }
          return null;
        }),
      remove: (name) =>
        inTurn(async () => {
          const { own, favourites } = get();
          const key = keys.get(name);
          if (key) await records().remove(PRESETS, key);
          keys.delete(name);
          set({ own: own.filter((p) => p.name !== name) });
          const kept = favourites.filter((f) => f !== `own:${name}`);
          if (kept.length < favourites.length) await star(kept);
          return null;
        }),
      toggleFavourite: (key) =>
        inTurn(async () => {
          const { favourites } = get();
          await star(
            favourites.includes(key) ? favourites.filter((f) => f !== key) : [...favourites, key],
          );
          return null;
        }),
    };
  });
}

export const presetFileName = (name: string) =>
  `${name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "preset"}${PRESET_EXTENSION}`;

export const presetFile = (preset: OwnPreset) =>
  new Blob([JSON.stringify(preset, null, 2)], { type: "application/json" });
