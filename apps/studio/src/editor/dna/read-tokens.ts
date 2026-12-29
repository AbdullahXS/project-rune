/**
 * Design tokens of other programs (W3C Design Tokens, 2025.10 and the drafts before it) as values
 * of the design system, and the modes of a resolver file as modes. The files are untrusted: what
 * does not fit is left out and named.
 */
import {
  ColorTokenSchema,
  TOKEN_VALUE_SCHEMAS,
  TokenKeySchema,
  type VisualDNA,
} from "@rune/document";

export type TokenGroup = keyof typeof TOKEN_VALUE_SCHEMAS;

export interface ReadToken {
  group: TokenGroup;
  key: string;
  value: unknown;
  /** Where it stands in the file, such as `brand.blue.500`. */
  from: string;
}
export interface ReadTokens {
  tokens: ReadToken[];
  /** What could not be taken over, and why. */
  left: { from: string; why: string }[];
}
/** A way in which the tokens of a file vary. The first mode is the one the file starts from. */
export interface ReadModes {
  name: string;
  modes: { name: string; values: { group: TokenGroup; key: string; value: unknown }[] }[];
}
export interface ReadFiles extends ReadTokens {
  modes: ReadModes[];
}
export interface TokenChange extends ReadToken {
  kind: "new" | "changed";
  before?: unknown;
}

const MAX_TEXT = 2 * 1024 * 1024;
const MAX_TOKENS = 3000;
const MAX_DEPTH = 16;

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const own = (o: Json, key: string): unknown => (Object.hasOwn(o, key) ? o[key] : undefined);

interface Raw {
  path: string[];
  type: string | undefined;
  value: unknown;
}

export class TokenFileError extends Error {}

function parse(text: string): Json {
  let json: unknown;
  try {
    json = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new TokenFileError("This file is not JSON.");
  }
  if (!isObject(json)) throw new TokenFileError("This file holds no design tokens.");
  return json;
}

/** The later one wins, token by token. */
function merged(a: Json, b: Json, depth = 0): Json {
  if (depth > MAX_DEPTH) throw new TokenFileError("The groups in this file go too deep.");
  const out: Json = { ...a };
  for (const [key, value] of Object.entries(b)) {
    if (key === "__proto__") continue;
    const before = own(out, key);
    const both = isObject(before) && isObject(value) && !Object.hasOwn(value, "$value");
    out[key] = both && !Object.hasOwn(before, "$value") ? merged(before, value, depth + 1) : value;
  }
  return out;
}

/**
 * One file, or several that belong together: a resolver file with the files it names, or files of
 * tokens in the order given. Throws `TokenFileError` when there are no tokens in them.
 */
export function readTokenFiles(files: readonly { name: string; text: string }[]): ReadFiles {
  if (files.reduce((n, f) => n + f.text.length, 0) > MAX_TEXT) {
    throw new TokenFileError("These tokens are larger than 2 MB.");
  }
  const parsed = files.map((f) => ({ name: f.name, json: parse(f.text) }));
  const main = parsed.find(({ json }) => Array.isArray(json.resolutionOrder));
  if (!main) {
    const all = parsed.reduce<Json>((sum, { json }) => merged(sum, json), {});
    return { ...readTree(all), modes: [] };
  }
  return readResolver(main.json, new Map(parsed.map((f) => [f.name.toLowerCase(), f.json])));
}

/** Throws `TokenFileError` when it is no token file at all. */
export const readTokens = (text: string): ReadTokens =>
  readTokenFiles([{ name: "tokens.json", text }]);

/** A name out of a JSON pointer. */
const named = (part: string) => part.replace(/~1/g, "/").replace(/~0/g, "~");

const MAX_CONTEXTS = 20;
const MAX_MODIFIERS = 10;

