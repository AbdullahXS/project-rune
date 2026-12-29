import type { Keyframe, Layer } from "@rune/document";
import { EASINGS } from "@rune/motion";
import { memo, type PointerEvent as ReactPointerEvent } from "react";
import { eventTimes } from "./edits.ts";
import { CueTrack } from "./film/CueTrack.tsx";
import type { Prop } from "./properties.ts";
import { keysBetween, timecode, toX } from "./timeline-math.ts";
import type { KeyRef } from "./view-store.ts";
import { Waveform } from "./Waveform.tsx";

export interface Axis {
  left: number;
  pps: number;
  width: number;
}

export type KeyShape = "linear" | "ease" | "hold";

const isLinear = (h: [number, number] | undefined, base: readonly [number, number]) =>
  !h || (h[0] === base[0] && h[1] === base[1]) || h[0] === h[1];

export const keyShape = (k: Keyframe<unknown>): KeyShape =>
  k.hold
    ? "hold"
    : isLinear(k.out, EASINGS.linear.out) && isLinear(k.in, EASINGS.linear.in)
      ? "linear"
      : "ease";

export interface KeyHandlers {
  down(e: ReactPointerEvent, ref: KeyRef): void;
  nudge(ref: KeyRef, frames: number): void;
  toggle(ref: KeyRef, add: boolean): void;
}

export const KeyTrack = memo(function KeyTrack({
  layerId,
  prop,
  axis,
  fps,
  picked,
  name,
  handlers,
}: {
  layerId: string;
  prop: Prop;
  axis: Axis;
  fps: number;
  /** Times of the selected keys of this property, joined. */
  picked: string;
  name: string;
  handlers: KeyHandlers;
}) {
  const chosen = picked ? picked.split(",").map(Number) : [];
  const margin = 12 / axis.pps;
  const keys = keysBetween(
    prop.anim?.keys ?? [],
    axis.left - margin,
    axis.left + axis.width / axis.pps + margin,
  );
  return (
    <>
      {keys.map((k) => {
        const ref = { layerId, path: prop.path, t: k.t };
        const on = chosen.some((t) => Math.abs(t - k.t) < 1e-4);
        return (
          <button
            key={k.t}
            type="button"
            className="tl-key"
            data-canvas=""
            data-shape={keyShape(k)}
            data-t={k.t}
            aria-pressed={on}
            aria-label={`${name} keyframe at ${timecode(k.t, fps)}`}
            style={{ left: toX(k.t, axis.left, axis.pps) }}
            onPointerDown={(e) => handlers.down(e, ref)}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                e.preventDefault();
                e.stopPropagation();
                const step = e.shiftKey ? 10 : 1;
                handlers.nudge(ref, e.key === "ArrowLeft" ? -step : step);
              } else if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                e.stopPropagation();
                handlers.toggle(ref, e.shiftKey);
              }
            }}
          >
            <span aria-hidden />
          </button>
        );
      })}
    </>
  );
});

export const LayerBar = memo(function LayerBar({
  layer,
  axis,
  selected,
  edge,
  onDown,
}: {
  layer: Layer;
  axis: Axis;
  selected: boolean;
  /** The edge that the cutting keys move. */
  edge?: "start" | "end" | undefined;
  onDown(e: ReactPointerEvent, id: string, part: "move" | "start" | "end"): void;
}) {
  const from = toX(layer.start, axis.left, axis.pps);
  const width = Math.max(2, (layer.end - layer.start) * axis.pps);
  const times = keysBetween(
    eventTimes([layer], true).map((t) => ({ t })),
    Math.max(layer.start, axis.left),
    Math.min(layer.end, axis.left + axis.width / axis.pps),
  );
  return (
    <div
      className="tl-clip"
      data-selected={selected || undefined}
      data-type={layer.type}
      data-edge={edge}
      data-hidden={layer.hidden || undefined}
      data-testid={`bar-${layer.name}`}
      style={{ left: from, width }}
      onPointerDown={(e) => onDown(e, layer.id, "move")}
    >
      <span
        className="tl-trim"
        data-edge="start"
        data-testid="trim-start"
        onPointerDown={(e) => onDown(e, layer.id, "start")}
      />
      {layer.type === "audio" || layer.type === "video" ? (
        <Waveform layer={layer} axis={axis} />
      ) : null}
      {layer.type === "captions" ? <CueTrack layer={layer} axis={axis} /> : null}
      {times.map(({ t }) => (
        <i key={t} style={{ left: (t - layer.start) * axis.pps }} />
      ))}
      <span
        className="tl-trim"
        data-edge="end"
        data-testid="trim-end"
        onPointerDown={(e) => onDown(e, layer.id, "end")}
      />
    </div>
  );
});
