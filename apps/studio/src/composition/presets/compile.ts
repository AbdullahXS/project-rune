import {
  createEffect,
  createTextAnimator,
  EFFECTS,
  type EffectParam,
  type Keyframe,
  type TextAnimator,
} from "@rune/document";
import { resolveColor, vecAt } from "@rune/motion";
import {
  fontSize,
  idsOf,
  pixelScale,
  placeSpan,
  type Span,
  shownSize,
  type Target,
  unitCount,
} from "./context.ts";
import { cycles, joinCycles, placeKeys } from "./keys.ts";
import { PIXEL_PARAMS } from "./pixel-params.ts";
import type { AnimatorRecipe, Ease, Plan, Recipe, ShapeValue, Step } from "./types.ts";

/** A built-in preset made concrete for one layer. */

const round = (v: number) => Math.round(v * 10000) / 10000;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const isCycle = (r: Recipe) => r.kind === "loop" || r.cycle === true;
const leaving = (r: Recipe) => r.kind === "text-out" || r.kind === "layer-out";

/** Keys of a list of steps: once, or cycle after cycle. `turn` adds up cycle by cycle. */
function keysOf<V, R>(
  recipe: Recipe,
  span: Span,
  steps: readonly Step<V>[],
  value: (v: V, cycle: number) => R,
): Keyframe<R>[] {
  const keep = leaving(recipe) ? "start" : "end";
  if (!isCycle(recipe)) return placeKeys(steps, span, (v) => value(v, 0), keep);
  return joinCycles(
    cycles(steps, span, recipe.duration).map((c) =>
      placeKeys(c.steps, c.span, (v) => value(v, c.index), keep),
    ),
    span.last,
  );
}

function animatorsFor(a: AnimatorRecipe, recipe: Recipe, t: Target, span: Span): TextAnimator[] {
  if (!a.soft) return [animatorFor(a, recipe, t, span)];
  // The same change over a long and a short stretch: what moves in both moves fastest there.
  const share = (v: number | undefined, k: number, rest = 0) =>
    v === undefined ? undefined : round(rest + (v - rest) * k);
  const part = (k: number): AnimatorRecipe => {
    const { position, scale, rotation, blur, tracking, ...kept } = a;
    return {
      ...kept,
      ...(position && { position: [position[0] * k, position[1] * k] as const }),
      ...(scale && { scale: [share(scale[0], k, 1), share(scale[1], k, 1)] as [number, number] }),
      ...(rotation !== undefined && { rotation: rotation * k }),
      ...(blur !== undefined && { blur: blur * k }),
      ...(tracking !== undefined && { tracking: tracking * k }),
    };
  };
  const long = animatorFor(part(0.35), recipe, t, span);
  const { opacity: _, fill: __, ...quick } = part(0.65);
  const short = animatorFor(quick, recipe, t, span);
  const w = long.selector.end.v;
  const narrow = round(w * 0.45);
  const rising = short.selector.shape === "ramp-up";
  short.name = `${recipe.name} settle`;
  short.selector.start = { v: rising ? round(w - narrow) : 0 };
  short.selector.end = { v: rising ? w : narrow };
  return [long, short];
}

