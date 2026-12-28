import {
  type Composition,
  createLayer,
  type Keyframe,
  type Layer,
  type LayerOf,
  type Operation,
  type RuneDocument,
  type Vec2,
} from "@rune/document";
import {
  apply,
  frameCount,
  invert,
  layerMatrix,
  mediaTime,
  snapToFrame,
  stabiliseMatrix,
} from "@rune/motion";
import { reportError } from "../../engine/errors.ts";
import { getPlatform } from "../../platform/index.ts";
import { nextName, setOp } from "../edits.ts";
import { animOf, propAt, valueAt } from "../properties.ts";
import type { Session } from "../session.ts";
import type { TrackJob, TrackNews } from "./track.worker.ts";

/** The point being picked on footage: its place and half its side, in pixels from the middle. */
export interface TrackMark {
  layerId: string;
  at: Vec2;
  radius: number;
}

/** What follows the point: a new null, the footage itself held steady, or a layer by its id. */
export type Follower = "null" | "steady" | { layerId: string };

/** One place of the point, at a moment of the composition, in pixels from the footage's middle. */
export interface TrackPoint {
  t: number;
  at: Vec2;
  scale: number;
  rotation: number;
}

const MOST = 5000;

/** Moments of the composition from the playhead to an end of the clip, with those of the file. */
export function trackTimes(
  comp: Composition,
  layer: LayerOf<"video">,
  duration: number,
  from: number,
  way: 1 | -1,
): { t: number; file: number }[] {
  const out: { t: number; file: number }[] = [];
  const last = Math.min(frameCount(comp) - 1, Math.ceil(layer.end * comp.fps - 1e-6) - 1);
  const first = Math.max(0, Math.ceil(layer.start * comp.fps - 1e-6));
  for (let f = Math.round(from * comp.fps); f >= first && f <= last; f += way) {
    const t = snapToFrame(f / comp.fps, comp.fps);
    const file = mediaTime(layer, duration, t);
    const before = out.at(-1);
    // The end of the file, or where a loop begins again.
    if (file === null || (before && (file - before.file) * way < 0) || out.length >= MOST / 2)
      break;
    out.push({ t, file });
  }
  return out;
}

const round = (v: number) => Math.round(v * 1000) / 1000;
type Key = Keyframe<unknown>;

/** What a finished track does to the composition. `points` are in order of time. */
export function trackOps(
  doc: RuneDocument,
  comp: Composition,
  footage: Layer,
  points: readonly TrackPoint[],
  from: number,
  follower: Follower,
  turn: boolean,
): { ops: Operation[]; pick: string } | null {
  const seen = points.map((p) => ({ ...p, comp: apply(layerMatrix(comp, footage, p.t), p.at) }));
  const start = seen.find((p) => Math.abs(p.t - from) < 1e-4);
  if (!start || seen.length < 2) return null;
  const anim = (key: (p: (typeof seen)[number]) => unknown) => {
    const keys = seen.map((p): Key => ({ t: p.t, v: key(p) }));
    return { v: keys[0]?.v, keys };
  };
  const place = (p: Vec2): Vec2 => [round(p[0]), round(p[1])];
  if (follower === "null") {
    const layer = createLayer(comp, "null", { name: nextName(comp, "Track") }) as Layer;
    layer.start = footage.start;
    layer.end = footage.end;
    const f = layer.transform;
    f.anchor = { v: [0, 0] };
    f.position = anim((p) => place(p.comp)) as typeof f.position;
    if (turn) {
      f.scale = anim((p) => [round(p.scale), round(p.scale)]) as typeof f.scale;
      f.rotation = anim((p) => round(p.rotation)) as typeof f.rotation;
    }
    return {
      ops: [{ type: "layer.add", params: { compositionId: comp.id, layers: [layer] } }],
      pick: layer.id,
    };
  }
  const steady = follower === "steady";
  const target = steady ? footage : comp.layers[follower.layerId];
  if (!target || target.locked) return null;
  const own = <T>(path: string, t: number): T => {
    const prop = propAt(target, path);
    return (prop ? valueAt(doc, { ...prop, anim: animOf(prop) }, t) : undefined) as T;
  };
  const parent = target.parentId ? comp.layers[target.parentId] : undefined;
  const above = (t: number) => (parent ? layerMatrix(comp, parent, t) : null);
  const outward = (p: Vec2, t: number): Vec2 => {
    const m = above(t);
    return m ? apply(m, p) : p;
  };
  const inward = (p: Vec2, t: number): Vec2 => {
    const m = above(t);
    const back = m && invert(m);
    return back ? apply(back, p) : p;
  };
  const position = anim((p) => {
    // Held steady, the footage gives way as far as the point moves; a follower goes along.
    const way = steady ? -1 : 1;
    const base = outward(own<Vec2>("transform.position", steady ? p.t : from), steady ? p.t : from);
    const to: Vec2 = [
      base[0] + way * (p.comp[0] - start.comp[0]),
      base[1] + way * (p.comp[1] - start.comp[1]),
    ];
    return place(inward(to, p.t));
  });
  const ops = [setOp(comp, target.id, "transform.position", position)];
  if (turn && !steady) {
    const [sx, sy] = own<Vec2>("transform.scale", from);
    const angle = own<number>("transform.rotation", from);
    ops.push(
      setOp(
        comp,
        target.id,
        "transform.scale",
        anim((p) => [round(sx * p.scale), round(sy * p.scale)]),
      ),
      setOp(
        comp,
        target.id,
        "transform.rotation",
        anim((p) => round(angle + p.rotation)),
      ),
    );
  }
  return { ops, pick: target.id };
}

