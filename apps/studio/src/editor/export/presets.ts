/**
 * Saved export settings. The platform adapter has no key/value store, so they are kept in this
 * device's local storage; page choice is left out because pages differ between projects.
 */
import { DEFAULT_PATTERN, type ExportSettings, FORMATS } from "./formats.ts";

export type PresetSettings = Omit<ExportSettings, "pageIds" | "selectionOnly">;
export interface ExportPreset {
  name: string;
  settings: PresetSettings;
}

const KEY = "rune.export-presets";

const side = (v: unknown) =>
  typeof v === "number" && Number.isInteger(v) && v > 0 && v <= 16_384 ? v : undefined;

/** Stored data is untrusted: anything unexpected is dropped or replaced by a default. */
export function parsePresets(raw: string | null): ExportPreset[] {
  let data: unknown;
  try {
    data = JSON.parse(raw ?? "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  return data.flatMap((item: Partial<ExportPreset> | null) => {
    const s = item?.settings;
    const format = FORMATS.find((f) => f.id === s?.format)?.id;
    if (!item || typeof item.name !== "string" || !s || !format) return [];
    const scales = Array.isArray(s.scales) ? s.scales.filter((n) => [1, 2, 3].includes(n)) : [];
    return [
      {
        name: item.name.slice(0, 60),
        settings: {
          format,
          scales: scales.length ? scales : [1],
          width: side(s.width),
          height: side(s.height),
          viewportWidth: side(s.viewportWidth) ?? 1440,
          pattern: typeof s.pattern === "string" ? s.pattern.slice(0, 200) : DEFAULT_PATTERN,
        },
      },
    ];
  });
}

export const loadPresets = (): ExportPreset[] => parsePresets(localStorage.getItem(KEY));

export function savePreset(name: string, settings: ExportSettings): ExportPreset[] {
  const { pageIds: _pages, selectionOnly: _selection, ...rest } = settings;
  const next = [...loadPresets().filter((p) => p.name !== name), { name, settings: rest }];
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

export function removePreset(name: string): ExportPreset[] {
  const next = loadPresets().filter((p) => p.name !== name);
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}
