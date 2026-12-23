import type { CurvePoints } from "@rune/document";
import { mixColor, type Rgba, rampAt, resolveColor } from "@rune/motion";
import { Plus, X } from "lucide-react";
import { IconButton } from "../../ui/primitives.tsx";
import { CurveField } from "../CurveField.tsx";
import { useSession, useShownDoc } from "../context.tsx";
import type { Session } from "../session.ts";
import { ColorField, NumberField, type useEdit } from "../ValueFields.tsx";
import "./simulation.css";

type Ops = Parameters<Session["run"]>[0];
type Edit = ReturnType<typeof useEdit>;
type Color = string | { token: string };
export interface Stop<T> {
  t: number;
  v: T;
}

const css = ([r, g, b, a]: Rgba) => `rgb(${r * 255} ${g * 255} ${b * 255} / ${a})`;
const hex = (color: Rgba) =>
  `#${color
    .slice(0, color[3] < 1 ? 4 : 3)
    .map((v) =>
      Math.round(v * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

/** Colours along a life, a density or a heat. */
export function ColorRamp({
  label,
  stops,
  disabled,
  onValue,
}: {
  label: string;
  stops: readonly Stop<Color>[];
  disabled: boolean;
  onValue: (next: Stop<Color>[]) => Ops;
}) {
  const doc = useShownDoc();
  const seen = stops.map((s) => ({ t: s.t, v: resolveColor(doc, s.v) }));
  const apply = (next: Stop<Color>[], edit: Edit) => edit.apply(onValue(next), label);
  const change = (i: number, by: Partial<Stop<Color>>) =>
    stops.map((s, n) => (n === i ? { ...s, ...by } : s));
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would bring its own frame
    <div className="sim-ramp" role="group" aria-label={label}>
      <span
        className="sim-ramp-bar"
        aria-hidden
        style={{
          background: `linear-gradient(90deg, ${seen.map((s) => `${css(s.v)} ${s.t * 100}%`).join(", ")}, ${css((seen.at(-1) as Stop<Rgba>).v)} 100%)`,
        }}
      />
      {stops.map((stop, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a stop is its place in the ramp
        <div className="sim-stop" key={i}>
          <ColorField
            label={`${label} ${i + 1}`}
            value={stop.v}
            onValue={(v, edit) => apply(change(i, { v }), edit)}
          />
          <NumberField
            label={`${label} ${i + 1} place`}
            value={stop.t}
            min={i ? (stops[i - 1]?.t ?? 0) + 0.001 : 0}
            max={(stops[i + 1]?.t ?? 1.001) - 0.001}
            scale={100}
            unit="%"
            disabled={disabled}
            onValue={(t, edit) => apply(change(i, { t }), edit)}
          />
          <StopButton
            icon={X}
            label={`Remove ${label.toLowerCase()} ${i + 1}`}
            disabled={disabled || stops.length < 2}
            next={() => onValue(stops.filter((_, n) => n !== i))}
          />
        </div>
      ))}
      <StopButton
        icon={Plus}
        label={`Add to ${label.toLowerCase()}`}
        disabled={disabled || stops.length > 15}
        next={() => {
          // In the middle of the widest gap, with the colour already there: nothing changes yet.
          const edges = [0, ...stops.map((s) => s.t), 1];
          let widest = 0;
          for (let i = 1; i < edges.length - 1; i++) {
            const gap = (n: number) => (edges[n + 1] as number) - (edges[n] as number);
            if (gap(i) > gap(widest)) widest = i;
          }
          const t = ((edges[widest] as number) + (edges[widest + 1] as number)) / 2;
          const made = { t: Math.round(t * 1000) / 1000, v: hex(rampAt(seen, t, mixColor)) };
          return onValue([...stops, made].sort((a, b) => a.t - b.t));
        }}
      />
    </div>
  );
}

function StopButton({
  icon,
  label,
  disabled,
  next,
}: {
  icon: typeof X;
  label: string;
  disabled: boolean;
  next: () => Ops;
}) {
  const session = useSession();
  return (
    <IconButton
      icon={icon}
      label={label}
      isDisabled={disabled}
      onPress={() => session.run(next(), label)}
    />
  );
}

/** A size or an opacity over a life. Its highest value is the top of the drawing. */
export function CurveRamp({
  label,
  stops,
  onValue,
}: {
  label: string;
  stops: readonly Stop<number>[];
  onValue: (next: Stop<number>[]) => Ops;
}) {
  const top = Math.max(1, ...stops.map((s) => s.v));
  return (
    <CurveField
      label={label}
      points={stops.map((s) => [s.t, s.v / top]) as CurvePoints}
      onValue={(next) => onValue(next.map(([t, v]) => ({ t, v: v * top })))}
    />
  );
}
