/**
 * Values with their formulas worked out. `numberAt` and its like in `interpolate.ts` give what the
 * keys say, which is what one edits; the ones here give what is drawn and heard.
 */
import {
  type Animated,
  type Composition,
  type Layer,
  propertyRange,
  propertyUnit,
  type RuneDocument,
  type Vec2,
} from "@rune/document";
import * as plain from "../interpolate.ts";
import { ExpressionError } from "./parse.ts";
import { compile, FUEL, run, type Surroundings, type Tank, type Value } from "./run.ts";

interface Place {
  comp: Composition | null;
  layer: Layer | null;
  path: string;
  /** Units people see in one of the stored: formulas count in the former. */
  unit: number;
  min: number;
  max: number;
}
type Anim = Animated<unknown> & { expr?: string | undefined };

const NOWHERE: Place = { comp: null, layer: null, path: "", unit: 1, min: -1e6, max: 1e6 };

const times = (v: Value, by: number): Value =>
  typeof v === "number" ? v * by : [v[0] * by, v[1] * by];

/** Where each value with a formula lives. Filled when a document is first drawn. */
const places = new WeakMap<object, Place>();
/** Values with formulas of a layer; layers keep their identity while they do not change. */
const found = new WeakMap<object, { anim: Anim; path: string }[]>();
let current: RuneDocument | null = null;

function search(node: unknown, path: string, out: { anim: Anim; path: string }[]) {
  if (typeof node !== "object" || node === null) return;
  if (Array.isArray(node)) {
    for (const [i, n] of node.entries()) search(n, `${path}.${i}`, out);
    return;
  }
  if (typeof (node as Anim).expr === "string" && "v" in node) {
    out.push({ anim: node as Anim, path });
    return;
  }
  for (const [key, n] of Object.entries(node)) {
    if (key !== "keys" && key !== "cues") search(n, path ? `${path}.${key}` : key, out);
  }
}

const formulas = (of: object) => {
  let list = found.get(of);
  if (!list) {
    list = [];
    search(of, "", list);
    found.set(of, list);
  }
  return list;
};

/** Makes the formulas of a document's layers know their layer. Quick when nothing changed. */
export function bindExpressions(doc: RuneDocument): void {
  if (doc === current) return;
  current = doc;
  for (const comp of Object.values(doc.compositions ?? {})) {
    for (const layer of Object.values(comp.layers)) {
      for (const { anim, path } of formulas(layer)) {
        const { range, unit } = limits(layer, path);
        places.set(anim, { comp, layer, path, unit, min: range[0], max: range[1] });
      }
    }
  }
  for (const scene of Object.values(doc.scenes ?? {})) {
    for (const { anim, path } of formulas(scene)) {
      places.set(anim, { ...NOWHERE, path });
    }
  }
}

const known = new Map<string, { range: [number, number]; unit: number }>();
/** The range the document allows for a property, so a formula cannot ask for a million copies. */
function limits(layer: Layer, path: string) {
  const [root, entry] = path.split(".");
  const effect =
    root === "effects"
      ? (layer.effects[Number(entry)] ?? layer.effects.find((e) => e.id === entry))?.type
      : undefined;
  const key = `${layer.type} ${effect ?? ""} ${path.replace(/\.\d+(?=\.|$)/g, ".0")}`;
  let kept = known.get(key);
  if (!kept) {
    kept = { range: propertyRange(layer.type, path, effect), unit: propertyUnit(path, effect) };
    known.set(key, kept);
  }
  return kept;
}

const byName = new WeakMap<Composition, Map<string, Layer>>();
/** Layers by name; of two with one name the lower. */
function named(comp: Composition): Map<string, Layer> {
  let names = byName.get(comp);
  if (!names) {
    names = new Map();
    for (const id of comp.layerOrder) {
      const layer = comp.layers[id];
      if (layer && !names.has(layer.name)) names.set(layer.name, layer);
    }
    byName.set(comp, names);
  }
  return names;
}

/** What is being worked out now: a circle of layers ends at the plain value. */
const busy = new Set<object>();
let tank: Tank | null = null;

const seedOf = (text: string) => {
  let h = 7;
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 31) + text.charCodeAt(i)) | 0;
  return h & 0xffff;
};

