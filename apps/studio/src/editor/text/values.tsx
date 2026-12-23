/** Numbers and choices of a style property, in the editor's own controls. */
import type { StyleKey, StyleProps } from "@rune/document";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import { NumberField, type Preset } from "../controls/index.tsx";
import type { StyleCtx } from "../inspector/style-context.tsx";
import { type NumberRules, parseNumber, stepNumber } from "../inspector/units.ts";

export const one = (key: StyleKey, value: unknown): { set: StyleProps } => ({
  set: { [key]: value } as StyleProps,
});

export function PropNumber({
  ctx,
  prop,
  label,
  rules,
  step = 1,
  scale = 1,
  resets = true,
  usual = "",
  ...look
}: {
  ctx: StyleCtx;
  prop: StyleKey;
  label: string;
  rules: NumberRules;
  step?: number;
  /** Shown value = stored value × scale. */
  scale?: number;
  unit?: string;
  prefix?: string;
  icon?: LucideIcon;
  presets?: readonly Preset<number>[];
  /** Shown when the canvas has no number to tell. */
  usual?: string;
  /** Offer to go back to the inherited value. */
  resets?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const r = ctx.resolve(prop);
  const show = (n: number) => String(Number((n * scale).toFixed(2)));
  const live = ctx.effective(prop);
  const seen =
    live === undefined
      ? r.value === undefined
        ? usual
        : show(Number(r.value))
      : Number.isFinite(Number(live))
        ? show(Number(live))
        : live;
  const store = (p: ReturnType<typeof parseNumber>) =>
    p.ok ? { ok: true as const, value: Number((p.value / scale).toFixed(4)) } : p;
  const commit = (v: number | undefined) =>
    setError(ctx.apply(v === undefined ? { unset: [prop] } : one(prop, v), label, prop));
  return (
    <NumberField<number>
      {...look}
      label={label}
      value={r.state === "set" && !ctx.mixed(prop) ? (r.value as number) : undefined}
      effective={ctx.mixed(prop) ? "Mixed" : seen}
      inputMode="decimal"
      error={error}
      toText={show}
      parse={(t) => store(parseNumber(t, rules))}
      step={(t, d, s) =>
        store(stepNumber(t && t !== "Mixed" ? t : seen === "Mixed" ? "0" : seen, d, s, step, rules))
      }
      onCommit={commit}
      onReset={resets ? () => commit(undefined) : undefined}
    />
  );
}

/** The chosen value of a property as an icon choice understands it. */
export const chosen = <T extends string>(ctx: StyleCtx, key: StyleKey): T | null => {
  if (ctx.mixed(key)) return null;
  return ((ctx.resolve(key).value ?? ctx.effective(key)) as T | undefined) ?? null;
};
