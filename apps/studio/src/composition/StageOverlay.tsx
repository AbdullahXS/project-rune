import type { BezierPath, LayerOf, RuneDocument, Vec2 } from "@rune/document";
import {
  apply,
  invert,
  keyAt,
  parentMatrix,
  pathBetween,
  pathData,
  positionAt,
  setKey,
} from "@rune/motion";
import type { Renderer } from "@rune/render";
import type { PointerEvent as ReactPointerEvent } from "react";
import { EffectPoints } from "./EffectPoints.tsx";
import { setOp, writeValue } from "./edits.ts";
import { TrackPoint } from "./film/TrackPoint.tsx";
import {
  aabb,
  type Box,
  corners,
  round,
  roundVec,
  scaleTo,
  snapMove,
  splitSegment,
  toggleSmooth,
  toParent,
  turned,
} from "./geometry.ts";
import { drag } from "./gesture.ts";
import { animOf, propAt, TRANSFORM_PATHS, valueAt } from "./properties.ts";
import { SceneOverlay } from "./scene/SceneOverlay.tsx";
import type { Session } from "./session.ts";
import type { Placed, StageModel } from "./stage-model.ts";
import type { PropRef } from "./view-store.ts";

/** Outlines, handles, motion path and path points, drawn over the stage in screen pixels. */

export interface Screen {
  zoom: number;
  origin: Vec2;
}

export const toScreen = (s: Screen, [x, y]: Vec2): Vec2 => [
  s.origin[0] + x * s.zoom,
  s.origin[1] + y * s.zoom,
];

export interface Guide {
  axis: "x" | "y";
  at: number;
}

interface Props {
  session: Session;
  model: StageModel;
  doc: RuneDocument;
  screen: Screen;
  selected: readonly string[];
  pathEdit: PropRef | null;
  point: number | null;
  /** Comp point under a pointer event. */
  pointer(e: { clientX: number; clientY: number }): Vec2;
  onGuides(guides: Guide[]): void;
  /** The renderer, for measuring objects of a 3D scene. */
  probe: Pick<Renderer, "pick" | "boxOf" | "meet"> | null;
  /** The 3D layer being worked on, and whether it is seen freely instead of through its camera. */
  scene: LayerOf<"scene"> | null;
  free: boolean;
}

const points = (list: readonly Vec2[]) => list.map((p) => p.join(",")).join(" ");
const HANDLES = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
] as const;
const CURSORS = ["nwse", "ns", "nesw", "ew"];

/** Handle positions on screen, never closer than a finger can tell apart. */
function handleFrame(quad: readonly Vec2[], rotation: number) {
  const [a, b, c, d] = quad as [Vec2, Vec2, Vec2, Vec2];
  const centre: Vec2 = [(a[0] + b[0] + c[0] + d[0]) / 4, (a[1] + b[1] + c[1] + d[1]) / 4];
  const r = (rotation * Math.PI) / 180;
  const axis = (from: Vec2, to: Vec2, spare: Vec2) => {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const unit: Vec2 =
      length > 0.01 ? [(to[0] - from[0]) / length, (to[1] - from[1]) / length] : spare;
    return { unit, half: Math.max(length, 28) / 2 };
  };
  const u = axis(a, b, [Math.cos(r), Math.sin(r)]);
  const v = axis(a, d, [-Math.sin(r), Math.cos(r)]);
  const at = (i: number, j: number): Vec2 => [
    centre[0] + u.unit[0] * u.half * i + v.unit[0] * v.half * j,
    centre[1] + u.unit[1] * u.half * i + v.unit[1] * v.half * j,
  ];
  return { at, up: [-v.unit[0], -v.unit[1]] as Vec2 };
}

