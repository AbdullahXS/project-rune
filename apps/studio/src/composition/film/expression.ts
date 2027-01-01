import type { Animated, Composition, Layer, Operation, RuneDocument, Vec2 } from "@rune/document";
import { isAnimated, snapToFrame, tryExpression } from "@rune/motion";
import { setOp } from "../edits.ts";
import { animOf, type Prop, propAt, worthKeeping } from "../properties.ts";

/** Whether a property can have a formula: numbers and pairs of a layer that is not simulated. */
export function canHaveFormula(layer: Layer, prop: Prop): boolean {
  const [root] = prop.path.split(".");
  if (prop.kind !== "number" && prop.kind !== "vec2" && prop.kind !== "position") return false;
  if (root === "transform" || root === "masks" || root === "effects") return true;
  return (
    root === "props" &&
    layer.type !== "particles" &&
    layer.type !== "fluid" &&
    layer.type !== "scene"
  );
}

/** Starting points, each useful as it is. Amounts fit what the property measures. */
export function starters(prop: Prop, comp: Composition): { name: string; source: string }[] {
  const moves = isAnimated(animOf(prop));
  const amount =
    prop.kind === "position"
      ? Math.max(5, Math.round(comp.height / 40))
      : prop.unit === "°"
        ? 5
        : 10;
  return [
    { name: "Wiggle", source: `wiggle(2, ${amount})` },
    ...(moves
      ? [
          { name: "Loop", source: "loop()" },
          { name: "Back and forth", source: "pingpong()" },
          { name: "Loop and carry on", source: "loopon()" },
        ]
      : []),
    {
      name: "Swing",
      source:
        prop.kind === "number"
          ? `value + sin(time * 180) * ${amount}`
          : `value + [0, sin(time * 180) * ${amount}]`,
    },
    ...(prop.kind === "number" ? [{ name: "Turn steadily", source: "value + time * 90" }] : []),
  ];
}

export function writeFormula(
  comp: Composition,
  layer: Layer,
  path: string,
  source: string | null,
): Operation[] {
  const prop = propAt(layer, path);
  if (!prop || layer.locked || prop.locked) return [];
  const { expr: _, ...rest } = animOf(prop);
  return [
    setOp(comp, layer.id, path, source ? { ...rest, expr: source } : worthKeeping(prop, rest)),
  ];
}

const MOST_KEYS = 5000;

/** The formula as keyframes over the layer's length: only those a straight line would miss. */
export function bakeFormula(
  doc: RuneDocument,
  comp: Composition,
  layer: Layer,
  path: string,
): Operation[] {
  const prop = propAt(layer, path);
  const anim = prop && animOf(prop);
  if (!prop || !anim?.expr || layer.locked) return [];
  const scale = prop.scale ?? 1;
  const count = Math.min(MOST_KEYS, Math.ceil((layer.end - layer.start) * comp.fps) + 1);
  const points: { t: number; v: number[] }[] = [];
  for (let i = 0; i < count; i++) {
    const t = snapToFrame(layer.start + i / comp.fps, comp.fps);
    const got = tryExpression(doc, anim, t, anim.expr, { comp, layer, path });
    if ("error" in got) return [];
    const list = typeof got.value === "number" ? [got.value] : [...got.value];
    points.push({
      t,
      v: list.map((v) => {
        const stored = v / scale;
        return Math.min(prop.max ?? 1e6, Math.max(prop.min ?? -1e6, stored));
      }),
    });
  }
  const dims = points[0]?.v.length ?? 1;
  const all = points.flatMap((p) => p.v);
  const spread =
    all.reduce((m, v) => Math.max(m, v), -1e9) - all.reduce((m, v) => Math.min(m, v), 1e9);
  const near = Math.max(1e-6, spread * 0.001);
  const keep = new Set([0, points.length - 1]);
  const parts: [number, number][] = [[0, points.length - 1]];
  for (let part = parts.pop(); part; part = parts.pop()) {
    const [from, to] = part;
    const [a, b] = [points[from], points[to]];
    if (!a || !b) continue;
    let [worst, off] = [-1, near];
    for (let i = from + 1; i < to; i++) {
      const p = points[i] as (typeof points)[number];
      const k = (p.t - a.t) / (b.t - a.t);
      for (let d = 0; d < dims; d++) {
        const line = (a.v[d] as number) + ((b.v[d] as number) - (a.v[d] as number)) * k;
        const miss = Math.abs((p.v[d] as number) - line);
        if (miss > off) [worst, off] = [i, miss];
      }
    }
    if (worst < 0) continue;
    keep.add(worst);
    parts.push([from, worst], [worst, to]);
  }
  const tidy = (v: number) => Math.round(v * 1e5) / 1e5;
  const keys = points
    .filter((_, i) => keep.has(i))
    .map(({ t, v }) => ({ t, v: v.length === 1 ? tidy(v[0] as number) : (v.map(tidy) as Vec2) }));
  const next: Animated<unknown> =
    keys.length > 1 ? { v: anim.v, keys } : { v: keys[0]?.v ?? anim.v };
  return [setOp(comp, layer.id, path, next)];
}
