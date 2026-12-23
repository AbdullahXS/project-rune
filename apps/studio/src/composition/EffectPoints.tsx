import type { Composition, Layer, RuneDocument, Vec2 } from "@rune/document";
import { apply, invert, layerMatrix } from "@rune/motion";
import type { PointerEvent as ReactPointerEvent } from "react";
import { writeValue } from "./edits.ts";
import { type EffectPoint, effectPoints, pointValue } from "./effect-points.ts";
import { drag } from "./gesture.ts";
import { propName, valueAt } from "./properties.ts";
import type { Session } from "./session.ts";
import { placesOf } from "./simulation/props.ts";

interface Marker extends EffectPoint {
  /** What to store for a place in the frame. */
  value(at: Vec2): Vec2;
}

/** Markers for the points of the picked layer's effects, and for what gives off particles or smoke. */
export function EffectPoints({
  session,
  doc,
  comp,
  layer,
  time,
  toScreen,
  pointer,
}: {
  session: Session;
  doc: RuneDocument;
  comp: Composition;
  layer: Layer;
  time: number;
  toScreen(p: Vec2): Vec2;
  pointer(e: { clientX: number; clientY: number }): Vec2;
}) {
  const matrix = layerMatrix(comp, layer, time);
  const back = invert(matrix);
  const points: Marker[] = [
    ...effectPoints(doc, comp, layer, time).map((p) => ({
      ...p,
      value: (at: Vec2) => pointValue(comp, at),
    })),
    ...(back
      ? placesOf(layer).map((prop) => ({
          path: prop.path,
          name: propName(prop),
          at: apply(matrix, valueAt(doc, prop, time) as Vec2),
          value: (at: Vec2) => apply(back, at).map((v) => Math.round(v * 100) / 100) as Vec2,
        }))
      : []),
  ];
  const start = (e: ReactPointerEvent, point: Marker) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    session.view.getState().play(false);
    const from = pointer(e);
    const open = session.begin(`Move ${point.name}`);
    drag(e, {
      move(ev) {
        const to = pointer(ev);
        const next = point.value([point.at[0] + to[0] - from[0], point.at[1] + to[1] - from[1]]);
        open.update(
          writeValue(session.comp(), { layerId: layer.id, path: point.path }, time, next),
        );
      },
      end(moved) {
        if (moved) open.commit();
        else open.cancel();
      },
      cancel: () => open.cancel(),
    });
  };
  return (
    <g>
      {points.map((point) => {
        const [x, y] = toScreen(point.at);
        return (
          <g
            key={point.path}
            className="ov-point"
            data-testid={`point-${point.name}`}
            onPointerDown={(e) => start(e, point)}
          >
            <title>{point.name}</title>
            <circle cx={x} cy={y} r={14} className="ov-grab" />
            <circle cx={x} cy={y} r={6} />
            <path d={`M${x - 10} ${y}h6M${x + 4} ${y}h6M${x} ${y - 10}v6M${x} ${y + 4}v6`} />
          </g>
        );
      })}
    </g>
  );
}
