import type { Vec2, Vec3 } from "@rune/document";
import {
  edgeRing,
  faceNormal,
  facesOf,
  type Mesh,
  middleOf,
  type Picked,
  rungEnds,
} from "@rune/mesh";
import { apply4, type Matrix4, objectMatrix } from "@rune/motion";
import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useStore } from "zustand";
import { round } from "../geometry.ts";
import { drag } from "../gesture.ts";
import { sceneOf, toSceneTime } from "../scene/bind.ts";
import { freeView, hold } from "../scene/look.ts";
import { turnOrbit } from "../scene/orbit.ts";
import type { SceneStage } from "../scene/SceneOverlay.tsx";
import {
  add,
  alongAxis,
  column,
  intoSpace,
  onPlane,
  type Ray,
  rayAt,
  type SceneSight,
  sightOf,
  sizeAt,
  toComp,
  turnBetween,
  unit,
} from "../scene/view.ts";
import { firstStep, meshKey, runCommand } from "./commands.ts";
import { drawMesh, framed, intoMesh, type Projected, project, under, withPick } from "./sight.ts";
import { beginStep, current, type Gesture, meshState, pick, targetOf } from "./state.ts";
import { STEP_NAMES, type Step } from "./steps.ts";

/** The mesh being edited over the stage: its points, edges and faces, and what drags do to them. */

const AXES = ["x", "y", "z"] as const;
const ARM = 72;

interface View {
  mesh: Mesh;
  picked: Picked;
  world: Matrix4;
  sight: SceneSight;
  projected: Projected;
}