function readResolver(json: Json, others: ReadonlyMap<string, Json>): ReadFiles {
  const left: ReadTokens["left"] = [];
  const missing = new Set<string>();
  const table = (name: string) => {
    const value = own(json, name);
    return isObject(value) ? value : {};
  };
  const [sets, modifiers] = [table("sets"), table("modifiers")];

  const sourcesOf = (list: unknown, depth = 0): Json =>
    (Array.isArray(list) ? list : []).reduce<Json>((sum, source) => {
      if (!isObject(source)) return sum;
      const ref = own(source, "$ref");
      if (typeof ref !== "string") return merged(sum, source);
      const set = /^#\/sets\/(.+)$/.exec(ref)?.[1];
      if (set !== undefined) {
        const found = own(sets, named(set));
        if (depth > MAX_DEPTH) throw new TokenFileError("The sets in this file go in a circle.");
        return isObject(found) ? merged(sum, sourcesOf(found.sources, depth + 1)) : sum;
      }
      const file = others.get((ref.split("/").at(-1) ?? "").toLowerCase());
      if (file) return merged(sum, file);
      missing.add(ref);
      return sum;
    }, {});

  type Step = { set: Json } | { name: string; first: string; contexts: Map<string, Json> };
  const steps: Step[] = [];
  for (const entry of json.resolutionOrder as unknown[]) {
    if (!isObject(entry)) continue;
    const ref = own(entry, "$ref");
    const to = typeof ref === "string" ? /^#\/(sets|modifiers)\/(.+)$/.exec(ref) : null;
    const target = to ? own(to[1] === "sets" ? sets : modifiers, named(to[2]!)) : entry;
    if (!isObject(target)) continue;
    if (to ? to[1] === "sets" : own(entry, "type") === "set") {
      steps.push({ set: sourcesOf(target.sources) });
      continue;
    }
    const contexts = own(target, "contexts");
    if (!isObject(contexts)) continue;
    const names = Object.keys(contexts).filter((n) => n !== "__proto__");
    const name = (to ? named(to[2]!) : String(own(entry, "name") ?? "Modes")).trim().slice(0, 60);
    if (!names.length || !name) continue;
    if (
      names.length > MAX_CONTEXTS ||
      steps.filter((s) => "contexts" in s).length >= MAX_MODIFIERS
    ) {
      throw new TokenFileError("This file holds more modes than Rune can take in.");
    }
    const start = own(target, "default");
    const first = typeof start === "string" && names.includes(start) ? start : names[0]!;
    steps.push({ name, first, contexts: new Map(names.map((n) => [n, sourcesOf(contexts[n])])) });
  }
  const treeWith = (step?: Step, context?: string): Json =>
    steps.reduce<Json>((sum, s) => {
      if ("set" in s) return merged(sum, s.set);
      return merged(sum, s.contexts.get(s === step && context !== undefined ? context : s.first)!);
    }, {});

  const base = readTree(treeWith());
  left.push(...base.left);
  const known = new Map(base.tokens.map((t) => [t.from, t]));
  const taken = new Set<string>();
  const modes = steps.flatMap((step): ReadModes[] => {
    if ("set" in step || step.contexts.size < 2) return [];
    const others = [...step.contexts.keys()].filter((n) => n !== step.first);
    const varied = new Set<string>();
    const read = others.map((context) => {
      const values: ReadModes["modes"][number]["values"] = [];
      for (const token of readTree(treeWith(step, context)).tokens) {
        const at = known.get(token.from);
        const where = `${token.from} in ${context}`;
        if (!at || at.group !== token.group) {
          // A typeface written into a text style is made on the way and is no token of the file.
          if (token.group !== "font") left.push({ from: where, why: "it is in this mode only" });
          continue;
        }
        if (sameValue(at.value, token.value)) continue;
        const value = modeValue(token, base.tokens);
        if (value === undefined) {
          left.push({ from: where, why: "its typeface is not in the file without modes" });
        } else if (taken.has(token.from)) {
          left.push({ from: where, why: "it varies in another group of modes already" });
        } else {
          varied.add(token.from);
          values.push({ group: at.group, key: at.key, value });
        }
      }
      return { name: context.slice(0, 60), values };
    });
    for (const from of varied) taken.add(from);
    return [{ name: step.name, modes: [{ name: step.first.slice(0, 60), values: [] }, ...read] }];
  });
  for (const ref of missing) {
    left.push({ from: ref, why: "this file was not chosen; choose it together with this one" });
  }
  return { tokens: base.tokens, left, modes };
}