function namesOf({ comp, layer }: Place, t: number): Map<string, number> {
  const names = new Map([["pi", Math.PI]]);
  if (comp) {
    names.set("fps", comp.fps).set("frame", Math.round(t * comp.fps));
    names.set("duration", comp.duration).set("width", comp.width).set("height", comp.height);
  }
  if (comp && layer) {
    names
      .set("start", layer.start)
      .set("end", layer.end)
      .set("local", t - layer.start);
    names.set("index", comp.layerOrder.indexOf(layer.id) + 1);
  }
  return names;
}

/** The formula's value in the units people see. Throws an `ExpressionError`. */
function work(
  anim: Anim,
  source: string,
  t: number,
  own: (t: number) => Value,
  place: Place,
): Value {
  const program = compile(source);
  const mine = !tank;
  tank ??= { left: FUEL };
  busy.add(anim);
  try {
    const { keys } = anim;
    const [first, last] = [keys?.[0], keys?.at(-1)];
    const around: Surroundings = {
      time: t,
      own: (at) => times(own(at), place.unit),
      keys: first && last && last.t > first.t ? { first: first.t, last: last.t } : null,
      // By name: the two halves of a cut clip go on as one.
      seed: seedOf(`${place.layer?.name ?? ""} ${place.path}`),
      names: namesOf(place, t),
      layer(name, prop, at) {
        const other = place.comp && named(place.comp).get(name);
        if (!other) return null;
        const value = other.transform[prop as "rotation"] as Animated<number>;
        if (prop === "rotation") return numberAt(value, at);
        if (prop === "opacity") return numberAt(value, at) * 100;
        const two = value as unknown as Animated<Vec2>;
        if (prop === "scale") return times(vecAt(two, at), 100);
        return prop === "position" ? positionAt(two, at) : vecAt(two, at);
      },
    };
    return run(program, around, tank);
  } finally {
    busy.delete(anim);
    if (mine) tank = null;
  }
}

function expressed<T extends Value>(anim: Animated<T>, t: number, own: (t: number) => T): T {
  const base = own(t);
  if (busy.has(anim)) return base;
  const place = places.get(anim) ?? NOWHERE;
  let value: Value;
  try {
    value = times(work(anim as Anim, anim.expr as string, t, own, place), 1 / place.unit);
  } catch (error) {
    // A formula that fails leaves the value as it was; the inspector says why.
    if (error instanceof ExpressionError) return base;
    throw error;
  }
  const fit = (v: number, or: number) =>
    Number.isFinite(v) ? Math.min(place.max, Math.max(place.min, v)) : or;
  if (typeof base === "number") {
    return fit(typeof value === "number" ? value : value[0], base) as T;
  }
  const [x, y] = typeof value === "number" ? [value, value] : value;
  return [fit(x, base[0]), fit(y, base[1])] as unknown as T;
}

export const numberAt = (value: Animated<number>, t: number): number =>
  value.expr === undefined
    ? plain.numberAt(value, t)
    : expressed(value, t, (at) => plain.numberAt(value, at));

export const vecAt = (value: Animated<Vec2>, t: number): Vec2 =>
  value.expr === undefined
    ? plain.vecAt(value, t)
    : expressed(value, t, (at) => plain.vecAt(value, at));

export const positionAt = (value: Animated<Vec2>, t: number): Vec2 =>
  value.expr === undefined
    ? plain.positionAt(value, t)
    : expressed(value, t, (at) => plain.positionAt(value, at));

/**
 * Why a formula does not work at a moment, or what it gives there in the units people see. The
 * source may be one still being typed.
 */
export function tryExpression(
  doc: RuneDocument,
  anim: Animated<unknown>,
  t: number,
  source: string,
  at: { layer: Layer; comp: Composition; path: string },
): { value: Value } | { error: string; at: number } {
  bindExpressions(doc);
  const { range, unit } = limits(at.layer, at.path);
  const place: Place = { ...at, unit, min: range[0], max: range[1] };
  const own = (moment: number): Value =>
    typeof anim.v === "number"
      ? plain.numberAt(anim as Animated<number>, moment)
      : plain.positionAt(anim as Animated<Vec2>, moment);
  try {
    const value = work(anim as Anim, source, t, own, place);
    const finite =
      typeof value === "number" ? Number.isFinite(value) : value.every(Number.isFinite);
    return finite ? { value } : { error: "This has no value here", at: 0 };
  } catch (error) {
    if (error instanceof ExpressionError) return { error: error.message, at: error.at };
    throw error;
  }
}
