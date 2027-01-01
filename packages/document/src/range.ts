import type { z } from "zod";
import {
  LAYER_PROPS_SCHEMAS,
  LayerTransformSchema,
  type LayerType,
  MaskSchema,
} from "./schema/composition.ts";
import { EFFECTS, type EffectParam, type EffectType } from "./schema/effects.ts";

const ANY: [number, number] = [-1e6, 1e6];
type Def = { type: string; [key: string]: unknown };
const defOf = (s: z.ZodType) => (s as unknown as { def: Def }).def;

/** Every schema a path may lead to: alternatives are all followed. */
function follow(schema: z.ZodType, path: readonly string[]): z.ZodType[] {
  const def = defOf(schema);
  if (def.type === "optional" || def.type === "nullable" || def.type === "default") {
    return follow(def.innerType as z.ZodType, path);
  }
  if (def.type === "union") {
    return (def.options as z.ZodType[]).flatMap((o) => follow(o, path));
  }
  const [head, ...rest] = path;
  if (head === undefined) return [schema];
  if (def.type === "object") {
    const next = (def.shape as Record<string, z.ZodType>)[head];
    return next ? follow(next, rest) : [];
  }
  if (def.type === "array") return follow(def.element as z.ZodType, rest);
  return [];
}

/**
 * Lowest and highest number the document allows for an animated value of a layer. The path has the
 * places of entries in lists as numbers: `effects.0.params.radius` needs the effect's type too.
 */
export function propertyRange(
  type: LayerType,
  path: string,
  effect?: EffectType,
): [number, number] {
  const [root, ...rest] = path.split(".");
  if (root === "effects") {
    const spec =
      effect && (EFFECTS[effect].params as Record<string, EffectParam>)[rest.at(-1) ?? ""];
    return spec && spec.kind === "number" ? [spec.min, spec.max] : [...ANY];
  }
  const schema =
    root === "props"
      ? follow(LAYER_PROPS_SCHEMAS[type], rest)
      : root === "transform"
        ? follow(LayerTransformSchema, rest)
        : root === "masks"
          ? follow(MaskSchema, rest.slice(1))
          : [];
  for (const found of schema) {
    const def = defOf(found);
    if (def.type !== "object") continue;
    let v = (def.shape as Record<string, z.ZodType>).v;
    if (v && defOf(v).type === "tuple") v = (defOf(v).items as z.ZodType[])[0];
    if (!v || defOf(v).type !== "number") continue;
    const { minValue, maxValue } = v as unknown as {
      minValue: number | null;
      maxValue: number | null;
    };
    const [lo, hi] = [minValue ?? ANY[0], maxValue ?? ANY[1]];
    return [Math.max(ANY[0], lo), Math.min(ANY[1], hi)];
  }
  return [...ANY];
}

const SHARES = new Set(
  "opacity scale volume pan inner pathOffset fade start end offset amount".split(" "),
);
const WHOLE = new Set(["dash.offset", "repeat.offset"]);

/**
 * How many of the units people see make one of the stored: 100 for a share shown in per cent, 1000
 * for tracking. Formulas count in the units people see.
 */
export function propertyUnit(path: string, effect?: EffectType): number {
  const names = path.split(".");
  const last = names.at(-1) ?? "";
  if (names[0] === "effects") {
    const spec = effect && (EFFECTS[effect].params as Record<string, EffectParam>)[last];
    if (spec?.kind === "point") return 100;
    if (spec?.kind !== "number") return 1;
    return spec.min >= -1 && spec.max <= 2 && spec.step === 0.01 ? 100 : 1;
  }
  if (last === "tracking") return 1000;
  return SHARES.has(last) && !WHOLE.has(names.slice(-2).join(".")) ? 100 : 1;
}
