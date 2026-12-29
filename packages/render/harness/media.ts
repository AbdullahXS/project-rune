/** Test page for footage and sound. */
import type { RuneDocument } from "@rune/document";
import { unzipSync } from "fflate";
import {
  ALL_FORMATS,
  AudioSampleSink,
  BlobSource,
  BufferTarget,
  CanvasSource,
  EncodedPacketSink,
  Input,
  Mp4OutputFormat,
  Output,
  Quality,
  type StreamTargetChunk,
  VideoSampleSink,
} from "mediabunny";
import { openSoundtrack } from "../src/audio/offline.ts";
import { makeProxy } from "../src/footage/proxy.ts";
import {
  createAudioPlayer,
  createRenderer,
  exportSequence,
  exportSound,
  exportVideo,
  MemoryOut,
  peaks,
  probeMedia,
  writeVideo,
} from "../src/index.ts";
import { hdrOf } from "../src/media/probe.ts";
import type { CompositionRenderer } from "../src/renderer.ts";
import { followPoint } from "../src/track/footage.ts";
import type { RenderAssets, VideoFormat } from "../src/types.ts";
import { BITS, type FileSpec, makeFile, RATE } from "./media-files.ts";

const files = new Map<string, Blob>();
const proxies = new Map<string, Blob>();
const assets: RenderAssets = {
  image: async () => null,
  font: async () => ({ family: "sans-serif" }),
  media: async (id) => files.get(id) ?? null,
  proxy: async (id) => proxies.get(id) ?? null,
};

let shared: CompositionRenderer | undefined;
function renderer() {
  if (!shared) {
    const canvas = document.createElement("canvas");
    document.body.append(canvas);
    shared = createRenderer({ canvas, assets }) as CompositionRenderer;
  }
  return shared;
}

async function load(doc: RuneDocument, id: string) {
  const r = renderer();
  r.setDocument(doc);
  return r.prepare(id);
}

/** Pixels of one moment as it was last decoded, 0 to 1, rows from the top. */
function draw(doc: RuneDocument, id: string, time: number) {
  const r = renderer();
  const comp = doc.compositions?.[id] as { width: number; height: number };
  let data: Float32Array = new Float32Array();
  r.withFrame(id, time, { scale: 1 }, comp.width, comp.height, (target, gpu) => {
    data = gpu.read(target);
  });
  return {
    width: comp.width,
    height: comp.height,
    at: (x: number, y: number) => {
      const i = (Math.floor(y) * comp.width + Math.floor(x)) * 4;
      return [data[i] as number, data[i + 1] as number, data[i + 2] as number];
    },
  };
}

/** The number drawn on a frame of test footage that fills the picture. */
function numberOn(frame: ReturnType<typeof draw>): number {
  let n = 0;
  for (let bit = 0; bit < BITS; bit++) {
    const [r] = frame.at(((bit + 0.5) * frame.width) / BITS, frame.height / 4);
    if ((r as number) > 0.5) n |= 1 << bit;
  }
  return n;
}

/** Everything heard in a file, one channel, and where it starts. */
async function hear(blob: Blob) {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  const track = await input.getPrimaryAudioTrack();
  if (!track) return null;
  const rate = await track.getSampleRate();
  const out = new Float32Array(Math.ceil((await input.computeDuration()) * rate) + rate);
  let end = 0;
  for await (const sample of new AudioSampleSink(track).samples()) {
    const data = new Float32Array(sample.numberOfFrames);
    sample.copyTo(data, { planeIndex: 0, format: "f32-planar" });
    const at = Math.round(sample.timestamp * rate);
    for (let i = 0; i < data.length; i++) {
      if (at + i >= 0 && at + i < out.length) out[at + i] = data[i] as number;
    }
    end = Math.max(end, at + data.length);
    sample.close();
  }
  return { rate, data: out.subarray(0, end), codec: track.codec };
}

/** Seconds at which each burst begins. */
function onsets(data: Float32Array, rate: number): number[] {
  const found: number[] = [];
  let quiet = 0;
  for (let i = 0; i < data.length; i++) {
    if (Math.abs(data[i] as number) > 0.2) {
      if (quiet >= rate * 0.05 || (found.length === 0 && i >= 0)) found.push(i / rate);
      quiet = 0;
    } else quiet++;
  }
  return found;
}

