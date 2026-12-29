import type { Animated, Layer } from "@rune/document";
import { type KeyboardEvent, type PointerEvent as ReactPointerEvent, useState } from "react";
import { useSession, useView } from "../context.tsx";
import { setOp } from "../edits.ts";
import { drag, isFree } from "../gesture.ts";
import { type Prop, propName } from "../properties.ts";
import type { Axis } from "../TrackRow.tsx";
import { toTime, toX } from "../timeline-math.ts";
import { flowsThrough, knobAt, type Side, speedAt, speedRange, withKnob } from "./speed.ts";

const PAD = 14;

export interface SpeedCurve {
  id: string;
  ref: { layerId: string; path: string };
  layer: Layer;
  prop: Prop;
  anim: Animated<unknown>;
}

const shown = (v: number) => String(Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10);

/**
 * How fast each property changes. A handle's height is the speed at its key, its length how far
 * that speed reaches. Both sides move together while the value flows through the key; Alt parts them.
 */
export function SpeedGraph({
  curves,
  axis,
  height,
}: {
  curves: readonly SpeedCurve[];
  axis: Axis;
  height: number;
}) {
  const session = useSession();
  const picked = useView((s) => s.keys);
  const [frozen, setFrozen] = useState<Map<string, [number, number]> | null>(null);
  const usable = Math.max(20, height - PAD * 2);
  const ranged = curves.map((c) => ({
    ...c,
    range: frozen?.get(c.id) ?? speedRange(c.prop.kind, c.anim),
  }));
  const toY = (v: number, [lo, hi]: [number, number]) =>
    PAD + usable - ((v - lo) / (hi - lo)) * usable;
  const isPicked = (c: SpeedCurve, t: number) =>
    picked.some(
      (k) => k.layerId === c.ref.layerId && k.path === c.ref.path && Math.abs(k.t - t) < 1e-4,
    );

  const change = (
    c: SpeedCurve,
    i: number,
    side: Side,
    to: { speed?: number; influence?: number },
    apart: boolean,
  ) => {
    const other = side === "in" ? "out" : "in";
    const together = !apart && to.speed !== undefined && flowsThrough(c.prop.kind, c.anim, i);
    let anim = withKnob(c.prop.kind, c.anim, i, side, to);
    if (together) anim = withKnob(c.prop.kind, anim, i, other, { speed: to.speed as number });
    return [setOp(session.comp(), c.ref.layerId, c.ref.path, anim)];
  };

  const onKnob = (e: ReactPointerEvent, c: (typeof ranged)[number], i: number, side: Side) => {
    e.preventDefault();
    e.stopPropagation();
    const now = knobAt(c.prop.kind, c.anim, i, side);
    const keys = c.anim.keys ?? [];
    const key = keys[i];
    const next = keys[side === "out" ? i + 1 : i - 1];
    if (!now || !key || !next || e.button !== 0) return;
    session.view.getState().set({ keys: [{ ...c.ref, t: key.t }] });
    if (c.layer.locked || c.prop.locked) return;
    const span = Math.abs(next.t - key.t) * axis.pps;
    const [lo, hi] = c.range;
    setFrozen(new Map(ranged.map((r) => [r.id, r.range])));
    const edit = session.begin("Edit speed");
    drag(e, {
      move(ev, dx, dy) {
        const reach = side === "out" ? dx : -dx;
        const influence = Math.min(1, Math.max(0.001, now.influence + reach / span));
        let speed = now.speed - (dy / usable) * (hi - lo);
        // Rests at standstill, and at one speed on both sides.
        const other = knobAt(c.prop.kind, c.anim, i, side === "in" ? "out" : "in");
        for (const stop of [0, other?.speed ?? 0]) {
          if (!isFree(ev) && Math.abs(toY(speed, c.range) - toY(stop, c.range)) < 5) speed = stop;
        }
        edit.update(change(c, i, side, ev.shiftKey ? { speed } : { speed, influence }, ev.altKey));
      },
      end(moved) {
        setFrozen(null);
        if (moved) edit.commit();
        else edit.cancel();
      },
      cancel() {
        setFrozen(null);
        edit.cancel();
      },
    });
  };

  const onKey = (e: KeyboardEvent, c: (typeof ranged)[number], i: number, side: Side) => {
    const now = knobAt(c.prop.kind, c.anim, i, side);
    const x = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    const y = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0;
    if (!now || (!x && !y) || c.layer.locked || c.prop.locked) return;
    e.preventDefault();
    e.stopPropagation();
    const by = e.shiftKey ? 10 : 1;
    const unit = 1 / (c.prop.scale ?? 1);
    const to = y
      ? { speed: now.speed + y * by * unit }
      : { influence: now.influence + ((side === "out" ? x : -x) * by) / 100 };
    session.run(change(c, i, side, to, e.altKey), "Edit speed", "nudge-speed");
  };

  const first = ranged[0];
  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: a graph, not a form group */}
      <svg aria-label="Speed graph" role="group">
        {first
          ? [0, 0.5, 1].map((f) => {
              const v = first.range[0] + (first.range[1] - first.range[0]) * f;
              const y = toY(v, first.range);
              return (
                <g key={f}>
                  <line x1={0} x2={axis.width} y1={y} y2={y} className="graph-grid" />
                  <text x={4} y={y - 3} className="graph-label">
                    {`${shown(v * (first.prop.scale ?? 1))}/s`}
                  </text>
                </g>
              );
            })
          : null}
        {ranged.map((c) => {
          const keys = c.anim.keys ?? [];
          let d = "";
          keys.forEach((k, i) => {
            const b = keys[i + 1];
            if (!b) return;
            const x0 = Math.max(0, toX(k.t, axis.left, axis.pps));
            const x1 = Math.min(axis.width, toX(b.t, axis.left, axis.pps));
            for (let x = x0; x < x1 + 2; x += 2) {
              const t = Math.min(b.t, Math.max(k.t, toTime(Math.min(x, x1), axis.left, axis.pps)));
              const v = speedAt(c.prop.kind, c.anim, t, t >= b.t ? "in" : "out");
              const y = Math.min(height + 50, Math.max(-50, toY(v, c.range)));
              d += `${x === x0 && !d ? "M" : "L"}${toX(t, axis.left, axis.pps).toFixed(1)} ${y.toFixed(1)}`;
            }
          });
          const label = `${c.layer.name} ${propName(c.prop)}`;
          return (
            <g key={c.id} className="graph-curve" data-dim={0}>
              <path d={d} />
              {keys.map((k, i) =>
                (["in", "out"] as const).map((side) => {
                  const knob = knobAt(c.prop.kind, c.anim, i, side);
                  const next = keys[side === "out" ? i + 1 : i - 1];
                  const x = toX(k.t, axis.left, axis.pps);
                  if (!knob || !next || x < -20 || x > axis.width + 20) return null;
                  const y = toY(knob.speed, c.range);
                  const reach = Math.max(14, Math.abs(next.t - k.t) * axis.pps * knob.influence);
                  const at = x + (side === "out" ? reach : -reach);
                  return (
                    <g key={`${k.t} ${side}`}>
                      <line x1={x} y1={y} x2={at} y2={y} className="graph-arm" />
                      <rect
                        x={x - 3}
                        y={y - 3}
                        width={6}
                        height={6}
                        className="graph-key"
                        data-picked={isPicked(c, k.t) || undefined}
                      />
                      {/* biome-ignore lint/a11y/useSemanticElements: a handle on a graph */}
                      <circle
                        cx={at}
                        cy={y}
                        r={4}
                        className="graph-knob"
                        role="button"
                        tabIndex={0}
                        aria-label={`${label} key ${i + 1} speed ${side}`}
                        data-testid={`speed-${side}-${i}`}
                        onPointerDown={(e) => onKnob(e, c, i, side)}
                        onKeyDown={(e) => onKey(e, c, i, side)}
                      />
                    </g>
                  );
                }),
              )}
            </g>
          );
        })}
      </svg>
      <Exact curves={ranged} change={change} isPicked={isPicked} />
    </>
  );
}

