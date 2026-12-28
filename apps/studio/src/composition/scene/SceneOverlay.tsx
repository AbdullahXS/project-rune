import type { SceneObject, Vec2, Vec3 } from "@rune/document";
import { objectMatrix, position3At } from "@rune/motion";
import { propAt } from "../properties.ts";
import { sceneOf, toSceneTime } from "./bind.ts";
import { Handles } from "./Handles.tsx";
import {
  aimedAt,
  dragAim,
  dragObjects,
  locked,
  type Probe,
  type SceneStage,
  select,
} from "./moves.ts";
import { scenePath } from "./props.ts";
import {
  add,
  column,
  originOf,
  parentOf,
  type SceneSight,
  sightOf,
  sizeAt,
  toComp,
  unit,
} from "./view.ts";

/** Boxes, marks and handles of a scene's objects, drawn over the stage in screen pixels. */

export type { SceneStage } from "./moves.ts";

const line = (a: Vec2 | null, b: Vec2 | null) => a && b && `M${a.join(" ")}L${b.join(" ")}`;

/** The corners of an object's box on screen, each with the start of its three edges. */
export function cornerMarks(
  probe: Probe,
  sight: SceneSight,
  scene: NonNullable<ReturnType<typeof sceneOf>>,
  id: string,
  time: number,
  show: (p: Vec3) => Vec2 | null,
): string | null {
  const box = probe.boxOf(sight.frame, id);
  const o = scene.objects[id];
  if (!box || !o) return null;
  const m = objectMatrix(scene, o, time);
  const at = (t: Vec3) =>
    add(add(add(originOf(m), column(m, 0), t[0]), column(m, 1), t[1]), column(m, 2), t[2]);
  const { min, max } = box;
  const place = (i: number) => [0, 1, 2].map((k) => (i & (1 << k) ? max[k] : min[k])) as Vec3;
  const eye = originOf(sight.frame.camera.matrix);
  const depth = (i: number) => Math.hypot(...add(at(place(i)), eye, -1));
  const all = [0, 1, 2, 3, 4, 5, 6, 7];
  // The corner behind everything would stand in the middle of the object.
  const last = all.reduce((far, i) => (depth(i) > depth(far) ? i : far), 0);
  return all
    .filter((i) => i !== last)
    .flatMap((i) => {
      const corner = place(i);
      const from = show(at(corner));
      return [0, 1, 2].map((k) => {
        const long = (max[k] as number) - (min[k] as number);
        const by = i & (1 << k) ? -long * 0.22 : long * 0.22;
        const to = corner.with(k, (corner[k] as number) + by) as Vec3;
        return line(from, show(at(to))) ?? "";
      });
    })
    .join("");
}

