import type { Vec2, Vec3 } from "@rune/document";
import { objectMatrix } from "@rune/motion";
import type { PointerEvent as ReactPointerEvent } from "react";
import { round } from "../geometry.ts";
import {
  dragObjects,
  grip,
  growBy,
  movable,
  moveBy,
  run,
  type SceneStage,
  settled,
  stepAt,
  stepped,
  turnBy,
  words,
} from "./moves.ts";
import {
  across,
  add,
  column,
  cross,
  dot,
  onPlane,
  originOf,
  parentOf,
  rayAt,
  type SceneSight,
  sizeAt,
  slideOf,
  turnAxes,
  turnBetween,
  unit,
} from "./view.ts";

/** Arrows, squares, rings and cubes that move, turn and scale the picked objects. */

/** Lengths on screen, in pixels: the same however near or far the object is. */
const ARM = 92;
const RING = 78;
const OUTER = 96;
const NAMES = ["x", "y", "z"] as const;
const LABELS = ["X", "Y", "Z"];
const ZERO: Vec3 = [0, 0, 0];

const line = (a: Vec2 | null, b: Vec2 | null) => a && b && `M${a.join(" ")}L${b.join(" ")}`;

export function Handles({
  stage,
  sight,
  show,
  zoom,
}: {
  stage: SceneStage;
  sight: SceneSight;
  show(p: Vec3): Vec2 | null;
  zoom: number;
}) {
  const { session, pointer } = stage;
  const held = grip(stage);
  const { tool, objects, ownAxes, live } = session.view.getState();
  const roots = held ? movable(held.scene, objects) : [];
  const object = roots.at(-1);
  if (!held || !object || tool === "select" || live?.handle === "aim") return null;
  const { scene, at, value, write } = held;
  const parent = parentOf(scene, object, at);
  const world = objectMatrix(scene, object, at);
  const several = roots.length > 1;
  // Several turn and grow around the middle between them.
  const origin = several
    ? (roots
        .map((o) => originOf(objectMatrix(scene, o, at)))
        .reduce((sum, p) => add(sum, p, 1 / roots.length), ZERO) as Vec3)
    : originOf(world);
  const middle = show(origin);
  const size = sizeAt(sight, origin) * zoom;
  if (!middle || !(size > 0)) return null;
  const toEye = unit(add(originOf(sight.frame.camera.matrix), origin, -1));
  const facing = column(sight.frame.camera.matrix, 2);
  const axesOf = (m: typeof parent) =>
    [0, 1, 2].map((i) => {
      const a = unit(column(m, i));
      return dot(a, a) > 0.5 ? a : unit(column(parent, i));
    }) as [Vec3, Vec3, Vec3];
  const sizeless = roots.every((o) => o.type === "light" || o.type === "camera");
  const mode = tool === "scale" && sizeless ? "move" : tool;
  // Only the handle in use stays while it is dragged.
  const state = (name: string) =>
    live ? (live.handle === name ? { "data-held": "" } : { "data-away": "" }) : {};
  const grab = (e: ReactPointerEvent, begin: () => void) => {
    if (e.button === 0 && !e.altKey) begin();
  };

  const centre = (name: string, onDrag: (e: ReactPointerEvent) => void) => (
    <g className="ov-centre" {...state("centre")}>
      <circle cx={middle[0]} cy={middle[1]} r={7} />
      <circle
        cx={middle[0]}
        cy={middle[1]}
        r={12}
        className="ov-grab"
        data-testid="scene-centre"
        aria-label={name}
        onPointerDown={(e) => grab(e, () => onDrag(e))}
      />
    </g>
  );
  /** The whole line an axis lies on, while something slides along it. */
  const rail = (axis: Vec3) => {
    const way = slideOf(sight, origin, axis)?.way;
    if (!way) return null;
    const far = 4000;
    return (
      <path
        className="ov-rail"
        d={`M${middle[0] - way[0] * far} ${middle[1] - way[1] * far}L${middle[0] + way[0] * far} ${middle[1] + way[1] * far}`}
      />
    );
  };

  if (mode === "rotate") {
    const rotation = value(object, "rotation");
    if (!rotation) return null;
    // Keys hold each value apart, so there one ring changes one value and whole turns survive.
    const keyed = !several && (object.rotation.keys?.length ?? 0) > 1;
    // A camera that follows an object only rolls.
    const rolls = object.type === "camera" && Boolean(object.targetId);
    const axes = keyed || rolls ? turnAxes(parent, rotation) : axesOf(ownAxes ? world : parent);
    const turn = (e: ReactPointerEvent, name: string, axis: Vec3, value1: number | null) => {
      const first = rayAt(sight, pointer(e));
      if (!first) return;
      let last = first;
      let total = 0;
      // From the edge there is no angle to read, so the pointer's way along the ring counts.
      const flat = turnBetween(first, first, origin, axis) === null;
      const way = unit(cross(axis, facing));
      const begin = onPlane(first, origin, facing);
      const only = value1 ?? NAMES.indexOf(name as "x");
      const straight = rotation.every((v, i) => i === only || Math.abs(v) < 0.005);
      run(stage, e, { label: "Rotate", handle: name }, (ray, ev) => {
        if (flat) {
          const to = onPlane(ray, origin, facing);
          if (to && begin) total = (dot(add(to, begin, -1), way) * size * 180) / RING / Math.PI;
        } else {
          total += turnBetween(last, ray, origin, axis) ?? 0;
          last = ray;
        }
        const step = stepped(stage, ev) ? 15 : 0.5;
        // On its own the value itself becomes round; together only the change can.
        const alone = !several && (value1 !== null || (straight && only >= 0 && !ownAxes));
        const by = settled(alone ? (rotation[only] as number) : 0, total, step);
        const text = `${round(by, 1)}°`.replace("-", "−");
        if (value1 !== null) {
          const next = round((rotation[value1] as number) + by, 2);
          return { ops: write(object, "rotation", rotation.with(value1, next) as Vec3), text };
        }
        return { ops: turnBy(held, roots, origin, axis, by), text };
      });
    };
    const ring = (axis: Vec3, radius: number) => {
      const [u, v] = across(axis);
      const front: string[] = [];
      const back: string[] = [];
      let before: Vec2 | null = null;
      for (let k = 0; k <= 96; k++) {
        const a = (k / 96) * 2 * Math.PI;
        const d = add(add(ZERO, u, Math.cos(a)), v, Math.sin(a));
        const p = show(add(origin, d, radius / size));
        const part = line(before, p);
        // The half behind the object is drawn faintly.
        if (part) (dot(d, toEye) >= -0.02 ? front : back).push(part);
        before = p;
      }
      return [front.join(""), back.join("")] as const;
    };
    const outer = ring(facing, OUTER)[0];
    return (
      <g className="ov-gizmo">
        {keyed || rolls ? null : (
          <g data-axis="view" {...state("view")}>
            <path d={outer} />
            <path
              d={outer}
              className="ov-reach"
              data-testid="scene-rotate-view"
              onPointerDown={(e) => grab(e, () => turn(e, "view", facing, null))}
            />
          </g>
        )}
        {axes.map((own, i) => {
          if (rolls && i !== 2) return null;
          const axis = rolls ? facing : own;
          const [front, back] = ring(axis, RING);
          const name = NAMES[i] as string;
          return (
            <g key={name} data-axis={name} {...state(name)}>
              <path d={back} className="ov-behind" />
              <path d={front} />
              <path
                d={front}
                className="ov-reach"
                data-testid={`scene-rotate-${name}`}
                onPointerDown={(e) => grab(e, () => turn(e, name, axis, keyed || rolls ? i : null))}
              />
            </g>
          );
        })}
      </g>
    );
  }

  if (mode === "scale") {
    // Sizes belong to the object itself, so its own axes count whichever way it is turned.
    const axes = axesOf(world);
    const grow = (k: number, ev: PointerEvent) => {
      const v = stepped(stage, ev) ? Math.round(k * 10) / 10 : Math.round(k * 100) / 100;
      return Math.abs(v) < 0.01 ? 0.01 : v;
    };
    return (
      <g className="ov-gizmo">
        {axes.map((axis, i) => {
          const slide = slideOf(sight, origin, axis);
          const end = show(add(origin, axis, ARM / size));
          if (!end || !slide || slide.open < 0.18) return null;
          const name = NAMES[i] as string;
          return (
            <g key={name} data-axis={name} {...state(name)}>
              {live?.handle === name ? rail(axis) : null}
              <path d={line(middle, end) as string} />
              <rect
                x={end[0] - 6}
                y={end[1] - 6}
                width={12}
                height={12}
                rx={2}
                className="ov-tip"
              />
              <path
                d={line(show(add(origin, axis, (ARM * 0.2) / size)), end) ?? ""}
                className="ov-reach"
              />
              <rect
                x={end[0] - 11}
                y={end[1] - 11}
                width={22}
                height={22}
                className="ov-grab"
                data-testid={`scene-scale-${name}`}
                onPointerDown={(e) =>
                  grab(e, () => {
                    const from = slide.at(pointer(e));
                    if (Math.abs(from) < 1e-6) return;
                    run(stage, e, { label: "Scale", handle: name }, (_, ev) => {
                      const k = grow(slide.at(pointer(ev)) / from, ev);
                      const by = ([1, 1, 1] as Vec3).with(i, k) as Vec3;
                      return {
                        ops: growBy(held, roots, origin, by),
                        text: `${LABELS[i]} ${Math.round(k * 100)} %`,
                      };
                    });
                  })
                }
              />
            </g>
          );
        })}
        {centre("Scale", (e) => {
          const { clientX: x, clientY: y } = e;
          run(stage, e, { label: "Scale", handle: "centre" }, (_, ev) => {
            const k = grow(Math.exp((ev.clientX - x - (ev.clientY - y)) / 160), ev);
            return {
              ops: growBy(held, roots, origin, [k, k, k]),
              text: `${Math.round(k * 100)} %`,
            };
          });
        })}
      </g>
    );
  }

  // Position belongs to the group, so its axes are the group's: one arrow changes one value.
  const own = ownAxes && !several;
  const axes = axesOf(own ? world : parent);
  const start = value(object, "position") ?? ZERO;
  /** A way along one axis, ending on round numbers of the value it changes. */
  const along = (i: number, by: number, ev: PointerEvent) => {
    const step = stepAt(stage, held, origin, stepped(stage, ev));
    const scale = own ? 1 : Math.hypot(...column(parent, i)) || 1;
    return settled(own ? 0 : (start[i] as number), by / scale, step) * scale;
  };
  return (
    <g className="ov-gizmo">
      {[0, 1, 2].map((skip) => {
        const [i, j] = [0, 1, 2].filter((k) => k !== skip) as [number, number];
        const [a, b] = [axes[i] as Vec3, axes[j] as Vec3];
        const normal = unit(cross(a, b));
        const name = `${NAMES[i]}${NAMES[j]}`;
        if (live && live.handle !== name) return null;
        // From the side a plane is too thin to hit, and its far points race away.
        if (Math.abs(dot(normal, toEye)) < 0.2) return null;
        const p = (s: number, t: number) =>
          show(add(add(origin, a, (s * ARM) / size), b, (t * ARM) / size));
        const quad = [p(0.24, 0.24), p(0.5, 0.24), p(0.5, 0.5), p(0.24, 0.5)];
        if (quad.some((q) => !q)) return null;
        return (
          <polygon
            key={name}
            data-axis={NAMES[skip]}
            className="ov-plane"
            points={quad.map((q) => (q as Vec2).join(",")).join(" ")}
            data-testid={`scene-plane-${NAMES[skip]}`}
            {...state(name)}
            onPointerDown={(e) =>
              grab(e, () => {
                const first = rayAt(sight, pointer(e));
                const from = first && onPlane(first, origin, normal);
                if (!from) return;
                const reach = Math.hypot(...add(from, first.from, -1)) * 12;
                run(stage, e, { label: "Move", handle: name }, (ray, ev) => {
                  const to = onPlane(ray, origin, normal);
                  // Towards the horizon a pixel is miles; the object stays in sight.
                  if (!to || Math.hypot(...add(to, ray.from, -1)) > reach) return null;
                  const way = add(to, from, -1);
                  const [s, t] = [along(i, dot(way, a), ev), along(j, dot(way, b), ev)];
                  const step = add(add(ZERO, a, s), b, t);
                  const told = ZERO.with(i, s).with(j, t) as Vec3;
                  return { ops: moveBy(held, objects, step), text: words(told) };
                });
              })
            }
          />
        );
      })}
      {axes.map((axis, i) => {
        const end = show(add(origin, axis, ARM / size));
        const slide = slideOf(sight, origin, axis);
        // An axis that points at the viewer cannot be dragged.
        if (!end || !slide || slide.open < 0.18) return null;
        const [ux, uy] = slide.way;
        const name = NAMES[i] as string;
        const tip = `M${end[0] + ux * 14} ${end[1] + uy * 14}L${end[0] - uy * 6.5} ${end[1] + ux * 6.5}L${end[0] + uy * 6.5} ${end[1] - ux * 6.5}Z`;
        const drags = (e: ReactPointerEvent) =>
          grab(e, () => {
            const from = slide.at(pointer(e));
            run(stage, e, { label: "Move", handle: name }, (_, ev) => {
              const by = along(i, slide.at(pointer(ev)) - from, ev);
              return {
                ops: moveBy(held, objects, add(ZERO, axis, by)),
                text: words(ZERO.with(i, by) as Vec3),
              };
            });
          });
        return (
          <g key={name} data-axis={name} {...state(name)}>
            {live?.handle === name ? rail(axis) : null}
            <path d={line(middle, end) as string} />
            <path className="ov-tip" d={tip} />
            <text x={end[0] + ux * 25} y={end[1] + uy * 25}>
              {LABELS[i]}
            </text>
            <path
              d={
                line(
                  [middle[0] + ux * 12, middle[1] + uy * 12],
                  [end[0] + ux * 14, end[1] + uy * 14],
                ) as string
              }
              className="ov-reach"
              data-testid={`scene-move-${name}`}
              onPointerDown={drags}
            />
          </g>
        );
      })}
      {centre("Move", (e) => dragObjects(stage, e))}
    </g>
  );
}
