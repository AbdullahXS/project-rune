import type { LayerOf, Operation } from "@rune/document";
import { type Key, wayOf } from "@rune/physics/keys";
import { reportError } from "../../../engine/errors.ts";
import { setOp } from "../../edits.ts";
import { stageLink } from "../../mesh/stage-link.ts";
import type { Session } from "../../session.ts";
import { fromSceneTime, toSceneTime } from "../bind.ts";
import { type Falling, inside, setUp } from "./bodies.ts";
import type { PhysicsReply } from "./physics.worker.ts";

/** Longest fall worked out at once, in seconds. */
const LONGEST = 60;

/** Largest error of the keyframes, in units of the scene: less than half a pixel. */
const MOST = 0.25;

/** Keyframes before the start stay; what follows is the fall. */
const joined = (before: readonly Key[], start: number, way: Key[]) => {
  const keys = [...before.filter((k) => k.t < start - 1e-6), ...way];
  return { v: keys[0]?.v, keys };
};

export function fallOps(
  session: Session,
  layer: LayerOf<"scene">,
  scene: Parameters<typeof inside>[0],
  falling: readonly Falling[],
  poses: ReadonlyMap<string, Float32Array>,
  time: { start: number; fps: number },
): Operation[] {
  const comp = session.comp();
  // Properties of a layer are written in the time of the composition.
  const out = (keys: Key[]) => keys.map((k) => ({ ...k, t: fromSceneTime(layer, k.t) }));
  return falling.flatMap(({ id, turn, reach, position, rotation }) => {
    const own = poses.get(id);
    if (!own?.length) return [];
    const way = wayOf(inside(scene, id, own, time), { ...time, reach, most: MOST, turn });
    return (["position", "rotation"] as const).map((key) => {
      const { v, keys } = joined(key === "position" ? position : rotation, time.start, way[key]);
      return setOp(comp, layer.id, `object/${id}/${key}`, { v, keys: out(keys) });
    });
  });
}

/** Lets the bodies of a scene fall from the playhead on. Returns what stops it. */
export function startFall(
  session: Session,
  layerId: string,
  on: { progress(done: number): void; end(): void },
): () => void {
  const view = session.view.getState();
  const say = (notice: string) => session.view.getState().set({ notice });
  const stop = () => {};
  view.play(false);
  const { doc } = session.editor.getState();
  const comp = session.comp();
  const layer = comp.layers[layerId];
  const link = stageLink(session);
  const scene = layer?.type === "scene" ? doc.scenes?.[layer.props.sceneId] : undefined;
  if (layer?.type !== "scene" || !scene || !link || !(layer.props.speed > 0)) {
    on.end();
    return stop;
  }
  const time = Math.max(layer.start, view.time);
  const start = toSceneTime(layer, time);
  const seconds = toSceneTime(layer, Math.min(layer.end, comp.duration)) - start;
  const frames = Math.floor(Math.min(LONGEST, seconds) * comp.fps);
  if (frames < 2) {
    say("Move the playhead back: the fall begins there.");
    on.end();
    return stop;
  }
  const { fps } = comp;
  const { world, falling, notes } = setUp(doc, scene, link.renderer, { start, fps, frames });
  if (!falling.length) {
    say(notes[0] ?? "Choose at least one body that falls.");
    on.end();
    return stop;
  }
  const worker = new Worker(new URL("./physics.worker.ts", import.meta.url), { type: "module" });
  const finish = () => {
    worker.terminate();
    on.end();
  };
  worker.onmessage = ({ data }: MessageEvent<PhysicsReply>) => {
    if (data.type === "progress") return on.progress(data.done);
    if (data.type === "barred") {
      say("Falling is not available here.");
      return finish();
    }
    if (data.type === "failed") {
      say(reportError(new Error(data.message), "physics").message);
      return finish();
    }
    if (session.editor.getState().doc.scenes?.[scene.id] !== scene) {
      say("The scene has changed in the meantime. Simulate again.");
      return finish();
    }
    session.run(fallOps(session, layer, scene, falling, data.poses, { start, fps }), "Simulate");
    if (notes.length) say(notes.join(" "));
    finish();
  };
  worker.onerror = (event) => {
    say(reportError(new Error(event.message || "worker"), "physics").message);
    finish();
  };
  worker.postMessage(world);
  return finish;
}