/** A mode holds a colour as hex and a typeface as the name of one of the design system. */
function modeValue(token: ReadToken, base: readonly ReadToken[]): unknown {
  if (token.group === "color") return (token.value as { value: string }).value;
  const fonts = base.filter((t) => t.group === "font");
  if (token.group === "font") {
    const { family } = token.value as { family: string };
    return fonts.find((f) => (f.value as { family: string }).family === family)?.key;
  }
  if (token.group === "text") {
    const { font } = token.value as { font: string };
    return fonts.some((f) => f.key === font) ? token.value : undefined;
  }
  return token.value;
}

function readTree(json: Json): ReadTokens {
  const found = new Map<string, Raw>();
  const visit = (node: Json, path: string[], inherited: string | undefined) => {
    if (path.length > MAX_DEPTH) throw new TokenFileError("The groups in this file go too deep.");
    const named = own(node, "$type");
    const type = typeof named === "string" ? named : inherited;
    if (Object.hasOwn(node, "$value")) {
      if (found.size >= MAX_TOKENS) {
        throw new TokenFileError(`This file holds more than ${MAX_TOKENS} tokens.`);
      }
      found.set(path.join("."), { path, type, value: node.$value });
      return;
    }
    for (const [key, child] of Object.entries(node)) {
      if (!key.startsWith("$") && isObject(child)) visit(child, [...path, key], type);
    }
  };
  visit(json, [], undefined);
  if (!found.size) throw new TokenFileError("This file holds no design tokens.");

  /** Follows `{other.token}` to its value; a circle ends in undefined. */
  const follow = (
    value: unknown,
    seen: readonly string[] = [],
  ): { value: unknown; type?: string } => {
    const to = typeof value === "string" ? /^\{([^{}]+)\}$/.exec(value)?.[1] : undefined;
    if (to === undefined) return { value };
    const target = found.get(to);
    if (!target || seen.includes(to)) return { value: undefined };
    const end = follow(target.value, [...seen, to]);
    const type = target.type ?? end.type;
    return { value: end.value, ...(type !== undefined && { type }) };
  };
  const plain = (value: unknown) => follow(value).value;

  const left: ReadTokens["left"] = [];
  const tokens = new Map<string, ReadToken>();
  const fonts = new Map<string, string>();
  const put = (raw: Raw, group: TokenGroup, value: unknown) => {
    const from = raw.path.join(".");
    const checked = TOKEN_VALUE_SCHEMAS[group].safeParse(value);
    if (!checked.success) {
      left.push({ from, why: "its value is outside what Rune can hold" });
      return;
    }
    const key = keyOf(raw.path, group);
    if (!key) {
      left.push({ from, why: "its name has no letters" });
      return;
    }
    let free = key;
    for (let i = 2; tokens.has(`${group}.${free}`); i++) free = `${key}-${i}`;
    tokens.set(`${group}.${free}`, { group, key: free, value: checked.data, from });
    if (group === "font") fonts.set(from, free);
  };

  const later: Raw[] = [];
  for (const raw of found.values()) {
    const end = follow(raw.value);
    const type = raw.type ?? end.type;
    const from = raw.path.join(".");
    if (end.value === undefined) {
      left.push({ from, why: "it points to a token that is not in the file" });
      continue;
    }
    if (type === "typography") {
      // Text styles name typefaces, which have to be known first.
      later.push({ ...raw, value: end.value });
    } else if (type === "color") {
      const value = colourOf(end.value);
      if (value) put(raw, "color", { value });
      else left.push({ from, why: "its colour cannot be read" });
    } else if (type === "dimension") {
      const px = pixels(end.value);
      const group = /radius|radii|corner|round/i.test(from) ? "radius" : "space";
      if (px === null) left.push({ from, why: "its length cannot be read" });
      else put(raw, group, px);
    } else if (type === "duration") {
      const ms = milliseconds(end.value);
      if (ms === null) left.push({ from, why: "its duration cannot be read" });
      else put(raw, "duration", ms);
    } else if (type === "cubicBezier") put(raw, "easing", end.value);
    else if (type === "fontFamily") {
      const font = fontOf(end.value);
      if (font) put(raw, "font", font);
      else left.push({ from, why: "its typeface has no name Rune can use" });
    } else if (type === "shadow") {
      const layers = (Array.isArray(end.value) ? end.value : [end.value]).map((layer) =>
        shadowOf(plain(layer), plain),
      );
      if (layers.every((l) => l !== null)) put(raw, "shadow", layers);
      else left.push({ from, why: "its shadow cannot be read" });
    } else left.push({ from, why: type ? `Rune has no tokens for ${type}` : "it names no type" });
  }

  for (const raw of later) {
    const from = raw.path.join(".");
    const style = isObject(raw.value) ? raw.value : {};
    const size = pixels(plain(own(style, "fontSize")));
    const family = own(style, "fontFamily");
    const named = typeof family === "string" ? /^\{([^{}]+)\}$/.exec(family)?.[1] : undefined;
    let font = named === undefined ? undefined : fonts.get(named);
    const weight = weightOf(plain(own(style, "fontWeight")));
    if (font === undefined) {
      // A typeface written into the style itself becomes one of the design system.
      const value = fontOf(plain(family), weight);
      const same = [...tokens.values()].find(
        (t) =>
          t.group === "font" && value && (t.value as { family: string }).family === value.family,
      );
      if (same) font = same.key;
      else if (value) {
        put(
          { path: ["font", value.family.toLowerCase()], type: "fontFamily", value },
          "font",
          value,
        );
        font = [...tokens.values()].at(-1)?.key;
      }
    }
    if (font === undefined || size === null) {
      left.push({ from, why: "it names no typeface or no size" });
      continue;
    }
    const line = plain(own(style, "lineHeight"));
    const height = typeof line === "number" ? line : (pixels(line) ?? 0) / size;
    const spacing = pixels(plain(own(style, "letterSpacing")));
    put(raw, "text", {
      font,
      size,
      weight,
      lineHeight: height > 0 ? Math.round(height * 1000) / 1000 : 1.4,
      ...(spacing && { letterSpacing: Math.round((spacing / size) * 10000) / 10000 }),
    });
  }
  return { tokens: [...tokens.values()], left };
}