export function MeshStage({
  stage,
  screen,
  width,
  height,
}: {
  stage: SceneStage;
  /** Composition pixels to pixels of the stage. */
  screen(p: Vec2): Vec2;
  width: number;
  height: number;
}) {
  const { session, model, layer } = stage;
  const state = useStore(meshState(session));
  const canvas = useRef<HTMLCanvasElement>(null);
  const hover = useRef(-1);
  const [box, setBox] = useState<[Vec2, Vec2] | null>(null);
  const [, redraw] = useState(0);

  const view = ((): View | null => {
    const now = current(session);
    const sight = sightOf(model.frame(layer.id));
    const scene = sceneOf(model.comp.layers[layer.id]) ?? sceneOf(layer);
    const object = scene?.objects[session.view.getState().meshEdit ?? ""];
    if (!now || !sight || !scene || !object) return null;
    const world = objectMatrix(scene, object, toSceneTime(layer, model.time));
    const projected = project(now.mesh, world, sight, screen);
    return projected && { ...now, world, sight, projected };
  })();
  const latest = useRef(view);
  latest.current = view;

  const paint = () => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    const now = latest.current;
    if (!el || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (!now) return;
    const css = getComputedStyle(el);
    const colour = (name: string) => css.getPropertyValue(name).trim();
    const { tool, options } = meshState(session).getState();
    drawMesh(
      ctx,
      now.projected,
      now.picked,
      {
        line: colour("--mesh-line"),
        accent: colour("--mesh-pick"),
        seam: colour("--mesh-seam"),
        sharp: colour("--mesh-sharp"),
      },
      {
        hover: tool === "loop" ? -1 : hover.current,
        ring: tool === "loop" ? ringLines(now, hover.current, options.count) : [],
      },
    );
  };
  // Drawn after every render: the camera, the time, the zoom and the mesh all move it.
  useLayoutEffect(paint);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !meshKey(session, e)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [session]);

  const place = (e: { clientX: number; clientY: number }): Vec2 => {
    const r = canvas.current?.getBoundingClientRect();
    return [e.clientX - (r?.left ?? 0), e.clientY - (r?.top ?? 0)];
  };
  const target = (e: ReactPointerEvent, now: View): number => {
    const { tool, through } = meshState(session).getState();
    const ray = rayAt(now.sight, stage.pointer(e));
    const mode = tool === "loop" ? "edge" : now.picked.mode;
    return under(
      now.projected,
      mode,
      place(e),
      ray && intoMesh(now.world, ray),
      through,
      e.pointerType === "touch" ? 22 : undefined,
    );
  };

  const onMove = (e: ReactPointerEvent) => {
    const now = latest.current;
    if (!now || e.buttons || state.shown) return;
    const id = target(e, now);
    if (id === hover.current) return;
    hover.current = id;
    paint();
  };

  /** Runs one step from press to release. */
  const run = (
    e: ReactPointerEvent,
    first: Step,
    move: (ray: Ray, ev: PointerEvent, dx: number, dy: number) => Step | null,
    onClick?: (gesture: Gesture) => void,
  ) => {
    const now = latest.current;
    if (!now) return;
    e.preventDefault();
    e.stopPropagation();
    const gesture = beginStep(session, STEP_NAMES[first.kind]);
    if (!gesture) return;
    hover.current = -1;
    drag(e, {
      move(ev, dx, dy) {
        const ray = rayAt(now.sight, stage.pointer(ev));
        const step = ray && move(ray, ev, dx, dy);
        if (!step) return;
        gesture.show(step);
        session.view
          .getState()
          .set({ live: { text: told(step), at: place(ev), handle: step.kind } });
      },
      end(moved) {
        session.view.getState().set({ live: null });
        if (moved || !onClick) gesture.end();
        else onClick(gesture);
      },
      cancel() {
        session.view.getState().set({ live: null });
        gesture.cancel();
      },
    });
  };

  const onPointerDown = (e: ReactPointerEvent) => {
    const now = latest.current;
    // Walking around the scene stays what it is outside.
    if (!now || e.button !== 0 || e.altKey) return;
    e.stopPropagation();
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur();
    const { tool, through, picked: before } = meshState(session).getState();
    const id = target(e, now);
    if (tool === "loop" && id >= 0) {
      cutLoop(e, now, id);
      return;
    }
    const view = id < 0 && e.pointerType === "touch" ? freeView(session) : null;
    if (view) {
      // Where nothing is, a finger turns the view.
      hold();
      drag(e, {
        move: (_, dx, dy) => session.view.getState().set({ orbit: turnOrbit(view, dx, dy) }),
        end: (moved) => moved || e.shiftKey || runCommand(session, "none"),
        cancel: () => session.view.getState().set({ orbit: view }),
      });
      return;
    }
    if (id < 0 || tool === "loop") {
      const from = place(e);
      let to = from;
      const busy = (on: boolean) => meshState(session).setState({ busy: on });
      busy(true);
      drag(e, {
        move(ev) {
          to = place(ev);
          setBox([from, to]);
        },
        end(moved) {
          busy(false);
          setBox(null);
          if (moved) {
            const ids = framed(now.projected, now.picked.mode, from, to, through);
            const kept = e.shiftKey ? now.picked.ids : [];
            pick(session, { mode: now.picked.mode, ids: [...new Set([...kept, ...ids])] });
          }
          if (!moved && !e.shiftKey) runCommand(session, "none");
        },
        cancel: () => {
          busy(false);
          setBox(null);
        },
      });
      return;
    }
    if (e.detail === 2 && now.picked.mode !== "face") {
      runCommand(session, now.picked.mode === "edge" ? "line" : "connected");
      return;
    }
    if (e.detail === 2) {
      runCommand(session, "connected");
      return;
    }
    const on = now.picked.ids.includes(id);
    if (e.shiftKey) {
      pick(session, withPick(now.picked, id, true));
      return;
    }
    if (!on) pick(session, { mode: now.picked.mode, ids: [id] });
    const chosen = on ? now.picked : { mode: now.picked.mode, ids: [id] };
    // A click on one of several picks it alone, once it is clear that nothing is dragged.
    const alone = (gesture: Gesture) => {
      gesture.cancel();
      if (on && before.ids.length > 1) pick(session, { mode: before.mode, ids: [id] });
    };
    dragTool(e, now, chosen, alone);
  };

  const dragTool = (
    e: ReactPointerEvent,
    now: View,
    chosen: Picked,
    onClick: (g: Gesture) => void,
  ) => {
    const { tool } = meshState(session).getState();
    const first = firstStep(session, tool);
    if (!first) return;
    const { world, sight, mesh } = now;
    const origin = apply4(world, middleOf(mesh, chosen));
    // Object units per pixel of the stage, at what is dragged.
    const scale = Math.hypot(...column(world, 0)) || 1;
    const perPixel = 1 / Math.max(1e-9, sizeAt(sight, origin) * zoomOf(screen) * scale);
    if (first.kind === "extrude") {
      const way = direction(mesh, chosen);
      const axis = world && intoWorld(world, way);
      const start = rayAt(sight, stage.pointer(e));
      const from = start && alongAxis(start, origin, axis);
      const tip = toComp(sight, add(origin, axis));
      const root = toComp(sight, origin);
      const flat =
        !tip || !root || Math.hypot(tip[0] - root[0], tip[1] - root[1]) * perPixel < 0.15;
      run(
        e,
        first,
        (ray, ev, _, dy) => {
          const to = flat || from === null ? null : alongAxis(ray, origin, axis);
          const raw = to === null || from === null ? -dy * perPixel : to - from;
          return { ...first, distance: snap(raw, perPixel, ev.shiftKey) };
        },
        onClick,
      );
    } else if (first.kind === "inset" || first.kind === "bevel") {
      run(
        e,
        first,
        (_, ev, dx, dy) => {
          const by = snap(Math.max(0, dx - dy) * perPixel, perPixel, ev.shiftKey);
          return first.kind === "inset" ? { ...first, amount: by } : { ...first, width: by };
        },
        onClick,
      );
    } else if (first.kind === "turn") {
      const facing = column(sight.frame.camera.matrix, 2);
      turnAround(e, now, chosen, facing, onClick);
    } else if (first.kind === "scale") {
      run(
        e,
        first,
        (_, __, dx) => {
          const k = round(Math.exp(dx / 150), 4);
          return { ...first, by: [k, k, k] };
        },
        onClick,
      );
    } else if (first.kind === "move") {
      const facing = column(sight.frame.camera.matrix, 2);
      const start = rayAt(sight, stage.pointer(e));
      const from = start && onPlane(start, origin, facing);
      if (!from) return;
      run(
        e,
        first,
        (ray, ev) => {
          const to = onPlane(ray, origin, facing);
          const by = to && intoSpace(world, add(to, from, -1));
          if (!by) return null;
          const step = by.map((v) => snap(v, perPixel, false)) as Vec3;
          if (ev.shiftKey) {
            const most = step.reduce((b, v, i) => (Math.abs(v) > Math.abs(step[b]!) ? i : b), 0);
            return { ...first, by: step.map((v, i) => (i === most ? v : 0)) as Vec3 };
          }
          return { ...first, by: step };
        },
        onClick,
      );
    }
  };

  /** Turns around an axis of the scene; the step says it in the mesh's own axes. */
  const turnAround = (
    e: ReactPointerEvent,
    { world, sight, mesh }: View,
    chosen: Picked,
    axis: Vec3,
    onClick?: (g: Gesture) => void,
  ) => {
    const first = firstStep(session, "turn");
    const origin = apply4(world, middleOf(mesh, chosen));
    const start = rayAt(sight, stage.pointer(e));
    if (first?.kind !== "turn" || !start) return;
    let last = start;
    let total = 0;
    const own = unit(intoSpace(world, axis) ?? [0, 0, 1]);
    const k = own.findIndex((v) => Math.abs(v) > 0.9999);
    run(
      e,
      first,
      (ray, ev, dx) => {
        const by = turnBetween(last, ray, origin, axis);
        total = by === null ? dx / 2 : total + by;
        last = ray;
        const angle = ev.shiftKey ? Math.round(total / 15) * 15 : round(total, 2);
        if (k >= 0) {
          return { ...first, by: [0, 0, 0].with(k, angle * Math.sign(own[k]!)) as Vec3 };
        }
        return { ...first, by: eulerOf(own, angle) };
      },
      onClick,
    );
  };

  const cutLoop = (e: ReactPointerEvent, now: View, edge: number) => {
    const { mesh, projected } = now;
    const [a, b] = rungEnds(mesh, edge);
    const p = (i: number): Vec2 => [projected.at[i * 2]!, projected.at[i * 2 + 1]!];
    const [from, to] = [p(a), p(b)];
    const way: Vec2 = [to[0] - from[0], to[1] - from[1]];
    const size = way[0] ** 2 + way[1] ** 2 || 1;
    const first: Step = {
      kind: "loop",
      edge,
      count: meshState(session).getState().options.count,
      slide: 0,
    };
    run(
      e,
      first,
      (_, ev) => {
        const [x, y] = place(ev);
        const t = ((x - from[0]) * way[0] + (y - from[1]) * way[1]) / size;
        const slide = Math.min(1, Math.max(-1, t * 2 - 1));
        return { ...first, slide: ev.shiftKey ? Math.round(slide * 10) / 10 : round(slide, 3) };
      },
      (gesture) => {
        gesture.show(first);
        gesture.end();
      },
    );
  };

  /** Out of the picked faces, to be pulled. */
  const arrow = (now: View) => {
    const { mesh, picked, world, sight } = now;
    const origin = apply4(world, middleOf(mesh, picked));
    const root = toComp(sight, origin);
    const size = sizeAt(sight, origin) * zoomOf(screen);
    if (!root || !(size > 0)) return null;
    const axis = unit(intoWorld(world, direction(mesh, picked)));
    const point = toComp(sight, add(origin, axis, ARM / size));
    const from = screen(root);
    const to = point ? screen(point) : from;
    const long = Math.hypot(to[0] - from[0], to[1] - from[1]);
    // Pointing at the viewer it would be a dot, so it goes up, as the drag then does.
    const [ux, uy] = long < 14 ? [0, -1] : [(to[0] - from[0]) / long, (to[1] - from[1]) / long];
    const end: Vec2 = long < 14 ? [from[0], from[1] - ARM / 2] : to;
    const line = `M${from.join(" ")}L${end.join(" ")}`;
    return (
      <g data-axis="out">
        <path d={line} />
        <path
          className="ov-tip"
          d={`M${end[0] + ux * 14} ${end[1] + uy * 14}L${end[0] - uy * 7} ${end[1] + ux * 7}L${end[0] + uy * 7} ${end[1] - ux * 7}Z`}
        />
        <path
          d={`${line}L${end[0] + ux * 14} ${end[1] + uy * 14}`}
          className="ov-reach"
          data-testid="mesh-extrude"
          onPointerDown={(e) => {
            if (e.button === 0 && !e.altKey) dragTool(e, now, picked, (g) => g.cancel());
          }}
        />
      </g>
    );
  };

  const handles = () => {
    if (!view?.picked.ids.length || !targetOf(session)) return null;
    const { tool } = state;
    if (tool === "extrude") return arrow(view);
    if (tool !== "move" && tool !== "turn" && tool !== "scale") return null;
    const { mesh, picked, world, sight } = view;
    const middle = middleOf(mesh, picked);
    const origin = apply4(world, middle);
    const at = toComp(sight, origin);
    const size = sizeAt(sight, origin) * zoomOf(screen);
    if (!at || !(size > 0)) return null;
    const centre = screen(at);
    return AXES.map((name, i) => {
      const axis = unit(column(world, i));
      const long = Math.hypot(...column(world, i)) || 1;
      const point = toComp(sight, add(origin, axis, ARM / size));
      const end = point && screen(point);
      if (!end || Math.hypot(end[0] - centre[0], end[1] - centre[1]) < 10) return null;
      const line = `M${centre.join(" ")}L${end.join(" ")}`;
      const down = (e: ReactPointerEvent) => {
        if (e.button !== 0 || e.altKey) return;
        if (tool === "turn") {
          turnAround(e, view, picked, axis);
          return;
        }
        const first = firstStep(session, tool);
        const start = rayAt(sight, stage.pointer(e));
        const from = start && alongAxis(start, origin, axis);
        if (from === null || !first) return;
        run(e, first, (ray) => {
          const to = alongAxis(ray, origin, axis);
          if (to === null) return null;
          if (first.kind === "move") {
            const by = snap((to - from) / long, 1 / (size * long), false);
            return { ...first, by: ([0, 0, 0] as Vec3).with(i, by) as Vec3 };
          }
          if (first.kind !== "scale" || !from) return null;
          return { ...first, by: ([1, 1, 1] as Vec3).with(i, round(to / from, 4)) as Vec3 };
        });
      };
      return (
        <g key={name} data-axis={name}>
          <path d={line} />
          {tool === "turn" ? (
            <circle className="ov-tip" cx={end[0]} cy={end[1]} r={5} />
          ) : (
            <rect className="ov-tip" x={end[0] - 4.5} y={end[1] - 4.5} width={9} height={9} />
          )}
          <path d={line} className="ov-reach" data-testid={`mesh-${name}`} onPointerDown={down} />
        </g>
      );
    });
  };

  const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  return (
    <>
      {/* Pointer editing; every step has its numbers in the inspector, and keys pick as well. */}
      <canvas
        ref={canvas}
        className="mesh-stage"
        data-testid="mesh-stage"
        role="img"
        aria-label="Mesh"
        width={Math.round(width * dpr)}
        height={Math.round(height * dpr)}
        data-tool={state.tool}
        onPointerDown={onPointerDown}
        onPointerMove={onMove}
        onPointerLeave={() => {
          hover.current = -1;
          redraw((n) => n + 1);
        }}
      />
      <svg className="comp-overlay" aria-hidden="true">
        <g className="ov-gizmo">{state.shown ? null : handles()}</g>
        {box ? (
          <rect
            className="mesh-frame"
            x={Math.min(box[0][0], box[1][0])}
            y={Math.min(box[0][1], box[1][1])}
            width={Math.abs(box[0][0] - box[1][0])}
            height={Math.abs(box[0][1] - box[1][1])}
          />
        ) : null}
      </svg>
    </>
  );
}