/** The picked key's four numbers, to type. */
function Exact({
  curves,
  change,
  isPicked,
}: {
  curves: readonly SpeedCurve[];
  change(
    c: SpeedCurve,
    i: number,
    side: Side,
    to: { speed?: number; influence?: number },
    apart: boolean,
  ): ReturnType<typeof setOp>[];
  isPicked(c: SpeedCurve, t: number): boolean;
}) {
  const session = useSession();
  for (const c of curves) {
    const i = (c.anim.keys ?? []).findIndex((k) => isPicked(c, k.t));
    if (i < 0) continue;
    const scale = c.prop.scale ?? 1;
    const field = (side: Side, what: "speed" | "influence") => {
      const knob = knobAt(c.prop.kind, c.anim, i, side);
      if (!knob) return null;
      const unit = what === "speed" ? scale : 100;
      const value = Math.round(knob[what] * unit * 100) / 100;
      const name = `${side === "in" ? "Incoming" : "Outgoing"} ${what}`;
      return (
        <input
          key={`${side} ${what} ${i} ${value}`}
          className="input"
          aria-label={name}
          title={name}
          defaultValue={`${value}${what === "speed" ? "/s" : "%"}`}
          autoComplete="off"
          readOnly={Boolean(c.layer.locked)}
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          onBlur={(e) => {
            const typed = Number.parseFloat(e.target.value.replace(",", "."));
            if (!Number.isFinite(typed) || typed === value) return;
            const to = { [what]: typed / unit };
            session.run(change(c, i, side, to, true), "Edit speed");
          }}
        />
      );
    };
    return (
      // biome-ignore lint/a11y/noStaticElementInteractions: keeps a press here from unpicking the key
      <div className="speed-exact" onPointerDown={(e) => e.stopPropagation()}>
        {field("in", "speed")}
        {field("in", "influence")}
        {field("out", "speed")}
        {field("out", "influence")}
      </div>
    );
  }
  return null;
}
