/** Every generator, and how to run one from a stored recipe. */
import { createId, type IdFactory, type Recipe, type VectorAsset } from "@rune/document";
import { parseColor } from "./colors.ts";
import type { ColorValue, Drawing } from "./draw.ts";
import { random } from "./random.ts";
import { TEXTURES } from "./raster/textures.ts";
import type { AnyGenerator, RasterGenerator, Setting, Settings, VectorGenerator } from "./types.ts";
import { CODES } from "./vector/codes.ts";
import { MARKS } from "./vector/marks.ts";
import { PATTERNS } from "./vector/patterns.ts";
import { DECORATION_GENERATORS, SCENE_GENERATORS, SHAPE_GENERATORS } from "./vector/shapes.ts";

export const GENERATORS: readonly AnyGenerator[] = [
  ...PATTERNS,
  ...SHAPE_GENERATORS,
  ...DECORATION_GENERATORS,
  ...SCENE_GENERATORS,
  ...MARKS,
  ...CODES,
  ...TEXTURES,
];

const byId = new Map(GENERATORS.map((g) => [g.id, g]));
export const generator = (id: string) => byId.get(id);

/** Frame sizes of vector work, in artwork units. */
export const FORMATS = {
  square: { label: "Square", width: 1000, height: 1000 },
  landscape: { label: "Landscape", width: 1600, height: 900 },
  portrait: { label: "Portrait", width: 1000, height: 1400 },
  banner: { label: "Banner", width: 1600, height: 400 },
} as const;
export type FormatId = keyof typeof FORMATS;
export const isFormat = (value: unknown): value is FormatId =>
  typeof value === "string" && Object.hasOwn(FORMATS, value);

/** The format a generator looks best in. */
export const defaultFormat = (id: string): FormatId =>
  id === "divider"
    ? "banner"
    : ["city", "mountains", "layered-waves"].includes(id)
      ? "landscape"
      : id === "poster"
        ? "portrait"
        : "square";

/** Stored settings are untrusted: unknown keys go, wrong types fall back, numbers are clamped. */
export function settingsOf(gen: AnyGenerator, raw: Settings = {}): Settings {
  const out: Settings = {};
  for (const s of gen.settings) {
    const v = raw[s.key];
    if (s.type === "number") {
      const x = typeof v === "number" && Number.isFinite(v) ? v : s.value;
      const snapped = s.min + Math.round((x - s.min) / s.step) * s.step;
      out[s.key] = Math.min(s.max, Math.max(s.min, snapped));
    } else if (s.type === "choice") {
      out[s.key] = typeof v === "string" && s.options.some(([id]) => id === v) ? v : s.value;
    } else if (s.type === "toggle") out[s.key] = typeof v === "boolean" ? v : s.value;
    else out[s.key] = typeof v === "string" ? v.slice(0, s.max) : s.value;
  }
  return out;
}

/** Chosen once and for a reason: chance never touches them. */
export const isFixed = (s: Setting) =>
  s.type === "text" || ["ground", "grain", "safety", "middle"].includes(s.key);

/** New values for every setting that is not locked. Text and the ground toggle are left alone. */
export function shuffle(
  gen: AnyGenerator,
  settings: Settings,
  locked: ReadonlySet<string>,
  seed: number,
): Settings {
  const r = random(seed);
  const out = settingsOf(gen, settings);
  for (const s of gen.settings) {
    if (locked.has(s.key) || isFixed(s)) continue;
    if (s.type === "number") {
      // The middle of the range: the ends are rarely good.
      const span = s.max - s.min;
      out[s.key] = settingsOf(gen, { [s.key]: r.range(s.min + span * 0.1, s.max - span * 0.25) })[
        s.key
      ]!;
    } else if (s.type === "choice") out[s.key] = r.pick(s.options)[0];
    else out[s.key] = r.chance(0.5);
  }
  return out;
}

