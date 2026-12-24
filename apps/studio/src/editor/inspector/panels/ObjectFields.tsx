/** Numbers kept inside one property: the focal point of a picture, and moving or scaling by effect. */
import type { StyleKey, StyleProps } from "@rune/document";
import { useState } from "react";
import { NumberField, Row } from "../../controls/index.tsx";
import { useStyleCtx } from "../style-context.tsx";
import { type NumberRules, parseNumber, stepNumber } from "../units.ts";

function PartField({
  label,
  caption,
  prop,
  part,
  rules,
  neutral,
  scale = 1,
  unit,
  base,
}: {
  label: string;
  caption: string;
  prop: StyleKey;
  part: string;
  rules: NumberRules;
  /** The value while nothing is set. */
  neutral: number;
  scale?: number;
  unit?: string;
  /** Parts that always go together. */
  base?: Record<string, unknown>;
}) {
  const ctx = useStyleCtx();
  const [error, setError] = useState<string | null>(null);
  const { value } = ctx.resolve(prop);
  const object = (value ?? {}) as Record<string, unknown>;
  const own = typeof object[part] === "number" ? (object[part] as number) : undefined;
  const stored = (v: number) => Number((v / scale).toFixed(4));
  const text = (v: number) => String(Number((v * scale).toFixed(4)));
  return (
    <NumberField<number>
      label={label}
      caption={caption}
      {...(unit ? { unit } : {})}
      value={own}
      effective={ctx.mixed(prop) ? "Mixed" : text(neutral)}
      error={error}
      inputMode="decimal"
      toText={text}
      parse={(t) => {
        const p = parseNumber(t, rules);
        return p.ok ? { ok: true, value: stored(p.value) } : p;
      }}
      step={(t, d, s) => {
        const p = stepNumber(t || text(neutral), d, s, 1, rules);
        return p.ok ? { ok: true, value: stored(p.value) } : p;
      }}
      onCommit={(v) => {
        const next: Record<string, unknown> = { ...base, ...object };
        if (v !== undefined) next[part] = v;
        else if (base) next[part] = base[part];
        else delete next[part];
        setError(
          ctx.apply(
            Object.keys(next).length > 0
              ? { set: { [prop]: next } as StyleProps }
              : { unset: [prop] },
            `Style ${label}`,
            `${prop}.${part}`,
          ),
        );
      }}
    />
  );
}

const CENTRE = { x: 50, y: 50 };
const PERCENT = { min: 0, max: 100 };

export function FocalPointRows() {
  const shared = { prop: "objectPosition", rules: PERCENT, base: CENTRE, neutral: 50 } as const;
  return (
    <Row label="Focal point">
      <PartField label="Focal point X" caption="Across" part="x" unit="%" {...shared} />
      <PartField label="Focal point Y" caption="Down" part="y" unit="%" {...shared} />
    </Row>
  );
}

const OFFSET = { min: -10000, max: 10000 };

/** Moves and scales what is seen; the space the element takes stays the same. */
export function TransformRows() {
  const shared = { prop: "transform", neutral: 0 } as const;
  return (
    <Row label="Shift and scale">
      <PartField label="Offset X" caption="Across" part="translateX" rules={OFFSET} {...shared} />
      <PartField label="Offset Y" caption="Down" part="translateY" rules={OFFSET} {...shared} />
      <PartField
        label="Scale"
        caption="Scale"
        prop="transform"
        part="scale"
        rules={{ min: 10, max: 400 }}
        neutral={1}
        scale={100}
        unit="%"
      />
    </Row>
  );
}
