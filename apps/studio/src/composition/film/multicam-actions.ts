import type { Operation } from "@rune/document";
import { reportError } from "../../engine/errors.ts";
import { getPlatform } from "../../platform/index.ts";
import type { Session } from "../session.ts";
import {
  type Camera,
  cameras,
  cutTo,
  type MulticamResult,
  makeMulticam,
  shiftCamera,
  soundFrom,
  zeroOf,
} from "./multicam.ts";
import type { SyncJob, SyncNews } from "./multicam.worker.ts";

function apply(s: Session, { ops, problem }: MulticamResult, label: string) {
  if (problem) s.view.getState().set({ notice: problem });
  else s.run(ops as Operation[], label);
}

/** A number key or a click on a camera: a cut at the playhead, also while playing. */
export function switchCamera(s: Session, angle: number, whole = false): boolean {
  if (!cameras(s.comp()).some((c) => c.props.angle === angle)) return false;
  apply(s, cutTo(s.comp(), s.view.getState().time, angle, whole), `Camera ${angle}`);
  return true;
}

export const moveCamera = (s: Session, angle: number, seconds: number) =>
  apply(s, shiftCamera(s.editor.getState().doc, s.comp(), angle, seconds), "Move camera");

export const hearCamera = (s: Session, angle: number) =>
  apply(s, soundFrom(s.comp(), angle), "Camera sound");

const running = new WeakMap<Session, () => void>();
export const stopSync = (s: Session) => running.get(s)?.();

/** The picked clips that could be cameras, in the order they were picked. */
export const pickedCameras = (s: Session): string[] => {
  const comp = s.comp();
  return s.view.getState().layers.filter((id) => {
    const l = comp.layers[id];
    return l?.type === "video" && l.props.angle === undefined;
  });
};

/** Lines the picked clips up by their sound and lays out the cut, in one step. */
export async function syncCameras(s: Session, ids = pickedCameras(s)): Promise<void> {
  if (running.has(s)) return;
  const view = s.view.getState();
  const comp = s.comp();
  const doc = s.editor.getState().doc;
  const clips = ids.map((id) => comp.layers[id] as Camera);
  if (cameras(comp).length) return view.set({ notice: "This film already has cameras" });
  // Refused before the long work, not after it.
  const early = makeMulticam(doc, comp, ids, []).problem;
  if (early) return view.set({ notice: early });
  const held: { worker?: Worker } = {};
  let stopped = false;
  let end: (() => void) | null = null;
  running.set(s, () => {
    stopped = true;
    held.worker?.terminate();
    end?.();
  });
  view.set({ syncing: 0, notice: null });
  try {
    const files: SyncJob["files"] = [];
    for (const clip of clips) {
      const asset = doc.assets[clip.props.assetId];
      const file =
        asset?.kind === "video" ? await getPlatform().blobs.getFile(asset.storage.sha256) : null;
      if (asset?.kind !== "video" || !file) {
        return view.set({ notice: `Not on this device: ${clip.name}` });
      }
      files.push({ file, duration: asset.storage.duration });
    }
    if (stopped) return;
    const news = await new Promise<SyncNews | null>((resolve, reject) => {
      const w = new Worker(new URL("./multicam.worker.ts", import.meta.url), { type: "module" });
      held.worker = w;
      end = () => resolve(null);
      w.onerror = (e) => reject(new Error(e.message || "worker"));
      w.onmessage = ({ data }: MessageEvent<SyncNews>) => {
        if ("step" in data) view.set({ syncing: data.step });
        else resolve(data);
      };
      w.postMessage({ files } satisfies SyncJob);
    });
    if (!news || stopped || "step" in news) return;
    if ("failed" in news) throw new Error(news.failed);
    const now = s.comp();
    if (ids.some((id) => !now.layers[id])) return view.set({ notice: "The clips have changed" });
    // Where the sound says nothing, a camera stays as it lies, to be moved by hand.
    const first = zeroOf(clips[0] as Camera);
    const at = news.at.map((lag, i) => lag ?? zeroOf(clips[i] as Camera) - first);
    const made = makeMulticam(s.editor.getState().doc, now, ids, at);
    if (made.problem) return view.set({ notice: made.problem });
    if (s.run(made.ops, "Multicam")) return;
    view.selectLayers([]);
    const unheard = clips.filter((_, i) => news.at[i] === null).map((c) => c.name);
    view.set({
      angles: true,
      ...(unheard.length && { notice: `No common sound: ${unheard.join(", ")}` }),
    });
  } catch (error) {
    if (!stopped) {
      reportError(error, "aligning cameras");
      view.set({ notice: "The sound could not be read" });
    }
  } finally {
    held.worker?.terminate();
    running.delete(s);
    view.set({ syncing: null });
  }
}