/** Seeds of the variations shown beside one another. The first is the seed itself. */
export const variations = (seed: number, count = 12) =>
  Array.from({ length: count }, (_, i) =>
    i === 0 ? seed >>> 0 : Math.imul(seed + i, 0x9e3779b1) >>> 0,
  );

export interface VectorRequest {
  settings?: Settings;
  seed: number;
  /** Hex colours or `color.<key>` tokens. */
  colors?: readonly string[];
  format?: FormatId;
}

export function recipeOf(gen: AnyGenerator, request: VectorRequest): Recipe {
  const colors = (request.colors?.length ? request.colors : gen.colors).slice(0, 8);
  return {
    generator: gen.id,
    version: gen.version,
    seed: request.seed >>> 0,
    settings: {
      ...settingsOf(gen, request.settings),
      ...(gen.kind === "vector" && { format: request.format ?? defaultFormat(gen.id) }),
    },
    colors: colors.map((c) => parseColor(c)),
  };
}

const colorValue = (c: string): ColorValue => (c.startsWith("#") ? c : { token: c });

export function drawVector(gen: VectorGenerator, request: VectorRequest): Drawing {
  const recipe = recipeOf(gen, request);
  const format = FORMATS[isFormat(recipe.settings.format) ? recipe.settings.format : "square"];
  return gen.draw({
    settings: recipe.settings,
    seed: recipe.seed,
    colors: recipe.colors.map(colorValue),
    width: format.width,
    height: format.height,
  });
}

/** An editable vector asset that remembers how it was made. */
export function vectorAsset(
  gen: VectorGenerator,
  request: VectorRequest,
  ids: IdFactory = createId,
): VectorAsset {
  return { ...drawVector(gen, request).asset(gen.label, ids), recipe: recipeOf(gen, request) };
}

export const MAX_PIXELS_SIDE = 4096;

/** Pixels of a texture, computed in steps. The share done is yielded between them. */
export function* paintSteps(
  gen: RasterGenerator,
  request: VectorRequest,
  width: number,
  height: number,
): Generator<number, Uint8ClampedArray<ArrayBuffer>> {
  const side = (v: number) => Math.min(MAX_PIXELS_SIDE, Math.max(1, Math.round(v) || 1));
  const [w, h] = [side(width), side(height)];
  const data = new Uint8ClampedArray(w * h * 4);
  const recipe = recipeOf(gen, request);
  const rgb = recipe.colors.map((c): [number, number, number] => {
    const hex = c.startsWith("#") ? c : "#808080";
    return [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [
      number,
      number,
      number,
    ];
  });
  yield* gen.paint({
    settings: recipe.settings,
    seed: recipe.seed,
    colors: rgb,
    width: w,
    height: h,
    data,
  });
  return data;
}

export function paintNow(
  gen: RasterGenerator,
  request: VectorRequest,
  width: number,
  height: number,
) {
  const steps = paintSteps(gen, request, width, height);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/**
 * Up to twelve different takes on the same request. A generator that draws the same whatever the seed (a monogram,
 * a star tiling) varies its unlocked settings instead, so there is still something to choose from.
 */
export function takes(
  gen: AnyGenerator,
  request: VectorRequest,
  locked: ReadonlySet<string> = new Set(),
  count = 12,
): VectorRequest[] {
  const picture = (seed: number) =>
    gen.kind === "vector" ? JSON.stringify(drawVector(gen, { ...request, seed }).shapes) : "";
  const seeded = gen.kind === "raster" || picture(request.seed) !== picture(request.seed + 1);
  if (seeded) return variations(request.seed, count).map((seed) => ({ ...request, seed }));
  // A code has only a few looks: none is offered twice.
  const out = new Map<string, VectorRequest>();
  const own = settingsOf(gen, request.settings);
  out.set(JSON.stringify(own), request);
  for (const seed of variations(request.seed, count * 5).slice(1)) {
    const settings = shuffle(gen, own, locked, seed);
    const key = JSON.stringify(settings);
    if (out.size < count && !out.has(key)) out.set(key, { ...request, seed, settings });
  }
  return [...out.values()];
}
