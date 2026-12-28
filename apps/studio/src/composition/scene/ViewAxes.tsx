import type { LayerOf, Vec3 } from "@rune/document";
import type { PointerEvent as ReactPointerEvent } from "react";
import { useSession, useView } from "../context.tsx";
import { drag } from "../gesture.ts";
import { freeView, hold, lookFrom } from "./look.ts";
import { axesOf, orbitIn, type Side, startOrbit, turnOrbit } from "./orbit.ts";
import { dot } from "./view.ts";

/** The three directions as they lie in the view. A press looks along one, a drag turns the view. */

const REACH = 32;
const ENDS: readonly [Side, string, "x" | "y" | "z", Vec3][] = [
  ["right", "X", "x", [1, 0, 0]],
  ["left", "", "x", [-1, 0, 0]],
  ["top", "Y", "y", [0, 1, 0]],
  ["bottom", "", "y", [0, -1, 0]],
  ["front", "Z", "z", [0, 0, 1]],
  ["back", "", "z", [0, 0, -1]],
];
const KEYS: Partial<Record<Side, string>> = { front: "Num 1", right: "Num 3", top: "Num 7" };

export function ViewAxes({ layer }: { layer: LayerOf<"scene"> }) {
  const session = useSession();
  const time = useView((s) => (s.playing ? s.playStart : s.time));
  const orbit =
    useView((s) => orbitIn(session.comp(), s)) ??
    startOrbit(session.comp(), session.editor.getState().doc, layer, time);
  if (!orbit) return null;
  const [right, up, back] = axesOf(orbit);
  const ends = ENDS.map(([side, label, axis, way]) => ({
    side,
    label,
    axis,
    x: dot(way, right) * REACH,
    y: -dot(way, up) * REACH,
    near: dot(way, back),
  })).sort((a, b) => a.near - b.near);

  const onPointerDown = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    hold();
    const from = freeView(session);
    if (!from) return;
    const side = (e.target as Element).closest<HTMLElement>("[data-side]")?.dataset.side;
    drag(e, {
      move: (_, dx, dy) => session.view.getState().set({ orbit: turnOrbit(from, dx * 2, dy * 2) }),
      end: (moved) => {
        if (!moved && side) lookFrom(session, side as Side);
      },
      cancel: () => session.view.getState().set({ orbit: from }),
    });
  };
  return (
    // A drag anywhere on it; the buttons inside take keys.
    <div className="view-axes" onPointerDown={onPointerDown}>
      <svg viewBox="-44 -44 88 88" aria-hidden="true">
        {ends.map(({ side, label, axis, x, y }) =>
          label ? <line key={side} x1={0} y1={0} x2={x} y2={y} data-axis={axis} /> : null,
        )}
      </svg>
      {ends.map(({ side, label, axis, x, y, near }) => {
        const name = `${side[0]?.toUpperCase()}${side.slice(1)} view`;
        return (
          <button
            key={side}
            type="button"
            data-side={side}
            data-axis={axis}
            data-main={label ? "" : undefined}
            data-far={near < -0.05 || undefined}
            aria-label={name}
            title={KEYS[side] ? `${name}  ${KEYS[side]}` : name}
            style={{ translate: `${x}px ${y}px` }}
            // The pointer is handled above, where it can also become a drag.
            onClick={(e) => e.detail === 0 && lookFrom(session, side)}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