const zoomOf = (screen: (p: Vec2) => Vec2) => {
  const [a, b] = [screen([0, 0]), screen([1, 0])];
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
};

/** The number a step is about, for beside the pointer. */
function told(step: Step): string {
  const n = (v: number) => String(round(v, Math.abs(v) < 10 ? 2 : 1)).replace("-", "−");
  const each = (by: Vec3, none: number, unit = "") =>
    by.flatMap((v, i) => (v === none ? [] : `${"XYZ"[i]} ${n(v)}${unit}`)).join("  ") || n(none);
  switch (step.kind) {
    case "move":
      return each(step.by, 0);
    case "turn":
      return each(step.by, 0, "°");
    case "scale":
      return step.by.every((v) => v === step.by[0])
        ? `${Math.round(step.by[0] * 100)} %`
        : each(step.by.map((v) => v * 100) as Vec3, 100, " %");
    case "extrude":
      return n(step.distance);
    case "inset":
      return n(step.amount);
    case "bevel":
      return n(step.width);
    case "loop":
      return `${Math.round((step.slide + 1) * 50)} %`;
    default:
      return "";
  }
}

/** Round numbers as fine as a pixel shows; coarser with Shift. */
function snap(value: number, perPixel: number, coarse: boolean): number {
  const step = 10 ** Math.floor(Math.log10(Math.max(perPixel, 1e-6))) * (coarse ? 50 : 1);
  return round(Math.round(value / step) * step, 6) || 0;
}

