import type { Animated, Keyframe } from "@rune/document";
import { EASINGS, type EasingName, setKey, shiftKeys, snapToFrame } from "@rune/motion";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Segmented } from "../ui/primitives.tsx";
import * as act from "./actions.ts";
import { useComposition, useSession, useView } from "./context.tsx";
import { moveKeys, setOp } from "./edits.ts";
import { SpeedGraph } from "./film/SpeedGraph.tsx";
import { drag } from "./gesture.ts";
import {
  curveAt,
  dimensions,
  type Handle,
  handleFrom,
  hasValues,
  keyValue,
  valueRange,
} from "./graph-math.ts";
import { isKeyed, layerProps, propAt } from "./properties.ts";
import type { Axis } from "./TrackRow.tsx";
import { toTime, toX } from "./timeline-math.ts";
import { propName } from "./timeline-rows.ts";
import type { PropRef } from "./view-store.ts";

const PAD = 10;

export function CurveEditor({ axis }: { axis: Axis }) {
  const session = useSession();
  const { comp } = useComposition();
  const named = useView((s) => s.props);
  const keys = useView((s) => s.keys);
  const layers = useView((s) => s.layers);
  const speeds = useView((s) => s.speeds);
  const wrap = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(180);
  // The scale holds still while something is dragged, or the curve would run from the pointer.
  const [frozen, setFrozen] = useState<Map<string, [number, number]> | null>(null);

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(([entry]) => {
      if (entry) setHeight(entry.contentRect.height);
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // Properties picked by name, else those of the picked keys, else what the layer animates.
  let refs: PropRef[] = named;
  if (!refs.length) {
    refs = keys.filter(
      (k, i) => keys.findIndex((o) => o.layerId === k.layerId && o.path === k.path) === i,
    );
  }
  if (!refs.length) {
    const layer = comp.layers[layers.at(-1) ?? ""];
    refs = layer
      ? layerProps(layer)
          .filter(isKeyed)
          .map((p) => ({ layerId: layer.id, path: p.path }))
      : [];
  }
  const curves = refs.slice(0, 4).flatMap((ref) => {
    const layer = comp.layers[ref.layerId];
    const prop = layer && propAt(layer, ref.path);
    if (!layer || !prop?.anim?.keys) return [];
    const id = `${ref.layerId} ${ref.path}`;
    const range =
      frozen?.get(id) ??
      (hasValues(prop.kind)
        ? valueRange(prop, prop.anim, prop.anim.keys[0]?.t ?? 0, prop.anim.keys.at(-1)?.t ?? 0)
        : ([-0.15, 1.15] as [number, number]));
    return [{ ref, id, layer, prop, anim: prop.anim, range }];
  });

  const usable = Math.max(20, height - PAD * 2);
  const toY = (v: number, [lo, hi]: [number, number]) =>
    PAD + usable - ((v - lo) / (hi - lo)) * usable;
  const fromY = (y: number, [lo, hi]: [number, number]) =>
    lo + ((PAD + usable - y) / usable) * (hi - lo);
  const picked = (ref: PropRef, t: number) =>
    keys.some((k) => k.layerId === ref.layerId && k.path === ref.path && Math.abs(k.t - t) < 1e-4);

  const local = (e: { clientX: number; clientY: number }) => {
    const r = wrap.current?.getBoundingClientRect();
    return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
  };

  const hold = () => setFrozen(new Map(curves.map((c) => [c.id, c.range])));

  const onKey = (
    e: ReactPointerEvent,
    curve: (typeof curves)[number],
    key: Keyframe<unknown>,
    dim: number,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const view = session.view.getState();
    const ref = { ...curve.ref, t: key.t };
    if (e.shiftKey) view.selectKeys([ref], true);
    else if (!picked(curve.ref, key.t)) view.set({ keys: [ref] });
    if (curve.layer.locked || curve.prop.locked) return;
    const from = session.view.getState().keys.length ? session.view.getState().keys : [ref];
    const others = from.filter((k) => !(k.layerId === ref.layerId && k.path === ref.path));
    const own = from.filter((k) => k.layerId === ref.layerId && k.path === ref.path);
    const before = session.comp();
    const start = local(e);
    hold();
    const edit = session.begin("Edit curve");
    drag(e, {
      move(ev) {
        const now = local(ev);
        let dx = now.x - start.x;
        let dy = now.y - start.y;
        if (ev.shiftKey) {
          if (Math.abs(dx) > Math.abs(dy)) dy = 0;
          else dx = 0;
        }
        const earliest = Math.min(...from.map((k) => k.t));
        const dt = Math.max(snapToFrame(dx / axis.pps, before.fps), -earliest);
        const moved = moveKeys(before, others, dt);
        let anim: Animated<unknown> = shiftKeys(
          curve.anim,
          own.map((k) => k.t),
          dt,
        );
        if (hasValues(curve.prop.kind) && dy !== 0) {
          const index = curve.anim.keys?.indexOf(key) ?? 0;
          const low = curve.prop.min ?? -1e6;
          const high = curve.prop.max ?? 1e6;
          const raw = keyValue(curve.prop, key, index, dim);
          const value = Math.min(
            high,
            Math.max(low, Math.round(fromY(toY(raw, curve.range) + dy, curve.range) * 1000) / 1000),
          );
          let next: unknown = value;
          if (dimensions(curve.prop.kind) > 1) {
            next = (key.v as number[]).with(dim, value);
          }
          anim = setKey(anim, Math.round((key.t + dt) * 1e6) / 1e6, next);
        }
        edit.update([...moved.ops, setOp(before, curve.ref.layerId, curve.ref.path, anim)]);
        session.view.getState().set({
          keys: [
            ...moved.keys,
            ...own.map((k) => ({ ...k, t: Math.round((k.t + dt) * 1e6) / 1e6 })),
          ],
        });
      },
      end(done) {
        setFrozen(null);
        if (done) edit.commit();
        else edit.cancel();
      },
      cancel() {
        setFrozen(null);
        edit.cancel();
        session.view.getState().set({ keys: from });
      },
    });
  };

  /** Arrows move the focused key by a frame or by one unit; Shift by ten. */
  const nudge = (
    e: ReactKeyboardEvent,
    curve: (typeof curves)[number],
    key: Keyframe<unknown>,
    dim: number,
  ) => {
    const x = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    const y = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0;
    if ((!x && !y) || curve.layer.locked || curve.prop.locked) return;
    e.preventDefault();
    e.stopPropagation();
    const by = e.shiftKey ? 10 : 1;
    const before = session.comp();
    const t = Math.max(0, snapToFrame(key.t + (x * by) / before.fps, before.fps));
    let anim: Animated<unknown> = shiftKeys(curve.anim, [key.t], t - key.t);
    if (y && hasValues(curve.prop.kind)) {
      const index = curve.anim.keys?.indexOf(key) ?? 0;
      const step = (y * by * (curve.prop.step ?? 1)) / (curve.prop.scale ?? 1);
      const value = Math.min(
        curve.prop.max ?? 1e6,
        Math.max(curve.prop.min ?? -1e6, keyValue(curve.prop, key, index, dim) + step),
      );
      let next: unknown = value;
      if (dimensions(curve.prop.kind) > 1) {
        next = (key.v as number[]).with(dim, value);
      }
      anim = setKey(anim, t, next);
    }
    const ops = [setOp(before, curve.ref.layerId, curve.ref.path, anim)];
    if (!session.run(ops, "Edit curve", "nudge-curve")) {
      session.view.getState().set({ keys: [{ ...curve.ref, t }] });
    }
  };

  const onHandle = (
    e: ReactPointerEvent,
    curve: (typeof curves)[number],
    index: number,
    side: "out" | "in",
    dim: number,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    if (curve.layer.locked || curve.prop.locked) return;
    const all = curve.anim.keys as Keyframe<unknown>[];
    const [i, j] = side === "out" ? [index, index + 1] : [index - 1, index];
    const a = all[i];
    const b = all[j];
    if (!a || !b) return;
    const end = (k: Keyframe<unknown>, n: number) => ({
      t: k.t,
      v: hasValues(curve.prop.kind) ? keyValue(curve.prop, k, n, dim) : n === i ? 0 : 1,
    });
    const old: Handle = side === "out" ? (a.out ?? [0, 0]) : (b.in ?? [1, 1]);
    const before = session.comp();
    hold();
    const edit = session.begin("Edit curve");
    drag(e, {
      move(ev) {
        const at = local(ev);
        let v = fromY(at.y, curve.range);
        // Progress graphs run downwards on every second segment.
        if (!hasValues(curve.prop.kind) && i % 2 === 1) v = 1 - v;
        const handle = handleFrom(end(a, i), end(b, j), toTime(at.x, axis.left, axis.pps), v, old);
        const key = side === "out" ? a : b;
        edit.update([
          setOp(
            before,
            curve.ref.layerId,
            curve.ref.path,
            setKey(curve.anim, key.t, key.v, { [side]: handle }),
          ),
        ]);
      },
      end(done) {
        setFrozen(null);
        if (done) edit.commit();
        else edit.cancel();
      },
      cancel() {
        setFrozen(null);
        edit.cancel();
      },
    });
  };

  const first = curves[0];
  const lines = first ? [0, 0.25, 0.5, 0.75, 1] : [];

  return (
    <div
      ref={wrap}
      className="graph"
      data-testid="curve-editor"
      onPointerDown={() => session.view.getState().set({ keys: [] })}
    >
      {speeds ? <SpeedGraph curves={curves} axis={axis} height={height} /> : null}
      {/* biome-ignore lint/a11y/useSemanticElements: a graph, not a form group */}
      <svg aria-label="Value graph" role="group" data-hidden={speeds || undefined}>
        {lines.map((f) => {
          const [lo, hi] = first?.range ?? [0, 1];
          const v = lo + (hi - lo) * f;
          const y = toY(v, [lo, hi]);
          const shown = v * (first?.prop.scale ?? 1);
          return (
            <g key={f}>
              <line x1={0} x2={axis.width} y1={y} y2={y} className="graph-grid" />
              <text x={4} y={y - 3} className="graph-label">
                {Math.abs(shown) >= 100 ? Math.round(shown) : Math.round(shown * 10) / 10}
              </text>
            </g>
          );
        })}
        {curves.map((curve) => {
          const all = curve.anim.keys as Keyframe<unknown>[];
          return Array.from({ length: dimensions(curve.prop.kind) }, (_, dim) => {
            let d = "";
            const from = all[0]?.t ?? 0;
            const to = all.at(-1)?.t ?? 0;
            const x0 = Math.max(0, toX(from, axis.left, axis.pps));
            const x1 = Math.min(axis.width, toX(to, axis.left, axis.pps));
            for (let x = x0; x < x1 + 2; x += 2) {
              const t = Math.min(to, toTime(Math.min(x, x1), axis.left, axis.pps));
              const y = toY(curveAt(curve.prop, curve.anim, t, dim), curve.range);
              d += `${d ? "L" : "M"}${toX(t, axis.left, axis.pps).toFixed(1)} ${y.toFixed(1)}`;
            }
            const point = (i: number) => {
              const k = all[i] as Keyframe<unknown>;
              return {
                x: toX(k.t, axis.left, axis.pps),
                y: toY(keyValue(curve.prop, k, i, dim), curve.range),
              };
            };
            const handle = (i: number, side: "out" | "in") => {
              const [a, b] = side === "out" ? [i, i + 1] : [i - 1, i];
              const ka = all[a];
              const kb = all[b];
              if (!ka || !kb || ka.hold) return null;
              let [hx, hy] = side === "out" ? (ka.out ?? [0, 0]) : (kb.in ?? [1, 1]);
              // A handle lying on its key is drawn a little along the segment so it can be taken.
              const reach = 14 / Math.max(14, (kb.t - ka.t) * axis.pps);
              if (side === "out" && hx < reach && Math.abs(hy) < reach) [hx, hy] = [reach, reach];
              if (side === "in" && hx > 1 - reach && Math.abs(hy - 1) < reach) {
                [hx, hy] = [1 - reach, 1 - reach];
              }
              const pa = point(a);
              const pb = point(b);
              const key = point(i);
              const x = pa.x + (pb.x - pa.x) * hx;
              const y = pa.y + (pb.y - pa.y) * hy;
              return (
                <g>
                  <line x1={key.x} y1={key.y} x2={x} y2={y} className="graph-arm" />
                  <circle
                    cx={x}
                    cy={y}
                    r={4}
                    className="graph-knob"
                    data-testid={`curve-${side}-${i}-${dim}`}
                    onPointerDown={(e) => onHandle(e, curve, i, side, dim)}
                  />
                </g>
              );
            };
            const label = `${curve.layer.name} ${propName(curve.prop)}`;
            return (
              <g key={`${curve.id} ${"xyz"[dim]}`} data-dim={dim} className="graph-curve">
                <path d={d} />
                {all.map((k, i) => {
                  const p = point(i);
                  if (p.x < -20 || p.x > axis.width + 20) return null;
                  const on = picked(curve.ref, k.t);
                  return (
                    <g key={k.t}>
                      {on || all.length <= 4 ? (
                        <>
                          {handle(i, "out")}
                          {handle(i, "in")}
                        </>
                      ) : null}
                      {/* biome-ignore lint/a11y/useSemanticElements: a key on a graph cannot be a button element */}
                      <rect
                        x={p.x - 4}
                        y={p.y - 4}
                        width={8}
                        height={8}
                        className="graph-key"
                        data-picked={on || undefined}
                        data-testid={`curve-key-${i}-${dim}`}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => nudge(e, curve, k, dim)}
                        aria-label={`${label} key ${i + 1}`}
                        onPointerDown={(e) => onKey(e, curve, k, dim)}
                      />
                    </g>
                  );
                })}
              </g>
            );
          });
        })}
      </svg>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: keeps a press here from unpicking keys */}
      <div className="graph-kind" onPointerDown={(e) => e.stopPropagation()}>
        <Segmented<"value" | "speed">
          label="Graph"
          value={speeds ? "speed" : "value"}
          onChange={(v) => session.view.getState().set({ speeds: v === "speed" })}
          options={[
            { id: "value", label: "Value" },
            { id: "speed", label: "Speed" },
          ]}
        />
      </div>
      <div className="graph-legend">
        {curves.map((c) => (
          <span key={c.id}>{`${c.layer.name} · ${propName(c.prop)}`}</span>
        ))}
      </div>
      <div className="graph-presets" role="toolbar" aria-label="Easing" hidden={!keys.length}>
        {(Object.keys(EASINGS) as EasingName[]).map((name) => {
          const { label, out, in: into } = EASINGS[name];
          return (
            <button
              key={name}
              type="button"
              aria-label={label}
              title={label}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => act.ease(session, name)}
            >
              <svg viewBox="-4 -12 32 48" aria-hidden="true">
                <path
                  d={`M0 24C${out[0] * 24} ${24 - out[1] * 24} ${into[0] * 24} ${24 - into[1] * 24} 24 0`}
                />
              </svg>
            </button>
          );
        })}
      </div>
    </div>
  );
}