export interface TrackRun {
  /** Gives what went wrong or was left out in words, or null. */
  done: Promise<string | null>;
  stop(): void;
}

/** Follows the marked point both ways from the playhead, then writes the keyframes in one step. */
export function runTrack(
  s: Session,
  mark: TrackMark,
  follower: Follower,
  turn: boolean,
  progress: (share: number) => void,
): TrackRun {
  const workers: Worker[] = [];
  let stopped = false;
  const go = async (): Promise<string | null> => {
    const [comp, doc] = [s.comp(), s.editor.getState().doc];
    const layer = comp.layers[mark.layerId];
    if (layer?.type !== "video") return null;
    const asset = doc.assets[layer.props.assetId];
    if (asset?.kind !== "video") return "The footage is missing";
    const file = await getPlatform().blobs.getFile(asset.storage.sha256);
    if (!file) return "The footage is not on this device";
    const { width, height, duration } = asset.storage;
    const { stabilise } = layer.props;
    const from = snapToFrame(s.view.getState().time, comp.fps);
    const ways = [
      trackTimes(comp, layer, duration, from, 1),
      trackTimes(comp, layer, duration, from, -1),
    ] as const;
    const all = ways[0].length + ways[1].length;
    if (all < 3) return "The playhead is not on the footage";
    // The point was picked on the picture as shown.
    const shown = mediaTime(layer, duration, from) ?? 0;
    const back = stabilise && invert(stabiliseMatrix(stabilise, width, height, shown));
    const picked = back ? apply(back, mark.at) : mark.at;
    const steps = [0, 0];
    const follow = (i: 0 | 1) =>
      new Promise<TrackPoint[] | "plain">((resolve, reject) => {
        const times = ways[i];
        if (times.length < 2) return resolve([]);
        const worker = new Worker(new URL("./track.worker.ts", import.meta.url), {
          type: "module",
        });
        workers.push(worker);
        worker.onerror = (e) => reject(new Error(e.message || "worker"));
        worker.onmessage = ({ data }: MessageEvent<TrackNews>) => {
          if ("step" in data) {
            steps[i] = data.step;
            return progress(((steps[0] ?? 0) + (steps[1] ?? 0)) / all);
          }
          worker.terminate();
          if ("failed" in data) return reject(new Error(data.failed));
          if ("plain" in data) return resolve("plain");
          resolve(
            data.tracked.flatMap((p, n): TrackPoint[] => {
              const t = times[n]?.t;
              if (t === undefined || !p.seen) return [];
              const raw: Vec2 = [p.x + 0.5 - width / 2, p.y + 0.5 - height / 2];
              // A stabilised picture shows the point elsewhere than the file has it.
              const file = times[n]?.file ?? 0;
              const at = stabilise
                ? apply(stabiliseMatrix(stabilise, width, height, file), raw)
                : raw;
              return [{ t, at, scale: p.scale, rotation: p.rotation }];
            }),
          );
        };
        worker.postMessage({
          file,
          times: times.map((x) => x.file),
          x: picked[0] + width / 2 - 0.5,
          y: picked[1] + height / 2 - 0.5,
          radius: mark.radius,
        } satisfies TrackJob);
      });
    // One after the other: two decoders at once are too much for some devices.
    const later = await follow(0);
    if (stopped) return null;
    const earlier = later === "plain" ? "plain" : await follow(1);
    if (stopped) return null;
    if (later === "plain" || earlier === "plain") return "There is too little to see at this point";
    const points = [...earlier.slice(1).reverse(), ...(later.length ? later : earlier.slice(0, 1))];
    const now = s.comp();
    const still = now.layers[layer.id];
    if (still?.type !== "video" || still.props.assetId !== asset.id)
      return "The footage has changed";
    const made = trackOps(s.editor.getState().doc, now, still, points, from, follower, turn);
    if (!made) return "The point was lost at once";
    const error = s.run(made.ops, follower === "steady" ? "Hold steady" : "Track a point");
    if (error) return error;
    s.view.getState().selectLayers([made.pick]);
    const [first, last] = [points[0]?.t ?? 0, points.at(-1)?.t ?? 0];
    const [begin, end] = [ways[1].at(-1)?.t ?? from, ways[0].at(-1)?.t ?? from];
    const near = 1.5 / comp.fps;
    if (last < end - near) return `The point was lost at ${last.toFixed(2)} s`;
    if (first > begin + near) return `The point was found from ${first.toFixed(2)} s`;
    return null;
  };
  const done = go().catch((error) => {
    if (stopped) return null;
    reportError(error, "tracking");
    return "The footage could not be read";
  });
  return {
    done,
    stop() {
      stopped = true;
      for (const w of workers) w.terminate();
    },
  };
}