const intoWorld = (m: Matrix4, v: Vec3): Vec3 =>
  add(add(add([0, 0, 0], column(m, 0), v[0]), column(m, 1), v[1]), column(m, 2), v[2]);

/** Where the picked faces look on the whole. */
function direction(mesh: Mesh, picked: Picked): Vec3 {
  let sum: Vec3 = [0, 0, 0];
  const faces = facesOf(mesh, picked);
  const near = faces.length
    ? faces
    : picked.ids.flatMap((i) =>
        picked.mode === "edge" ? [mesh.faceOf[i]!] : mesh.around(i).map((h) => mesh.faceOf[h]!),
      );
  for (const f of near) sum = add(sum, faceNormal(mesh, f));
  return Math.hypot(...sum) > 1e-6
    ? unit(sum)
    : near.length
      ? faceNormal(mesh, near[0]!)
      : [0, 1, 0];
}

/** A turn around any axis as turns around x, y and z in that order. */
function eulerOf([x, y, z]: Vec3, degrees: number): Vec3 {
  const a = (degrees * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const t = 1 - c;
  const m20 = t * x * z - s * y;
  const deg = 180 / Math.PI;
  const by = Math.asin(Math.min(1, Math.max(-1, -m20)));
  return [
    round(Math.atan2(t * y * z + s * x, t * z * z + c) * deg, 3),
    round(by * deg, 3),
    round(Math.atan2(t * x * y + s * z, t * x * x + c) * deg, 3),
  ];
}

/** Where a loop cut would go. */
function ringLines({ mesh, projected }: View, edge: number, count: number): [Vec2, Vec2][] {
  if (edge < 0 || edge >= mesh.cornerCount) return [];
  const { rungs, closed } = edgeRing(mesh, edge);
  if (rungs.length < 2) return [];
  const out: [Vec2, Vec2][] = [];
  for (let c = 1; c <= count; c++) {
    const t = c / (count + 1);
    const spots = rungs.map((r): Vec2 => {
      const [a, b] = rungEnds(mesh, r);
      const { at } = projected;
      return [
        at[a * 2]! + (at[b * 2]! - at[a * 2]!) * t,
        at[a * 2 + 1]! + (at[b * 2 + 1]! - at[a * 2 + 1]!) * t,
      ];
    });
    spots.forEach((p, i) => {
      const q = spots[i + 1] ?? (closed ? spots[0] : undefined);
      if (q) out.push([p, q]);
    });
  }
  return out;
}