/** What taking these tokens in would change; what is the same already is left out. */
export function tokenChanges(dna: VisualDNA, read: readonly ReadToken[]): TokenChange[] {
  return read.flatMap((token): TokenChange[] => {
    const group = dna[token.group] as Record<string, unknown>;
    if (!Object.hasOwn(group, token.key)) return [{ ...token, kind: "new" }];
    const before = group[token.key];
    let { value } = token;
    if (token.group === "color") {
      // The part a colour plays and its ink are Rune's own and stay.
      const old = ColorTokenSchema.parse(before);
      value = { ...old, value: (value as { value: string }).value };
    } else if (token.group === "font") {
      const old = before as { family: string };
      if (old.family === (value as { family: string }).family) value = before;
    } else if (token.group === "text") {
      const { transform } = before as { transform?: string };
      if (transform) value = { ...(value as object), transform };
    }
    return sameValue(before, value) ? [] : [{ ...token, value, before, kind: "changed" }];
  });
}

const sorted = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(sorted)
    : isObject(v)
      ? Object.entries(v)
          .filter(([, x]) => x !== undefined)
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([k, x]) => [k, sorted(x)])
      : typeof v === "string" && v.startsWith("#")
        ? v.toLowerCase()
        : v;
export const sameValue = (a: unknown, b: unknown): boolean =>
  JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