export function StageOverlay(props: Props) {
  const { session, model, doc, screen, selected, pathEdit, point, pointer, onGuides } = props;
  const { comp, time } = model;
  const view = session.view.getState();
  const at = (p: Vec2) => toScreen(screen, p);

  const shown = comp.layers[selected.at(-1) ?? ""];
  // A scene is worked on from the inside: its frame has no handles, and none is seen from outside it.
  const placed = selected.flatMap(
    (id) => (props.free && id === props.scene?.id ? undefined : model.place(id)) ?? [],
  );
  const primary = model.place(selected.at(-1) ?? "");
  const inScene = shown?.type === "scene";
  const editable =
    primary && !inScene && !primary.layer.locked && primary.layer.type !== "adjustment" && !pathEdit
      ? primary
      : null;

  /** Runs a drag that rewrites operations from the start state on every move. */
  const gesture = (
    e: ReactPointerEvent,
    label: string,
    move: (ev: PointerEvent, delta: Vec2) => Parameters<typeof session.run>[0],
    onClick?: () => void,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    view.play(false);
    const from = pointer(e);
    const open = session.begin(label);
    drag(e, {
      move(ev) {
        const to = pointer(ev);
        open.update(move(ev, [to[0] - from[0], to[1] - from[1]]));
      },
      end(moved) {
        onGuides([]);
        if (moved) open.commit();
        else {
          open.cancel();
          onClick?.();
        }
      },
      cancel() {
        onGuides([]);
        open.cancel();
      },
    });
  };

  const value = <T,>(p: Placed, path: string) =>
    valueAt(doc, propAt(p.layer, path) as NonNullable<ReturnType<typeof propAt>>, time) as T;

  const startOf = (p: Placed) => ({
    anchor: value<Vec2>(p, TRANSFORM_PATHS.anchor),
    position: value<Vec2>(p, TRANSFORM_PATHS.position),
    scale: value<Vec2>(p, TRANSFORM_PATHS.scale),
    rotation: value<number>(p, TRANSFORM_PATHS.rotation),
  });

  const write = (p: Placed, path: string, v: unknown) =>
    writeValue(session.comp(), { layerId: p.layer.id, path }, time, v);

  const onScale = (e: ReactPointerEvent, p: Placed, i: number, j: number, shown: Vec2) => {
    const start = startOf(p);
    const parent = parentMatrix(comp, p.layer, time);
    const { box } = p;
    const handle: Vec2 = [box.x + (box.width * (i + 1)) / 2, box.y + (box.height * (j + 1)) / 2];
    // The drawn handle may stand off the real corner; keep that distance while dragging.
    const real = apply(p.matrix, handle);
    const grabbed = pointer(e);
    const drawn: Vec2 = [
      (shown[0] - screen.origin[0]) / screen.zoom,
      (shown[1] - screen.origin[1]) / screen.zoom,
    ];
    const off: Vec2 = [drawn[0] - real[0], drawn[1] - real[1]];
    gesture(e, "Scale", (ev, delta) => {
      const to: Vec2 = [grabbed[0] + delta[0] - off[0], grabbed[1] + delta[1] - off[1]];
      const next = scaleTo(start, parent, handle, to, {
        uniform: ev.shiftKey,
        ...(!ev.shiftKey && j === 0 && { axis: "x" as const }),
        ...(!ev.shiftKey && i === 0 && { axis: "y" as const }),
      });
      return next ? write(p, TRANSFORM_PATHS.scale, next) : [];
    });
  };

  const onRotate = (e: ReactPointerEvent, p: Placed) => {
    const start = startOf(p);
    const parent = parentMatrix(comp, p.layer, time);
    const centre = apply(parent, start.position);
    const mirrored = parent[0] * parent[3] - parent[1] * parent[2] < 0 ? -1 : 1;
    let last = pointer(e);
    let total = 0;
    gesture(e, "Rotate", (ev) => {
      const to = pointer(ev);
      total += turned(centre, last, to) * mirrored;
      last = to;
      const raw = start.rotation + total;
      const next = ev.shiftKey ? Math.round(raw / 15) * 15 : round(raw, 2);
      return write(p, TRANSFORM_PATHS.rotation, next);
    });
  };

  /** Pulls a smooth bend out of a position key. */
  const bendKey = (e: ReactPointerEvent, p: Placed, t: number) => {
    const parent = parentMatrix(comp, p.layer, time);
    const anim = p.layer.transform.position;
    gesture(e, "Bend motion path", (_, delta) => {
      const key = keyAt(anim, t);
      const d = toParent(parent, delta);
      if (!key || !d) return [];
      const bent = { pathOut: roundVec(d), pathIn: roundVec([-d[0], -d[1]]) };
      return [setOp(comp, p.layer.id, TRANSFORM_PATHS.position, setKey(anim, key.t, key.v, bent))];
    });
  };

  const onAnchor = (e: ReactPointerEvent, p: Placed) => {
    // On a position key the anchor lies over that key, so Alt bends the path from here too.
    const { position } = p.layer.transform;
    if (e.altKey && (position.keys?.length ?? 0) > 1 && keyAt(position, time)) {
      bendKey(e, p, time);
      return;
    }
    const start = startOf(p);
    const parent = parentMatrix(comp, p.layer, time);
    const back = invert(p.matrix);
    if (!back) return;
    const origin = apply(p.matrix, start.anchor);
    const { box } = p;
    const snaps = [0, 0.5, 1].flatMap((i) =>
      [0, 0.5, 1].map(
        (j) => apply(p.matrix, [box.x + box.width * i, box.y + box.height * j]) as Vec2,
      ),
    );
    gesture(e, "Move anchor", (ev, delta) => {
      let to: Vec2 = [origin[0] + delta[0], origin[1] + delta[1]];
      if (!ev.ctrlKey) {
        to = snaps.find((s) => Math.hypot(s[0] - to[0], s[1] - to[1]) * screen.zoom < 7) ?? to;
      }
      const shift = toParent(parent, [to[0] - origin[0], to[1] - origin[1]]);
      if (!shift) return [];
      // The anchor moves and the position follows, so the picture stays where it is.
      return [
        ...write(p, TRANSFORM_PATHS.anchor, roundVec(apply(back, to))),
        ...write(
          p,
          TRANSFORM_PATHS.position,
          roundVec([start.position[0] + shift[0], start.position[1] + shift[1]]),
        ),
      ];
    });
  };

  // ── motion path ─────────────────────────────────────────────────────────────
  const motionPath = () => {
    if (!primary || pathEdit || inScene) return null;
    const anim = primary.layer.transform.position;
    const keys = anim.keys ?? [];
    if (keys.length < 2) return null;
    const parent = parentMatrix(comp, primary.layer, time);
    const map = (p: Vec2) => at(apply(parent, p));
    const ref = { layerId: primary.layer.id, path: TRANSFORM_PATHS.position };
    const locked = primary.layer.locked;
    let d = "";
    keys.forEach((key, i) => {
      const next = keys[i + 1];
      if (i === 0) d += `M${map(key.v).join(" ")}`;
      if (!next) return;
      const curve = pathBetween(key, next);
      d +=
        curve && !key.hold
          ? `C${curve
              .slice(1)
              .map((p) => map(p).join(" "))
              .join(" ")}`
          : `L${map(next.v).join(" ")}`;
    });
    // One dot per frame shows the speed; a very long move keeps every few.
    const first = (keys[0] as { t: number }).t;
    const last = (keys.at(-1) as { t: number }).t;
    const count = Math.round((last - first) * comp.fps);
    const stride = Math.max(1, Math.ceil(count / 240));
    const dots: Vec2[] = [];
    for (let f = 0; f <= count; f += stride) {
      dots.push(map(positionAt(anim, first + f / comp.fps)));
    }
    const change = (t: number, extra: { v?: Vec2; pathOut?: Vec2; pathIn?: Vec2 }) => {
      const key = keyAt(anim, t);
      if (!key) return [];
      const { v = key.v, ...rest } = extra;
      return [setOp(session.comp(), primary.layer.id, ref.path, setKey(anim, t, v, rest))];
    };
    const onKey = (e: ReactPointerEvent, key: (typeof keys)[number]) => {
      if (locked) return;
      view.selectKeys([{ ...ref, t: key.t }], e.shiftKey);
      if (e.altKey) return bendKey(e, primary, key.t);
      gesture(e, "Move keyframe", (_, delta) => {
        const d2 = toParent(parent, delta);
        return d2 ? change(key.t, { v: roundVec([key.v[0] + d2[0], key.v[1] + d2[1]]) }) : [];
      });
    };
    const onTangent = (e: ReactPointerEvent, key: (typeof keys)[number], side: "in" | "out") => {
      const own = (side === "out" ? key.pathOut : key.pathIn) ?? [0, 0];
      const other = side === "out" ? key.pathIn : key.pathOut;
      gesture(e, "Bend motion path", (ev, delta) => {
        const d2 = toParent(parent, delta);
        if (!d2) return [];
        const next = roundVec([own[0] + d2[0], own[1] + d2[1]]);
        const length = Math.hypot(...next);
        const keep = other ? Math.hypot(...other) : 0;
        // The far handle stays in line unless Alt breaks them apart.
        const mirrored: Vec2 | undefined =
          other && !ev.altKey && length > 0
            ? roundVec([(-next[0] / length) * keep, (-next[1] / length) * keep])
            : undefined;
        return change(
          key.t,
          side === "out"
            ? { pathOut: next, ...(mirrored && { pathIn: mirrored }) }
            : { pathIn: next, ...(mirrored && { pathOut: mirrored }) },
        );
      });
    };
    return (
      <g className="ov-path">
        <path d={d} className="ov-motion" />
        {dots.map((p, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: dots are positions in time order
          <circle key={i} cx={p[0]} cy={p[1]} r={1.25} className="ov-dot" />
        ))}
        {keys.map((key, i) => {
          const p = map(key.v);
          const picked = view.keys.some(
            (k) => k.layerId === ref.layerId && k.path === ref.path && Math.abs(k.t - key.t) < 1e-4,
          );
          return (
            <g key={key.t}>
              {(["in", "out"] as const).map((side) => {
                const t = side === "out" ? key.pathOut : key.pathIn;
                if (!t || (side === "out" ? i === keys.length - 1 : i === 0)) return null;
                const end = map([key.v[0] + t[0], key.v[1] + t[1]]);
                return (
                  <g key={side}>
                    <line x1={p[0]} y1={p[1]} x2={end[0]} y2={end[1]} className="ov-tangent" />
                    <circle
                      cx={end[0]}
                      cy={end[1]}
                      r={3.5}
                      className="ov-knob"
                      data-testid={`tangent-${side}-${i}`}
                      onPointerDown={(e) => onTangent(e, key, side)}
                    />
                  </g>
                );
              })}
              <rect
                x={p[0] - 3.5}
                y={p[1] - 3.5}
                width={7}
                height={7}
                className="ov-key"
                data-picked={picked || undefined}
                data-testid={`path-key-${i}`}
                onPointerDown={(e) => onKey(e, key)}
              />
            </g>
          );
        })}
      </g>
    );
  };

  // ── mask and shape path points ──────────────────────────────────────────────
  const pathPoints = () => {
    if (!pathEdit) return null;
    const p = model.place(pathEdit.layerId);
    const prop = p && propAt(p.layer, pathEdit.path);
    if (!p || !prop) return null;
    const path = valueAt(doc, prop, time) as BezierPath;
    const back = invert(p.matrix);
    const map = (v: Vec2) => at(apply(p.matrix, v));
    const plus = (a: Vec2, b: Vec2): Vec2 => [a[0] + b[0], a[1] + b[1]];
    const outline: BezierPath = {
      closed: path.closed,
      points: path.points.map((q) => {
        const s = map(q.p);
        const rel = (d: Vec2): Vec2 => {
          const to = map(plus(q.p, d));
          return [to[0] - s[0], to[1] - s[1]];
        };
        return { p: s, ...(q.i && { i: rel(q.i) }), ...(q.o && { o: rel(q.o) }) };
      }),
    };
    const local = (delta: Vec2): Vec2 | null => toParent(p.matrix, delta);
    const writePath = (next: BezierPath) => writeValue(session.comp(), pathEdit, time, next);
    /** Changes to the number of points reach every key, so the shape keeps morphing cleanly. */
    const everyKey = (change: (path: BezierPath) => BezierPath) => {
      const anim = animOf(prop) as { v: BezierPath; keys?: { t: number; v: BezierPath }[] };
      const next = anim.keys
        ? { ...anim, keys: anim.keys.map((k) => ({ ...k, v: change(k.v) })) }
        : { v: change(anim.v) };
      return setOp(session.comp(), pathEdit.layerId, pathEdit.path, next);
    };
    const onVertex = (e: ReactPointerEvent, index: number) => {
      view.set({ point: index });
      if (e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        session.run([everyKey((v) => toggleSmooth(v, index))], "Convert point");
        return;
      }
      gesture(e, "Move point", (_, delta) => {
        const d = local(delta);
        if (!d) return [];
        return writePath({
          ...path,
          points: path.points.map((q, i) =>
            i === index ? { ...q, p: roundVec(plus(q.p, d)) } : q,
          ),
        });
      });
    };
    const onHandle = (e: ReactPointerEvent, index: number, side: "i" | "o") => {
      const q = path.points[index];
      if (!q) return;
      gesture(e, "Shape curve", (ev, delta) => {
        const d = local(delta);
        if (!d) return [];
        const next = roundVec(plus(q[side] ?? [0, 0], d));
        const otherSide = side === "i" ? "o" : "i";
        const other = q[otherSide];
        const length = Math.hypot(...next);
        const mirrored =
          other && !ev.altKey && length > 0
            ? roundVec([
                (-next[0] / length) * Math.hypot(...other),
                (-next[1] / length) * Math.hypot(...other),
              ])
            : other;
        return writePath({
          ...path,
          points: path.points.map((old, i) =>
            i === index
              ? { ...old, [side]: next, ...(mirrored && { [otherSide]: mirrored }) }
              : old,
          ),
        });
      });
    };
    const onOutline = (e: ReactPointerEvent) => {
      if (!back) return;
      e.preventDefault();
      e.stopPropagation();
      const [x, y] = apply(back, pointer(e));
      const segments = path.closed ? path.points.length : path.points.length - 1;
      let best = { d: Number.POSITIVE_INFINITY, index: 0, t: 0.5 };
      for (let i = 0; i < segments; i++) {
        const a = path.points[i] as BezierPath["points"][number];
        const b = path.points[(i + 1) % path.points.length] as BezierPath["points"][number];
        const c1 = plus(a.p, a.o ?? [0, 0]);
        const c2 = plus(b.p, b.i ?? [0, 0]);
        for (let step = 1; step < 40; step++) {
          const t = step / 40;
          const r = 1 - t;
          const px =
            r ** 3 * a.p[0] + 3 * r * r * t * c1[0] + 3 * r * t * t * c2[0] + t ** 3 * b.p[0];
          const py =
            r ** 3 * a.p[1] + 3 * r * r * t * c1[1] + 3 * r * t * t * c2[1] + t ** 3 * b.p[1];
          const d = Math.hypot(px - x, py - y);
          if (d < best.d) best = { d, index: i, t };
        }
      }
      session.run([everyKey((v) => splitSegment(v, best.index, best.t))], "Add point");
      view.set({ point: best.index + 1 });
    };
    return (
      <g className="ov-mask">
        <path d={pathData(outline)} className="ov-outline" />
        <path d={pathData(outline)} className="ov-hit" onPointerDown={onOutline} />
        {outline.points.map((q, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a point is its place in the path
          <g key={i}>
            {(["i", "o"] as const).map((side) => {
              const d = q[side];
              if (!d || point !== i) return null;
              const end = plus(q.p, d);
              return (
                <g key={side}>
                  <line x1={q.p[0]} y1={q.p[1]} x2={end[0]} y2={end[1]} className="ov-tangent" />
                  <circle
                    cx={end[0]}
                    cy={end[1]}
                    r={3.5}
                    className="ov-knob"
                    onPointerDown={(e) => onHandle(e, i, side)}
                  />
                </g>
              );
            })}
            <rect
              x={q.p[0] - 3.5}
              y={q.p[1] - 3.5}
              width={7}
              height={7}
              className="ov-key"
              data-picked={point === i || undefined}
              data-testid={`vertex-${i}`}
              onPointerDown={(e) => onVertex(e, i)}
            />
          </g>
        ))}
      </g>
    );
  };

  const box = () => {
    if (!editable) return null;
    const quad = corners(editable.box, editable.matrix).map(at);
    const rotation = startOf(editable).rotation;
    const frame = handleFrame(quad, rotation);
    const top = frame.at(0, -1);
    const knob: Vec2 = [top[0] + frame.up[0] * 22, top[1] + frame.up[1] * 22];
    const anchor = at(apply(editable.matrix, startOf(editable).anchor));
    return (
      <g>
        <line x1={top[0]} y1={top[1]} x2={knob[0]} y2={knob[1]} className="ov-outline" />
        <circle
          cx={knob[0]}
          cy={knob[1]}
          r={5}
          className="ov-handle ov-rotate"
          data-testid="handle-rotate"
          onPointerDown={(e) => onRotate(e, editable)}
        />
        {HANDLES.map(([i, j], n) => {
          const p = frame.at(i, j);
          const turn = Math.round((((rotation % 180) + 180) % 180) / 45);
          return (
            <rect
              key={`${i}:${j}`}
              x={p[0] - 4}
              y={p[1] - 4}
              width={8}
              height={8}
              rx={1.5}
              className="ov-handle"
              style={{ cursor: `${CURSORS[(n + turn) % 4]}-resize` }}
              data-testid={`handle-scale-${i}-${j}`}
              onPointerDown={(e) => onScale(e, editable, i, j, p)}
            />
          );
        })}
        <g
          className="ov-anchor"
          data-testid="handle-anchor"
          onPointerDown={(e) => onAnchor(e, editable)}
        >
          <circle cx={anchor[0]} cy={anchor[1]} r={8} className="ov-grab" />
          <circle cx={anchor[0]} cy={anchor[1]} r={3.5} />
          <path d={`M${anchor[0] - 7} ${anchor[1]}h14M${anchor[0]} ${anchor[1] - 7}v14`} />
        </g>
      </g>
    );
  };

  return (
    <g>
      {placed.map((p) => (
        <polygon
          key={p.layer.id}
          className="ov-outline"
          data-testid="selection-outline"
          points={points(corners(p.box, p.matrix).map(at))}
        />
      ))}
      {motionPath()}
      {pathPoints()}
      {box()}
      {props.scene && !pathEdit ? (
        <SceneOverlay
          stage={{ session, model, layer: props.scene, pointer, screen: at }}
          free={props.free}
          probe={props.probe}
          at={at}
          zoom={screen.zoom}
        />
      ) : null}
      <TrackPoint
        session={session}
        doc={doc}
        comp={comp}
        time={time}
        toScreen={at}
        pointer={pointer}
      />
      {shown && !pathEdit && !shown.locked ? (
        <EffectPoints
          session={session}
          doc={doc}
          comp={comp}
          layer={shown}
          time={time}
          toScreen={at}
          pointer={pointer}
        />
      ) : null}
    </g>
  );
}

