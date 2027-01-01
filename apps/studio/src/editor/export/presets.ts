/**
 * Saved export settings. The platform adapter has no key/value store, so they are kept in this
 * device's local storage; pages and the address are left out because they differ between projects.
 */
import { PAPERS } from "@rune/print";
import { DEFAULT_PRINT, type PrintSettings } from "./print-settings.ts";
import { DEFAULT_PATTERN, type ExportSettings, FORMATS } from "./settings.ts";

export type PresetSettings = Omit<ExportSettings, "pageIds" | "selectionOnly" | "address">;
export interface ExportPreset {
  name: string;
  settings: PresetSettings;
}

const KEY = "rune.export-presets";

const side = (v: unknown) =>
  typeof v === "number" && Number.isInteger(v) && v > 0 && v <= 16_384 ? v : undefined;

const number = (v: unknown, low: number, high: number) =>
  typeof v === "number" && Number.isFinite(v) && v >= low && v <= high ? v : undefined;
const oneOf = <T extends string>(v: unknown, all: readonly T[]) => all.find((a) => a === v);
const flag = (v: unknown) => (typeof v === "boolean" ? v : undefined);
/** Leaves out what is not there, so that the defaults hold. */
const kept = <T extends object>(values: T) =>
  Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };

function printOf(v: unknown): PrintSettings | undefined {
  if (!v || typeof v !== "object") return undefined;
  const p = v as Record<string, unknown>;
  return {
    ...DEFAULT_PRINT,
    ...kept({
      ppi: number(p.ppi, 36, 2400),
      bleed: number(p.bleed, 0, 25),
      slug: number(p.slug, 0, 50),
      crop: flag(p.crop),
      registration: flag(p.registration),
      bars: flag(p.bars),
      layout: oneOf(p.layout, ["pages", "spreads", "nup", "booklet"]),
      paper: oneOf(p.paper, Object.keys(PAPERS) as (keyof typeof PAPERS)[]),
      gap: number(p.gap, 0, 50),
      repeat: flag(p.repeat),
      colour: oneOf(p.colour, ["rgb", "cmyk"]),
      inkLimit: number(p.inkLimit, 100, 400),
      overprint: flag(p.overprint),
    }),
  };
}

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
          ...kept({
            also: Array.isArray(s.also)
              ? s.also.filter((a) => FORMATS.some((f) => f.id === a))
              : undefined,
            range: typeof s.range === "string" ? s.range.slice(0, 100) : undefined,
            quality: number(s.quality, 1, 100),
            background:
              typeof s.background === "string" && /^(page|none|#[0-9a-f]{6})$/i.test(s.background)
                ? s.background
                : undefined,
            colour: oneOf(s.colour, ["full", "palette", "grey"]),
            interlace: flag(s.interlace),
            progressive: flag(s.progressive),
            chroma: oneOf(s.chroma, ["4:4:4", "4:2:2", "4:2:0"]),
            dpi: number(s.dpi, 1, 2400),
            metadata: flag(s.metadata),
            tiffColour: oneOf(s.tiffColour, ["rgb", "grey", "cmyk"]),
            print: printOf(s.print),
          }),
        },
      },
    ];
  });
}

export const loadPresets = (): ExportPreset[] => parsePresets(localStorage.getItem(KEY));

export function savePreset(name: string, settings: ExportSettings): ExportPreset[] {
  const { pageIds: _pages, selectionOnly: _selection, address: _address, ...rest } = settings;
  const next = [...loadPresets().filter((p) => p.name !== name), { name, settings: rest }];
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

export function removePreset(name: string): ExportPreset[] {
  const next = loadPresets().filter((p) => p.name !== name);
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

const addressKey = (docId: string) => `rune.site-address.${docId}`;

/** The address that the site of a project was last exported for on this device. */
export const keptAddress = (docId: string): string | undefined =>
  localStorage.getItem(addressKey(docId)) ?? undefined;

export function keepAddress(docId: string, address: string | undefined): void {
  if (address?.trim()) localStorage.setItem(addressKey(docId), address.trim());
  else localStorage.removeItem(addressKey(docId));
}