function animatorFor(a: AnimatorRecipe, recipe: Recipe, t: Target, span: Span): TextAnimator {
  const layer = t.layer;
  if (layer.type !== "text") throw new Error("Text presets need a text layer");
  const em = fontSize(layer, t.time);
  const out = leaving(recipe);
  const count = unitCount(layer.props.text, a.unit);
  const overlap = a.overlap ?? { letter: 5, word: 2, line: 1 }[a.unit];
  const w = round(clamp(overlap / count, 0.02, 1));
  // A trail runs on behind the reveal, so both travel a little further.
  const tail = recipe.animators?.some((other) => other.motion === "trail") ? 0.8 * w : 0;
  const amount = (value: number) => ({ v: value });
  const travel = (from: number, to: number, ease: Ease = "easy") => {
    const keys = keysOf(
      recipe,
      span,
      [
        [0, from, ease],
        [1, to],
      ],
      round,
    );
    return keys.length ? { v: keys[0]?.v ?? from, keys } : amount(to);
  };

  let selector: Partial<TextAnimator["selector"]> = { unit: a.unit };
  const ease = a.ease ?? (out ? "in" : "out");
  const backward = Boolean(a.backward);
  if (a.motion === "reveal" && a.hard) {
    selector = {
      ...selector,
      shape: "square",
      offset: travel(
        out ? (backward ? 1 : -1) : 0,
        out ? 0 : backward ? -1 : 1,
        a.ease ?? "linear",
      ),
    };
  } else if (a.motion === "reveal" || a.motion === "trail") {
    // Ramp up passed left to right reveals the left first; leaving or backward mirrors it.
    const rising = out === backward;
    // Leaving runs the other way: the same side goes first.
    const range: [number, number] = rising !== out ? [-w, 1 + tail] : [1, -w - tail];
    const trail = a.motion === "trail";
    // A selector cannot lie before 0, so the trail runs behind by its offset.
    const behind = trail ? (rising ? -0.7 * w : 0.7 * w) : 0;
    selector = {
      ...selector,
      shape: trail ? "smooth" : rising ? "ramp-up" : "ramp-down",
      start: amount(0),
      end: amount(w),
      offset: travel(range[0] + behind, range[1] + behind, ease),
    };
  } else if (a.motion === "settle") {
    selector = { ...selector, amount: travel(out ? 0 : 1, out ? 1 : 0, ease) };
  } else if (a.motion === "sweep") {
    const keys = keysOf(
      recipe,
      span,
      [
        [0, -w, a.ease ?? "easy"],
        [0.8, 1, "hold"],
        [1, 1, "hold"],
      ],
      round,
    );
    selector = {
      ...selector,
      shape: "smooth",
      end: amount(w),
      offset: { v: -w, keys },
    };
  } else {
    selector = { ...selector, wiggle: { speed: a.speed ?? 3, seed: 7 } };
  }
  if (a.shuffle) selector.shuffle = 11;

  const px = (v: number) => Math.round(v * em * 100) / 100;
  return createTextAnimator(
    {
      name: recipe.name,
      selector,
      ...(a.position && { position: { v: [px(a.position[0]), px(a.position[1])] } }),
      ...(a.scale && { scale: { v: [a.scale[0], a.scale[1]] } }),
      ...(a.rotation !== undefined && { rotation: { v: a.rotation } }),
      ...(a.opacity !== undefined && { opacity: { v: a.opacity } }),
      ...(a.blur !== undefined && { blur: { v: clamp(px(a.blur), 0, 500) } }),
      ...(a.tracking !== undefined && { tracking: { v: a.tracking } }),
      ...(a.fill && { fill: { v: a.fill } }),
    },
    idsOf(t),
  );
}

function effectFor(
  fx: NonNullable<Recipe["effects"]>[number],
  recipe: Recipe,
  t: Target,
  span: Span,
) {
  const k = pixelScale(t.frame ?? t.comp);
  const specs = EFFECTS[fx.type].params as Record<string, EffectParam>;
  const params: Record<string, unknown> = {};
  for (const [key, given] of Object.entries(fx.params ?? {})) {
    const spec = specs[key];
    if (!spec) continue;
    const fit = (n: number) =>
      spec.kind === "number"
        ? round(clamp(PIXEL_PARAMS.has(`${fx.type}.${key}`) ? n * k : n, spec.min, spec.max))
        : n;
    if (spec.kind === "choice") params[key] = given;
    else if (typeof given === "object" && Array.isArray((given as { keys?: unknown }).keys)) {
      const keys = keysOf(recipe, span, (given as { keys: Step<number>[] }).keys, fit);
      params[key] = { v: keys.at(-1)?.v ?? fit(0), keys };
    } else params[key] = { v: typeof given === "number" ? fit(given) : given };
  }
  return createEffect(fx.type, params as never, idsOf(t)) as unknown as Record<string, unknown>;
}

/** A value of a shape operator as an animated value of the document. */
function shapeValue(
  given: ShapeValue,
  recipe: Recipe,
  t: Target,
  span: Span,
  own: number,
): { v: unknown; keys?: unknown[] } {
  // Shape operators are in the layer's own pixels.
  const [w, h] = t.layer.type === "shape" ? vecAt(t.layer.props.size, t.time) : [0, 0];
  if (typeof given === "number") return { v: given };
  if (Array.isArray(given)) return { v: [...given] };
  if ("box" in given) return { v: [round(given.box[0] * w), round(given.box[1] * h)] };
  if ("short" in given) return { v: Math.max(1, round(given.short * Math.min(w, h))) };
  if ("px" in given && !("keys" in given))
    return { v: round(given.px * pixelScale(t.frame ?? t.comp)) };
  const g = given as Extract<ShapeValue, { keys: Step<number>[] }>;
  const unit = g.px ? pixelScale(t.frame ?? t.comp) : g.own ? own : 1;
  const gain = g.turn ? (g.keys.at(-1)?.[1] ?? 0) - (g.keys[0]?.[1] ?? 0) : 0;
  const keys = keysOf(recipe, span, g.keys, (v, cycle) => round((v + cycle * gain) * unit));
  return { v: keys.at(-1)?.v ?? own, keys };
}

