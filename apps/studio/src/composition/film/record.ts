import { type AudioAsset, createLayer, type Layer } from "@rune/document";
import { snapToFrame } from "@rune/motion";
import { importMedia } from "../../features/assets/media-import.ts";
import { nextName } from "../edits.ts";
import { loadEngine } from "../engine.ts";
import type { Session } from "../session.ts";
import type { RecorderPiece } from "./recorder.worklet.ts";
import workletUrl from "./recorder.worklet.ts?worker&url";

/** Longer than any take; stops a forgotten recording from filling the disk. */
const MAX_SECONDS = 2 * 3600;

/**
 * Composition time of a recording's first sample. What is spoken when the playhead shows `shown`
 * reaches the recording `latency` later than the clock says.
 */
export const takeStart = (shown: number, clock: number, first: number, latency: number) =>
  shown - (clock + latency - first);

/** Where a take goes: from the frame it was started at, its run-up kept but cut off. */
export function placeTake(
  comp: { fps: number; duration: number },
  begun: number,
  /** Composition time of its first sample, and its length. */
  zero: number,
  length: number,
): { start: number; end: number; offset: number } | null {
  const start = snapToFrame(Math.max(begun, zero, 0), comp.fps);
  const offset = Math.max(0, start - zero);
  const end = Math.min(comp.duration, snapToFrame(zero + length, comp.fps));
  return end - start >= 1 / comp.fps - 1e-6 ? { start, end, offset } : null;
}

export interface Recording {
  /** Ends it and puts what was said on the timeline. Gives a problem in words, or null. */
  stop(): Promise<string | null>;
}

const reason = (error: unknown) => {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError") return "Rune may not use the microphone";
  if (name === "NotFoundError") return "No microphone was found";
  if (name === "NotReadableError") return "The microphone is in use by another program";
  return null;
};

/** Plays from the playhead and records the microphone. `level` is told the loudness, 0 to 1. */
export async function record(
  s: Session,
  level: (peak: number) => void,
  ended: () => void,
): Promise<Recording | string> {
  if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === "undefined") {
    return "This browser cannot record sound";
  }
  let stream: MediaStream;
  try {
    // Untouched: what is made for calls pumps and dulls a voice-over.
    const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    stream = await navigator.mediaDevices.getUserMedia({ audio });
  } catch (error) {
    const said = reason(error);
    if (said) return said;
    throw error;
  }
  const context = new AudioContext({ latencyHint: "interactive" });
  const close = () => {
    for (const track of stream.getTracks()) track.stop();
    void context.close();
  };
  try {
    const [{ wavHeader, wavSamples }] = await Promise.all([
      loadEngine(),
      context.audioWorklet.addModule(workletUrl),
      context.resume(),
    ]);
    const source = context.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(context, "rune-recorder", { numberOfOutputs: 0 });
    const parts: BlobPart[] = [];
    let frames = 0;
    let first = Number.NaN;
    node.port.onmessage = ({ data }: MessageEvent<RecorderPiece>) => {
      if (Number.isNaN(first)) first = data.time;
      // Each piece as a Blob, which the browser may keep on disk.
      parts.push(new Blob([wavSamples([data.left, data.right]) as BlobPart]));
      frames += data.left.length;
      let peak = 0;
      for (const v of data.left) peak = Math.max(peak, Math.abs(v));
      for (const v of data.right) peak = Math.max(peak, Math.abs(v));
      level(peak);
      if (frames / context.sampleRate > MAX_SECONDS) ended();
    };
    source.connect(node);

    const { view } = s;
    const begun = view.getState().time;
    const loop = view.getState().loop;
    const [track] = stream.getAudioTracks();
    const set = (track?.getSettings() ?? {}) as { latency?: number };
    const latency = Math.min(0.5, (set.latency ?? 0) + (context.baseLatency || 0));
    let zero = Number.NaN;
    // The first moves of the playhead tell when the picture and sound really began.
    const off = view.subscribe((now, old) => {
      if (now.time !== old.time && now.playing && !Number.isNaN(first) && Number.isNaN(zero)) {
        zero = takeStart(now.time, context.currentTime, first, latency);
      }
      if (!now.playing && old.playing) ended();
    });
    track?.addEventListener("ended", ended);
    view.getState().set({ loop: false });
    view.getState().play(true);

    let done = false;
    return {
      async stop() {
        if (done) return null;
        done = true;
        off();
        view.getState().play(false);
        view.getState().set({ loop });
        const rate = context.sampleRate;
        close();
        if (!frames || Number.isNaN(zero)) return "Nothing was recorded";
        const comp = s.comp();
        const name = nextName(comp, "Voice-over");
        const header = wavHeader(frames, rate) as BlobPart;
        const file = new File([header, ...parts], `${name}.wav`, { type: "audio/wav" });
        const result = await importMedia(file);
        if (!result.ok) return result.message;
        const asset = result.asset as AudioAsset;
        const place = placeTake(comp, begun, zero, asset.storage.duration);
        if (!place) return "Nothing was recorded";
        const { offset, ...span } = place;
        const layer = createLayer(comp, "audio", {
          ...span,
          name,
          props: { assetId: asset.id, offset } as never,
        }) as Layer;
        const error = s.run(
          [
            { type: "asset.add", params: { asset } },
            { type: "layer.add", params: { compositionId: comp.id, layers: [layer], index: 0 } },
          ],
          "Record voice-over",
        );
        if (!error) view.getState().selectLayers([layer.id]);
        return error;
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}