/** `color.brand.Blue 500` as `brand-blue-500`: the name of Rune's own group is not repeated. */
function keyOf(path: readonly string[], group: TokenGroup): string | null {
  const own: Record<TokenGroup, RegExp> = {
    color: /^colou?rs?$/i,
    space: /^(space|spacing|spaces|dimensions?)$/i,
    radius: /^(radius|radii|corners?)$/i,
    shadow: /^shadows?$/i,
    font: /^(fonts?|font-?famil(y|ies))$/i,
    text: /^(text|typography)$/i,
    duration: /^durations?$/i,
    easing: /^(easings?|cubic-?bezier)$/i,
  };
  const parts = path.length > 1 && own[group].test(path[0]!) ? path.slice(1) : path;
  // A name that Rune could have given stays as it is.
  if (parts.length === 1 && TokenKeySchema.safeParse(parts[0]).success) return parts[0]!;
  const words = parts
    .join("-")
    .replace(/([a-z])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  for (const key of [words, `t-${words}`]) {
    const cut = key.slice(0, 32).replace(/-+$/, "");
    if (words && TokenKeySchema.safeParse(cut).success) return cut;
  }
  return null;
}

const byte = (v: number) =>
  Math.round(Math.min(1, Math.max(0, v)) * 255)
    .toString(16)
    .padStart(2, "0");

function colourOf(value: unknown): string | null {
  if (typeof value === "string") {
    const text = value.trim().toLowerCase();
    return /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(text) ? text : null;
  }
  if (!isObject(value)) return null;
  const alpha = own(value, "alpha");
  const see = typeof alpha === "number" && alpha < 1 ? byte(alpha) : "";
  const parts = own(value, "components");
  if (own(value, "colorSpace") === "srgb" && Array.isArray(parts) && parts.length === 3) {
    // `none` counts as zero.
    if (parts.every((p) => typeof p === "number" || p === "none")) {
      return `#${parts.map((p) => byte(p === "none" ? 0 : p)).join("")}${see}`;
    }
  }
  // Other colour spaces carry the nearest sRGB colour along.
  const hex = own(value, "hex");
  return typeof hex === "string" && /^#[0-9a-f]{6}$/i.test(hex)
    ? `${hex.toLowerCase()}${see}`
    : null;
}

function measure(value: unknown, units: Record<string, number>): number | null {
  let amount: unknown = value;
  let unit: unknown;
  if (isObject(value)) [amount, unit] = [own(value, "value"), own(value, "unit")];
  else if (typeof value === "string") {
    const parts = /^(-?\d+(?:\.\d+)?|-?\.\d+)\s*([a-z]*)$/i.exec(value.trim());
    if (!parts) return null;
    amount = Number(parts[1]);
    unit = parts[2]?.toLowerCase();
  }
  if (typeof amount !== "number" || !Number.isFinite(amount)) return null;
  if (amount === 0) return 0;
  const factor = typeof unit === "string" && Object.hasOwn(units, unit) ? units[unit] : undefined;
  return factor === undefined ? null : Math.round(amount * factor * 1000) / 1000;
}
const pixels = (v: unknown) => measure(v, { px: 1, rem: 16, "": 1 });
const milliseconds = (v: unknown) => {
  const ms = measure(v, { ms: 1, s: 1000 });
  return ms === null ? null : Math.round(ms);
};

const WEIGHTS: Record<string, number> = {
  thin: 100,
  extralight: 200,
  light: 300,
  regular: 400,
  normal: 400,
  medium: 500,
  semibold: 600,
  demibold: 600,
  bold: 700,
  extrabold: 800,
  black: 900,
};
function weightOf(value: unknown): number {
  const name = String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  const n = Object.hasOwn(WEIGHTS, name) ? WEIGHTS[name]! : Number(name);
  return n >= 1 ? Math.min(900, Math.max(100, Math.round(n / 100) * 100)) : 400;
}

/** A typeface and what to fall back on. Whether it can be loaded is not known here. */
function fontOf(value: unknown, weight = 400) {
  const names = (Array.isArray(value) ? value : [value]).filter((v) => typeof v === "string");
  const family = names[0]?.replace(/["']/g, "").trim();
  if (!family || !/^[A-Za-z0-9][A-Za-z0-9 -]*$/.test(family)) return null;
  const generic = ["sans-serif", "serif", "monospace", "system-ui"] as const;
  return {
    family: family.slice(0, 80),
    source: "google" as const,
    weights: [...new Set([400, 700, weight])].sort((a, b) => a - b),
    fallback: generic.find((g) => names.includes(g)) ?? "sans-serif",
  };
}

function shadowOf(layer: unknown, plain: (v: unknown) => unknown) {
  if (!isObject(layer)) return null;
  const color = colourOf(plain(own(layer, "color")));
  const [x, y, blur, spread] = ["offsetX", "offsetY", "blur", "spread"].map((name) =>
    Object.hasOwn(layer, name) ? pixels(plain(layer[name])) : 0,
  );
  if (color === null || x == null || y == null || blur == null || spread == null) return null;
  return { x, y, blur, spread, color, ...(own(layer, "inset") === true && { inset: true }) };
}