const media = {
  async make(id: string, spec: FileSpec) {
    const blob = await makeFile(spec);
    files.set(id, blob);
    return blob.size;
  },
  /** Makes a stand-in, shows it from now on, and says how much there is to decode for a jump. */
  async stand(id: string) {
    let bytes = new Uint8Array(0);
    const out = new WritableStream<StreamTargetChunk>({
      write({ data, position }) {
        if (position + data.length > bytes.length) {
          const more = new Uint8Array(position + data.length);
          more.set(bytes);
          bytes = more;
        }
        bytes.set(data, position);
      },
    });
    const file = files.get(id) as Blob;
    const shares: number[] = [];
    await makeProxy({ file, out, onProgress: (s) => shares.push(s) });
    const proxy = new Blob([bytes], { type: "video/mp4" });
    proxies.set(id, proxy);
    shared?.reopenFootage();
    /** Mean pixels decoded to show a moment out of the blue. */
    const effort = async (blob: Blob) => {
      const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new Error("no video");
      const [w, h] = [await track.getDisplayWidth(), await track.getDisplayHeight()];
      let [run, sum, count] = [0, 0, 0];
      for await (const packet of new EncodedPacketSink(track).packets()) {
        run = packet.type === "key" ? 1 : run + 1;
        sum += run;
        count++;
      }
      return { width: w, height: h, frames: count, pixels: (sum / count) * w * h };
    };
    return { original: await effort(file), proxy: await effort(proxy), shares };
  },
  forget(id: string) {
    proxies.delete(id);
    shared?.reopenFootage();
  },

  /** Footage of a textured disc on a textured ground, going along a known path. */
  async wander(id: string, path: [number, number][], fps: number) {
    const canvas = new OffscreenCanvas(960, 540);
    const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat(), target });
    const source = new CanvasSource(canvas, { codec: "avc", quality: new Quality("high") });
    output.addVideoTrack(source, { frameRate: fps });
    await output.start();
    const blots = (seed: number, n: number, w: number, h: number) => {
      let s = seed;
      const next = () => {
        s = (s * 16807) % 2147483647;
        return s / 2147483647;
      };
      for (let i = 0; i < n; i++) {
        const g = Math.floor(next() * 255);
        ctx.fillStyle = `rgb(${g} ${g} ${g})`;
        ctx.fillRect(next() * w - 6, next() * h - 6, 5 + next() * 18, 5 + next() * 18);
      }
    };
    for (const [i, [x, y]] of path.entries()) {
      ctx.fillStyle = "#777";
      ctx.fillRect(0, 0, 960, 540);
      blots(7, 1500, 960, 540);
      ctx.save();
      ctx.translate(x, y);
      ctx.beginPath();
      ctx.arc(0, 0, 60, 0, 7);
      ctx.clip();
      ctx.translate(-60, -60);
      ctx.fillStyle = "#ccc";
      ctx.fillRect(0, 0, 120, 120);
      blots(91, 90, 120, 120);
      ctx.restore();
      await source.add(i / fps, 1 / fps);
    }
    await output.finalize();
    files.set(id, new Blob([target.buffer as ArrayBuffer]));
  },
  follow: (id: string, times: number[], x: number, y: number, radius: number) =>
    followPoint({ file: files.get(id) as Blob, times, x, y, radius }),

  remove: (id: string) => void files.delete(id),

  async probe(id: string) {
    try {
      return await probeMedia(files.get(id) as Blob);
    } catch (error) {
      return { error: (error as Error).message };
    }
  },
  put: (id: string, text: string) => void files.set(id, new Blob([text])),
  truncate: (from: string, id: string, share: number) => {
    const blob = files.get(from) as Blob;
    files.set(id, blob.slice(0, Math.floor(blob.size * share)));
  },

  /** For each time: the frame number shown after waiting for the footage. */
  async numbers(doc: RuneDocument, id: string, times: number[]) {
    await load(doc, id);
    const out: number[] = [];
    for (const time of times) {
      await renderer().ready(id, time);
      out.push(numberOn(draw(doc, id, time)));
    }
    return out;
  },

  /** Asks for many moments at once without waiting, then reports what the last one settles on. */
  async scrub(doc: RuneDocument, id: string, times: number[]) {
    const { missing } = await load(doc, id);
    const r = renderer();
    let arrived = 0;
    r.onFootage = () => arrived++;
    const started = performance.now();
    for (const time of times) r.render(id, time, { scale: 1 });
    const blocked = performance.now() - started;
    const last = times.at(-1) as number;
    let shown = -1;
    for (let i = 0; i < 100; i++) {
      await new Promise((done) => setTimeout(done, 30));
      r.render(id, last, { scale: 1 });
      shown = numberOn(draw(doc, id, last));
      if (i > 3) break;
    }
    r.onFootage = null;
    return { shown, arrived, blocked, missing };
  },

  async colours(doc: RuneDocument, id: string, points: [number, number][]) {
    const { missing } = await load(doc, id);
    await renderer().ready(id, 0);
    const frame = draw(doc, id, 0);
    return { missing, colours: points.map(([x, y]) => frame.at(x, y).map((v) => v * 255)) };
  },

  hdr: (id: string) => hdrOf(files.get(id) as Blob),

  async film(doc: RuneDocument, compositionId: string, format: VideoFormat) {
    const started = performance.now();
    try {
      const blob = await exportVideo({
        doc,
        compositionId,
        assets,
        scale: 1,
        format,
        quality: "standard",
      });
      const seconds = (performance.now() - started) / 1000;
      const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new Error("no video");
      const flashes: number[] = [];
      let frames = 0;
      let white = false;
      const canvas = new OffscreenCanvas(32, 18);
      const ctx = canvas.getContext("2d", {
        willReadFrequently: true,
      }) as OffscreenCanvasRenderingContext2D;
      for await (const sample of new VideoSampleSink(track).samples()) {
        sample.draw(ctx, 0, 0, 32, 18);
        // Low and left of the picture: dark in every frame but a flash.
        const pixel = ctx.getImageData(1, 12, 1, 1).data;
        const now = (pixel[0] as number) > 200 && (pixel[2] as number) > 200;
        if (now && !white) flashes.push(sample.timestamp);
        white = now;
        frames++;
        sample.close();
      }
      const heard = await hear(blob);
      return {
        seconds,
        frames,
        flashes,
        clicks: heard ? onsets(heard.data, heard.rate) : null,
        audio: heard && { codec: heard.codec, seconds: heard.data.length / heard.rate },
      };
    } catch (error) {
      return { error: (error as Error).message };
    }
  },

  /** Frames done of the export `watched` runs, for a test that interferes. */
  progress: 0,
  /** Exports a video and reads the number drawn in each of its frames. */
  async watched(doc: RuneDocument, compositionId: string, change = false) {
    const Original = VideoEncoder;
    let encoders = 0;
    if (change) {
      // The first encoder dies, and the one after it describes its pictures in another way.
      window.VideoEncoder = class extends Original {
        #fail: (error: DOMException) => void;
        #first = encoders === 0;
        #second = encoders++ === 1;
        #taken = 0;
        constructor(init: VideoEncoderInit) {
          super(init);
          this.#fail = init.error;
        }
        override configure(config: VideoEncoderConfig) {
          const codec = this.#second ? `avc1.4200${config.codec.slice(-2)}` : config.codec;
          super.configure({ ...config, codec });
        }
        override encode(frame: VideoFrame, options?: VideoEncoderEncodeOptions) {
          super.encode(frame, options);
          if (this.#first && ++this.#taken === 135) {
            this.close();
            this.#fail(new DOMException("The encoder is gone.", "EncodingError"));
          }
        }
      };
    }
    media.progress = 0;
    let back = false;
    const out = new MemoryOut();
    let restarts = 0;
    const restart = out.restart.bind(out);
    out.restart = async () => {
      restarts++;
      await restart();
    };
    // As if the film that was given up had been far longer: nothing of it may be left at the end.
    if (change) await out.write(new Uint8Array(6_000_000).fill(7), 0);
    const request = {
      doc,
      compositionId,
      assets,
      scale: 1,
      format: "mp4-h264" as const,
      quality: "high" as const,
      onProgress(done: number) {
        back ||= done < media.progress;
        media.progress = done;
      },
    };
    const type = await writeVideo(request, out).finally(() => {
      window.VideoEncoder = Original;
    });
    const blob = out.blob(type);
    // Boxes, one after another, fill the whole file.
    const view = new DataView(await blob.arrayBuffer());
    const boxes: string[] = [];
    let end = 0;
    while (end + 8 <= view.byteLength) {
      const size = view.getUint32(end);
      boxes.push(String.fromCharCode(...new Uint8Array(view.buffer, end + 4, 4)));
      end += size === 1 ? Number(view.getBigUint64(end + 8)) : Math.max(8, size);
    }
    const whole = end === view.byteLength;
    const track = await new Input({
      source: new BlobSource(blob),
      formats: ALL_FORMATS,
    }).getPrimaryVideoTrack();
    if (!track) throw new Error("no video");
    const canvas = new OffscreenCanvas(320, 180);
    const ctx = canvas.getContext("2d", {
      willReadFrequently: true,
    }) as OffscreenCanvasRenderingContext2D;
    const times: number[] = [];
    const numbers: number[] = [];
    for await (const sample of new VideoSampleSink(track).samples()) {
      sample.draw(ctx, 0, 0, 320, 180);
      const { data } = ctx.getImageData(0, 0, 320, 180);
      const at = (x: number, y: number) =>
        [0, 1, 2, 3].map(
          (c) => (data[(Math.floor(y) * 320 + Math.floor(x)) * 4 + c] as number) / 255,
        );
      numbers.push(
        numberOn({ at, width: 320, height: 180 } as unknown as Parameters<typeof numberOn>[0]),
      );
      times.push(sample.timestamp);
      sample.close();
    }
    const heard = await hear(blob);
    return {
      times,
      numbers,
      back,
      encoders,
      restarts,
      boxes,
      whole,
      sound: heard ? heard.data.length / heard.rate : 0,
    };
  },

  /** Exports the frames twice, the second time losing the graphics chip on the way. */
  async interrupted(doc: RuneDocument, compositionId: string, at: number) {
    const contexts: WebGL2RenderingContext[] = [];
    const original = OffscreenCanvas.prototype.getContext;
    OffscreenCanvas.prototype.getContext = function (this: OffscreenCanvas, ...args: never[]) {
      const context = (original as (...a: never[]) => unknown).apply(this, args);
      if (context instanceof WebGL2RenderingContext) contexts.push(context);
      return context;
    } as typeof original;
    let losses = 0;
    const run = async (lose: boolean) => {
      const blob = await exportSequence({
        doc,
        compositionId,
        assets,
        scale: 1,
        transparent: false,
        onProgress(done) {
          const lost = contexts.at(-1)?.getExtension("WEBGL_lose_context");
          if (!lose || done !== at || !lost) return;
          losses++;
          lost.loseContext();
          setTimeout(() => lost.restoreContext(), 300);
        },
      });
      return unzipSync(new Uint8Array(await blob.arrayBuffer()));
    };
    try {
      const whole = await run(false);
      const broken = await run(true);
      const names = Object.keys(whole);
      const different = names.filter((n) => {
        const [a, b] = [whole[n] as Uint8Array, broken[n]];
        return !b || a.length !== b.length || a.some((v, i) => v !== b[i]);
      });
      return { losses, frames: names.length, different };
    } finally {
      OffscreenCanvas.prototype.getContext = original;
    }
  },

  async wav(doc: RuneDocument, compositionId: string) {
    try {
      const blob = await exportSound({ doc, compositionId, assets, scale: 1 });
      const heard = await hear(blob);
      if (!heard) throw new Error("no sound");
      return {
        bytes: blob.size,
        rate: heard.rate,
        length: heard.data.length,
        clicks: onsets(heard.data, heard.rate),
      };
    } catch (error) {
      return { error: (error as Error).message };
    }
  },

  /** The offline mix: its largest sample and largest step between neighbours, and where. */
  async mix(doc: RuneDocument, compositionId: string) {
    const comp = doc.compositions?.[compositionId] as { duration: number };
    const sound = await openSoundtrack(doc, compositionId, assets, 0, comp.duration);
    let previous = 0;
    let step = 0;
    let stepAt = 0;
    let peak = 0;
    let energy = 0;
    for await (const { data, at } of sound.chunks()) {
      for (let i = 0; i < data[0].length; i++) {
        const v = data[0][i] as number;
        const d = Math.abs(v - previous);
        if (d > step) {
          step = d;
          stepAt = (at + i) / RATE;
        }
        peak = Math.max(peak, Math.abs(v));
        energy += v * v;
        previous = v;
      }
    }
    sound.close();
    return {
      missing: sound.missing,
      frames: sound.frames,
      step,
      stepAt,
      peak,
      rms: Math.sqrt(energy / sound.frames),
    };
  },

  async peaks(doc: RuneDocument, assetId: string) {
    let calls = 0;
    const result = await peaks(doc, assetId, assets, () => calls++);
    const loud: number[] = [];
    for (let i = 0; i < result.max.length; i++) {
      if ((result.max[i] as number) > 0.3 && !((result.max[i - 1] as number) > 0.3)) {
        loud.push(i / result.rate);
      }
    }
    return { loud, calls, buckets: result.max.length, loaded: result.loaded };
  },

  /**
   * Plays through a stand-in context that records what is queued, driven by a real clock, and
   * returns the stream as it would be heard.
   */
  async play(
    doc: RuneDocument,
    compositionId: string,
    from: number,
    seconds: number,
    loop?: { start: number; end: number },
  ) {
    const rate = RATE;
    const queued: { when: number; data: Float32Array }[] = [];
    const began = performance.now();
    const node = { connect() {}, disconnect() {} };
    const context = {
      sampleRate: rate,
      outputLatency: 0,
      baseLatency: 0,
      get currentTime() {
        return (performance.now() - began) / 1000;
      },
      resume: async () => {},
      createGain: () => ({
        ...node,
        gain: { setValueAtTime() {}, linearRampToValueAtTime() {} },
      }),
      createBuffer: (_: number, length: number) => {
        const data = new Float32Array(length);
        return {
          data,
          copyToChannel(source: Float32Array, channel: number) {
            if (channel === 0) data.set(source);
          },
        };
      },
      createBufferSource() {
        const source = {
          ...node,
          buffer: null as unknown as { data: Float32Array },
          start(when: number) {
            queued.push({ when, data: source.buffer.data });
          },
        };
        return source;
      },
      destination: node,
    };
    const player = createAudioPlayer({ assets, context: context as unknown as AudioContext });
    player.setDocument(doc);
    await player.play(compositionId, from, loop ? { loop } : {});
    await new Promise((done) => setTimeout(done, seconds * 1000));
    const time = player.time;
    const elapsed = context.currentTime - (queued[0]?.when ?? 0);
    player.pause();
    const first = queued[0]?.when ?? 0;
    // Buffers must follow each other to the sample.
    let gaps = 0;
    let length = 0;
    for (const q of queued) {
      if (Math.abs((q.when - first) * rate - length) > 0.01) gaps++;
      length += q.data.length;
    }
    const data = new Float32Array(length);
    let at = 0;
    for (const q of queued) {
      data.set(q.data, at);
      at += q.data.length;
    }
    let step = 0;
    for (let i = 1; i < data.length; i++) {
      step = Math.max(step, Math.abs((data[i] as number) - (data[i - 1] as number)));
    }
    player.dispose();
    // The same stretch as a film gets it: the largest difference between any two samples.
    let apart = 0;
    let loudest = 0;
    if (!loop) {
      const film = await openSoundtrack(
        doc,
        compositionId,
        assets,
        from,
        length / rate,
        undefined,
        rate,
      );
      for await (const chunk of film.chunks()) {
        const [left] = chunk.data;
        for (let i = 0; i < left.length; i++) {
          const v = data[chunk.at + i] as number;
          loudest = Math.max(loudest, Math.abs(v));
          apart = Math.max(apart, Math.abs(v - (left[i] as number)));
        }
      }
      film.close();
    }
    const clicks = onsets(data, rate);
    return { time, elapsed, gaps, step, seconds: length / rate, clicks, apart, loudest };
  },

  /** The same player on the browser's own audio device. */
  async playReal(doc: RuneDocument, compositionId: string) {
    const player = createAudioPlayer({ assets });
    player.setDocument(doc);
    await player.play(compositionId, 0);
    await new Promise((done) => setTimeout(done, 700));
    const time = player.time;
    const missing = player.missing;
    player.pause();
    const stopped = player.time;
    player.dispose();
    return { time, stopped, missing };
  },
};

export type MediaHarness = typeof media;
(window as unknown as { media: MediaHarness }).media = media;