/** Moves the picked layers from a press on one of them. */
export function moveDrag(
  e: ReactPointerEvent,
  session: Session,
  model: StageModel,
  doc: RuneDocument,
  zoom: number,
  pointer: Props["pointer"],
  onGuides: Props["onGuides"],
): void {
  const { comp, time } = model;
  const ids = session.view.getState().layers;
  const carried = (id: string): boolean => {
    let parent = comp.layers[id]?.parentId;
    while (parent) {
      if (ids.includes(parent)) return true;
      parent = comp.layers[parent]?.parentId;
    }
    return false;
  };
  const moving = ids.flatMap((id) => {
    const layer = comp.layers[id];
    if (!layer || layer.locked || layer.type === "adjustment" || carried(id)) return [];
    const position = valueAt(
      doc,
      propAt(layer, TRANSFORM_PATHS.position) as NonNullable<ReturnType<typeof propAt>>,
      time,
    ) as Vec2;
    return [{ layer, position, parent: parentMatrix(comp, layer, time) }];
  });
  if (moving.length === 0) return;
  const boxes = moving.flatMap((m) => {
    const p = model.place(m.layer.id);
    return p ? corners(p.box, p.matrix) : [apply(m.parent, m.position)];
  });
  const own = aabb(boxes);
  const targets: Box[] = [{ x: 0, y: 0, width: comp.width, height: comp.height }];
  for (const id of comp.layerOrder.slice(-60)) {
    if (ids.includes(id) || carried(id) || comp.layers[id]?.type === "adjustment") continue;
    const p = model.place(id);
    if (p) targets.push(aabb(corners(p.box, p.matrix)));
  }
  session.view.getState().play(false);
  const from = pointer(e);
  const open = session.begin("Move");
  drag(e, {
    move(ev) {
      const to = pointer(ev);
      let delta: Vec2 = [to[0] - from[0], to[1] - from[1]];
      if (ev.shiftKey) {
        delta = Math.abs(delta[0]) > Math.abs(delta[1]) ? [delta[0], 0] : [0, delta[1]];
      }
      if (!ev.ctrlKey && !ev.metaKey) {
        const snapped = snapMove(own, delta, targets, 6 / zoom);
        delta = snapped.delta;
        onGuides(snapped.guides);
      } else onGuides([]);
      open.update(
        moving.flatMap((m) => {
          const d = toParent(m.parent, delta);
          if (!d) return [];
          return writeValue(
            session.comp(),
            { layerId: m.layer.id, path: TRANSFORM_PATHS.position },
            time,
            roundVec([m.position[0] + d[0], m.position[1] + d[1]], 2),
          );
        }),
      );
    },
    end(moved) {
      onGuides([]);
      if (moved) open.commit();
      else open.cancel();
    },
    cancel() {
      onGuides([]);
      open.cancel();
    },
  });
}