function fillFor(recipe: Recipe, t: Target, span: Span) {
  const layer = t.layer;
  if (layer.type !== "shape" || !layer.props.fill) return undefined;
  if (recipe.shape?.fill === "none") return null;
  if (recipe.shape?.fill !== "in" || layer.props.fill.keys) return undefined;
  const own = layer.props.fill.v;
  const [r, g, b] = resolveColor(t.doc, own);
  const hex = [r, g, b]
    .map((v) =>
      Math.round(v * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");
  const keys = keysOf(
    recipe,
    span,
    [
      [0, false],
      [0.55, false, "out"],
      [1, true],
    ],
    (shown) => (shown ? own : `#${hex}00`),
  );
  return { v: own, keys };
}

function shapeFor(recipe: Recipe, t: Target, span: Span): Plan["shape"] {
  const out: Plan["shape"] = {};
  const layer = t.layer;
  if (!recipe.shape || layer.type !== "shape") return out;
  const trim = layer.props.trim;
  const defaults: Record<string, Record<string, unknown>> = {
    trim: { start: { v: 0 }, end: { v: 1 }, offset: { v: 0 } },
    dash: { offset: { v: 0 } },
    wiggle: { evolution: { v: 0 }, seed: 5 },
    repeat: {
      offset: { v: 0 },
      position: { v: [0, 0] },
      scale: { v: [1, 1] },
      rotation: { v: 0 },
      fade: { v: 1 },
    },
  };
  for (const name of ["trim", "dash", "wiggle", "repeat"] as const) {
    const spec = recipe.shape[name] as Record<string, ShapeValue> | undefined;
    if (!spec) continue;
    const built = structuredClone(defaults[name]) as Record<string, unknown>;
    for (const [key, given] of Object.entries(spec)) {
      // A trim drawn on ends at what the layer already shows.
      const own = name === "trim" && trim ? (trim[key as "start" | "end"]?.v ?? 1) : 1;
      built[key] = shapeValue(given, recipe, t, span, own);
    }
    out[name] = built;
  }
  const fill = fillFor(recipe, t, span);
  if (fill !== undefined) out.fill = fill;
  // A gradient would paint over the missing colour.
  if (fill === null && layer.props.fillGradient) out.fillGradient = undefined;
  return out;
}

/** A short line types out sooner than a long one. */
export function durationFor(recipe: Recipe, t: Target): number {
  if (!recipe.each || t.layer.type !== "text") return recipe.duration;
  const letters = unitCount(t.layer.props.text, "letter");
  return Math.min(recipe.duration, Math.max(0.4, letters * recipe.each));
}

export function compileRecipe(recipe: Recipe, t: Target): Plan {
  const span = placeSpan(t, recipe.kind, durationFor(recipe, t));
  const k = pixelScale(t.frame ?? t.comp);
  const [w, h] = shownSize(t);
  const tracks: Plan["tracks"] = (recipe.tracks ?? []).map((track) => {
    switch (track.on) {
      case "position": {
        const [sx, sy] = track.unit === "box" ? [w, h] : [k, k];
        const keys = keysOf(recipe, span, track.keys, (v): [number, number] => [
          round(v[0] * sx),
          round(v[1] * sy),
        ]);
        return { on: track.on, keys };
      }
      case "scale": {
        const keys = keysOf(recipe, span, track.keys, (v): [number, number] =>
          typeof v === "number" ? [v, v] : [v[0], v[1]],
        );
        return { on: track.on, keys };
      }
      case "rotation": {
        // A turn that goes on: every cycle starts where the last one ended.
        const gain = (track.keys.at(-1)?.[1] ?? 0) - (track.keys[0]?.[1] ?? 0);
        const keys = keysOf(recipe, span, track.keys, (v, cycle) => v + cycle * gain);
        return { on: track.on, keys };
      }
      default:
        return { on: track.on, keys: keysOf(recipe, span, track.keys, (v) => v) };
    }
  });
  return {
    tracks,
    animators: (recipe.animators ?? []).flatMap((a) => animatorsFor(a, recipe, t, span)),
    effects: (recipe.effects ?? []).map((fx) => effectFor(fx, recipe, t, span)),
    shape: shapeFor(recipe, t, span),
    outline: Boolean(recipe.shape?.stroke),
  };
}
