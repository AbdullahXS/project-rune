import type { LayerOf, Stabilise } from "@rune/document";
import { reportError } from "../../engine/errors.ts";
import { getPlatform } from "../../platform/index.ts";
import { setOp } from "../edits.ts";
import type { Session } from "../session.ts";
import type { StabiliseJob, StabiliseNews } from "./stabilise.worker.ts";

/** What a clip gets the first time: all of the shake, about a second of it, little enlargement. */
export const FIRST = { strength: 1, smoothness: 1.5, zoom: 1.15 };

/** The stretch of the file a clip plays, in seconds. */
export function usedStretch(layer: LayerOf<"video">, duration: number): [number, number] {
  const { offset, speed, loop } = layer.props;
  const to = offset + (layer.end - layer.start) * speed;
  if (loop && to > duration) return [0, duration];
  return [Math.min(offset, duration), Math.min(to, duration)];
}

export interface StabiliseRun {
  /** Gives what went wrong in words, or null. */
  done: Promise<string | null>;
  stop(): void;
}

/** Reads the camera's movement in a worker and stores it with the clip, in one step. */
export function runStabilise(
  s: Session,
  layerId: string,
  progress: (share: number) => void,
): StabiliseRun {
  let worker: Worker | null = null;
  let stopped = false;
  let end: (() => void) | null = null;
  const go = async (): Promise<string | null> => {
    const layer = s.comp().layers[layerId];
    if (layer?.type !== "video") return null;
    const asset = s.editor.getState().doc.assets[layer.props.assetId];
    if (asset?.kind !== "video") return "The footage is missing";
    const file = await getPlatform().blobs.getFile(asset.storage.sha256);
    if (!file) return "The footage is not on this device";
    if (stopped) return null;
    const [from, to] = usedStretch(layer, asset.storage.duration);
    const news = await new Promise<StabiliseNews | null>((resolve, reject) => {
      const w = new Worker(new URL("./stabilise.worker.ts", import.meta.url), { type: "module" });
      worker = w;
      end = () => resolve(null);
      w.onerror = (e) => reject(new Error(e.message || "worker"));
      w.onmessage = ({ data }: MessageEvent<StabiliseNews>) => {
        if ("step" in data) progress(data.step);
        else resolve(data);
      };
      w.postMessage({ file, from, to } satisfies StabiliseJob);
    }).finally(() => worker?.terminate());
    if (!news || stopped || "step" in news) return null;
    if ("failed" in news) throw new Error(news.failed);
    const now = s.comp().layers[layerId];
    if (now?.type !== "video" || now.props.assetId !== asset.id) return "The footage has changed";
    const { strength, smoothness, zoom } = now.props.stabilise ?? FIRST;
    const value: Stabilise = { strength, smoothness, zoom, ...news.path };
    return s.run([setOp(s.comp(), layerId, "props.stabilise", value)], "Stabilise");
  };
  const done = go().catch((error) => {
    if (stopped) return null;
    reportError(error, "stabilising");
    return "The footage could not be read";
  });
  return {
    done,
    stop() {
      stopped = true;
      worker?.terminate();
      end?.();
    },
  };
}