export function SceneOverlay({
  stage,
  probe,
  at,
  zoom,
  free,
}: {
  stage: SceneStage;
  probe: Probe | null;
  /** Composition pixels to screen pixels. */
  at(p: Vec2): Vec2;
  zoom: number;
  /** Not through the scene's camera, which then shows as an object. */
  free: boolean;
}) {
  const { session, model, layer } = stage;
  const scene = sceneOf(layer);
  const sight = sightOf(model.frame(layer.id));
  if (!scene || !sight) return null;
  const view = session.view.getState();
  const now = toSceneTime(layer, model.time);
  const { objects } = view;
  const show = (p: Vec3) => {
    const c = toComp(sight, p);
    return c && at(c);
  };
  const primary = scene.objects[objects.at(-1) ?? ""];
  const through = layer.props.cameraId;
  const aims =
    primary &&
    !layer.locked &&
    !locked(scene, primary) &&
    ((primary.type === "light" && primary.light !== "point") ||
      (primary.type === "camera" && !primary.targetId && (free || primary.id !== through)));
  const aim = aims ? aimedAt(stage, probe, primary) : null;
  const aimAt = aim && show(aim);

  return (
    <g>
      {Object.values(scene.objects).map((o) => {
        if (o.hidden || (o.type !== "light" && o.type !== "camera" && o.type !== "group"))
          return null;
        // The camera looked through is not in the picture.
        if (o.id === through && !free) return null;
        const m = objectMatrix(scene, o, now);
        const origin = originOf(m);
        const p = show(origin);
        if (!p) return null;
        const units = 1 / Math.max(1e-6, sizeAt(sight, origin) * zoom);
        const [right, up, back] = [0, 1, 2].map((i) => unit(column(m, i))) as [Vec3, Vec3, Vec3];
        const spot = (x: number, y: number, z: number) =>
          show(add(add(add(origin, right, x), up, y), back, z));
        const ring = (corners: (Vec2 | null)[]) =>
          corners
            .flatMap((c, i) => line(c, corners[(i + 1) % corners.length] ?? null) ?? [])
            .join("");
        let shape: string | null = null;
        if (o.type === "camera") {
          // What it sees, as a frame before it.
          const { width, height } = layer.props;
          const deep = 46 * units;
          const wide = (deep * 18) / Math.max(12, Number(o.lens.v));
          const high = (wide * height) / width;
          const frame = [
            spot(-wide, high, -deep),
            spot(wide, high, -deep),
            spot(wide, -high, -deep),
            spot(-wide, -high, -deep),
          ];
          const roof = [
            spot(-wide * 0.4, high * 1.12, -deep),
            spot(0, high * 1.7, -deep),
            spot(wide * 0.4, high * 1.12, -deep),
          ];
          shape = ring(frame) + frame.map((c) => line(p, c) ?? "").join("") + ring(roof);
        } else if (o.type === "light" && o.light === "area" && o.size) {
          const [w, h] = (o.size.v as Vec2).map((v) => v / 2) as [number, number];
          shape = ring([spot(-w, h, 0), spot(w, h, 0), spot(w, -h, 0), spot(-w, -h, 0)]);
        }
        const ahead =
          o.type === "light" && o.light !== "point" ? line(p, spot(0, 0, -34 * units)) : null;
        return (
          <g
            key={o.id}
            className="ov-mark"
            data-type={o.type}
            data-picked={objects.includes(o.id) || undefined}
            data-testid={`mark-${o.name}`}
            onPointerDown={(e) => {
              if (e.button !== 0 || e.altKey) return;
              e.stopPropagation();
              session.view.getState().selectLayers([layer.id]);
              select(session, o.id, e.shiftKey);
              if (!e.shiftKey && view.tool !== "select") dragObjects(stage, e);
            }}
          >
            {shape ? <path d={shape} /> : null}
            {ahead ? <path d={ahead} /> : null}
            <circle cx={p[0]} cy={p[1]} r={14} className="ov-grab" />
            {o.type === "light" ? (
              <>
                <circle cx={p[0]} cy={p[1]} r={4.5} />
                <path
                  d={[0, 1, 2, 3, 4, 5, 6, 7]
                    .map((i) => {
                      const [s, c] = [Math.sin((i * Math.PI) / 4), Math.cos((i * Math.PI) / 4)];
                      return `M${p[0] + c * 7} ${p[1] + s * 7}L${p[0] + c * 10.5} ${p[1] + s * 10.5}`;
                    })
                    .join("")}
                />
              </>
            ) : o.type === "group" ? (
              <path d={`M${p[0] - 6} ${p[1]}h12M${p[0]} ${p[1] - 6}v12`} />
            ) : (
              <circle cx={p[0]} cy={p[1]} r={3} />
            )}
          </g>
        );
      })}
      {probe
        ? objects.map((id) => {
            const d = cornerMarks(probe, sight, scene, id, now, show);
            return d ? <path key={id} d={d} className="ov-box" data-testid="object-box" /> : null;
          })
        : null}
      {primary ? <PositionPath stage={stage} object={primary} show={show} /> : null}
      {primary && !layer.locked && !locked(scene, primary) ? (
        <Handles stage={stage} sight={sight} show={show} zoom={zoom} />
      ) : null}
      {primary && aim && aimAt ? (
        <g className="ov-aim" data-testid="scene-aim-group">
          <path d={line(show(originOf(objectMatrix(scene, primary, now))), aimAt) ?? ""} />
          <circle cx={aimAt[0]} cy={aimAt[1]} r={6} />
          <circle cx={aimAt[0]} cy={aimAt[1]} r={1.5} />
          <circle
            cx={aimAt[0]}
            cy={aimAt[1]}
            r={14}
            className="ov-grab"
            data-testid="scene-aim"
            onPointerDown={(e) => {
              if (e.button === 0 && !e.altKey) dragAim(stage, probe, e, primary);
            }}
          />
        </g>
      ) : null}
    </g>
  );
}

/** The way an animated object takes, with a dot per frame. */
function PositionPath({
  stage: { session, model, layer },
  object,
  show,
}: {
  stage: SceneStage;
  object: SceneObject;
  show(p: Vec3): Vec2 | null;
}) {
  const scene = sceneOf(layer);
  const keys = object.position.keys ?? [];
  const [first, last] = [keys[0], keys.at(-1)];
  if (!scene || !first || !last || first === last) return null;
  const step = layer.props.speed / model.comp.fps;
  const count = Math.max(1, Math.min(240, Math.round((last.t - first.t) / step)));
  const place = (p: Vec3, t: number) => {
    const m = parentOf(scene, object, t);
    return show(
      add(add(add(originOf(m), column(m, 0), p[0]), column(m, 1), p[1]), column(m, 2), p[2]),
    );
  };
  const dots = Array.from({ length: count + 1 }, (_, i) => {
    const t = first.t + ((last.t - first.t) * i) / count;
    return place(position3At(object.position, t), t);
  });
  const path = scenePath("object", object.id, "position");
  const times = propAt(layer, path)?.anim?.keys ?? [];
  const picked = session.view.getState().keys;
  return (
    <g>
      <path
        d={dots.flatMap((p, i) => line(dots[i - 1] ?? null, p) ?? []).join("")}
        className="ov-motion"
      />
      {dots.map((p, i) =>
        // biome-ignore lint/suspicious/noArrayIndexKey: dots are positions in time order
        p ? <circle key={i} cx={p[0]} cy={p[1]} r={1.25} className="ov-dot" /> : null,
      )}
      {keys.map((key, i) => {
        const p = place(key.v, key.t);
        const t = times[i]?.t;
        if (!p || t === undefined) return null;
        const on = picked.some((k) => k.path === path && Math.abs(k.t - t) < 1e-4);
        return (
          <rect
            key={key.t}
            x={p[0] - 3.5}
            y={p[1] - 3.5}
            width={7}
            height={7}
            className="ov-key"
            data-picked={on || undefined}
            onPointerDown={(e) => {
              e.stopPropagation();
              const view = session.view.getState();
              view.selectKeys([{ layerId: layer.id, path, t }], e.shiftKey);
              view.setTime(t);
            }}
          />
        );
      })}
    </g>
  );
}
