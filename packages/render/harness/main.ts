/** Test page for Playwright: renders documents handed in from the test and reads real pixels. */

import geist from "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?url";
import type { RuneDocument } from "@rune/document";
import { unzipSync } from "fflate";
import { ALL_FORMATS, BlobSource, Input, VideoSampleSink } from "mediabunny";
import {
  composite,
  contentBounds,
  createRenderer,
  exportPicture,
  exportSequence,
  exportVideo,
  measureText,
  videoFormats,
} from "../src/index.ts";
import type { CompositionRenderer } from "../src/renderer.ts";
import type { ExportRequest, RenderAssets, RenderOptions, VideoFormat } from "../src/types.ts";
import { swirlCube } from "./cube.ts";

const assets: RenderAssets = {
  async image(id) {
    if (id === "a_missing0") return null;
    const canvas = new OffscreenCanvas(400, 300);
    const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
    const sky = ctx.createLinearGradient(0, 0, 0, 300);
    sky.addColorStop(0, "#14245c");
    sky.addColorStop(1, "#ff8a5c");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 400, 300);
    ctx.fillStyle = "#ffe9b0";
    ctx.beginPath();
    ctx.arc(280, 190, 55, 0, 7);
    ctx.fill();
    ctx.fillStyle = "#0b1020";
    ctx.beginPath();
    ctx.moveTo(0, 300);
    ctx.lineTo(120, 170);
    ctx.lineTo(210, 260);
    ctx.lineTo(300, 210);
    ctx.lineTo(400, 300);
    ctx.fill();
    return canvas.convertToBlob();
  },
  async file(id) {
    if (id === "a_look0000") return new Blob([swirlCube()]);
    // An evenly white sky of brightness 1, for checking colours.
    if (id !== "a_white000") return null;
    const head = "#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 4 +X 8\n";
    const pixels = new Uint8Array(4 * 8 * 4);
    for (let i = 0; i < pixels.length; i += 4) pixels.set([128, 128, 128, 129], i);
    return new Blob([head, pixels]);
  },
  async fontFiles(key) {
    if (key !== "display") return [];
    const bytes = new Uint8Array(await (await fetch(geist)).arrayBuffer());
    return [{ id: "geist-latin", bytes, weight: [100, 900] as const }];
  },
  async font(key) {
    if (key === "display") {
      const face = new FontFace("Geist", `url(${geist})`, { weight: "100 900" });
      document.fonts.add(await face.load());
      return { family: "Geist, sans-serif" };
    }
    if (key === "gone") return { family: "sans-serif", missing: "Gone Grotesk" };
    return { family: key === "serif" ? "Georgia, serif" : '"Segoe UI", Arial, sans-serif' };
  },
};

let shared: { canvas: HTMLCanvasElement; renderer: CompositionRenderer } | undefined;
function renderer() {
  if (!shared) {
    const canvas = document.createElement("canvas");
    document.body.append(canvas);
    shared = { canvas, renderer: createRenderer({ canvas, assets }) as CompositionRenderer };
  }
  return shared;
}

async function load(doc: RuneDocument, id: string) {
  const { renderer: r } = renderer();
  r.setDocument(doc);
  return r.prepare(id);
}

/** Premultiplied float pixels of a frame, straight from the compositing buffer. */
function frame(doc: RuneDocument, id: string, time: number, options: RenderOptions) {
  const { renderer: r } = renderer();
  const comp = doc.compositions?.[id] as { width: number; height: number };
  const width = Math.round(comp.width * options.scale);
  const height = Math.round(comp.height * options.scale);
  let data: Float32Array = new Float32Array();
  r.withFrame(id, time, options, width, height, (target, gpu) => {
    data = gpu.read(target);
  });
  return { width, height, data };
}

const base64 = async (blob: Blob) => {
  const url = await new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.readAsDataURL(blob);
  });
  return url.slice(url.indexOf(",") + 1);
};

const harness = {
  load,
  composite,
  measureText,
  contentBounds,
  videoFormats,

  limits: () => renderer().renderer.limits,

  async probe(
    doc: RuneDocument,
    id: string,
    time: number,
    options: RenderOptions,
    points: [number, number][],
  ) {
    await load(doc, id);
    const f = frame(doc, id, time, options);
    return points.map(([x, y]) => {
      const i = (y * f.width + x) * 4;
      return [...f.data.subarray(i, i + 4)];
    });
  },

  /** One channel along a row or column. */
  async line(
    doc: RuneDocument,
    id: string,
    time: number,
    options: RenderOptions,
    at: { row?: number; column?: number; channel: number },
  ) {
    await load(doc, id);
    const f = frame(doc, id, time, options);
    const n = at.row !== undefined ? f.width : f.height;
    return Array.from({ length: n }, (_, i) => {
      const x = at.row !== undefined ? i : (at.column as number);
      const y = at.row !== undefined ? at.row : i;
      return f.data[(y * f.width + x) * 4 + at.channel] as number;
    });
  },

  /** Mean and largest difference between the half-size render and the full one shrunk by half. */
  async scaleDifference(doc: RuneDocument, id: string, time: number) {
    await load(doc, id);
    const full = frame(doc, id, time, { scale: 1 });
    const half = frame(doc, id, time, { scale: 0.5 });
    let sum = 0;
    let count = 0;
    let big = 0;
    for (let y = 0; y < half.height; y++) {
      for (let x = 0; x < half.width; x++) {
        for (let c = 0; c < 4; c++) {
          let v = 0;
          for (const [dx, dy] of [
            [0, 0],
            [1, 0],
            [0, 1],
            [1, 1],
          ] as const) {
            v += full.data[((y * 2 + dy) * full.width + x * 2 + dx) * 4 + c] as number;
          }
          const d = Math.abs(v / 4 - (half.data[(y * half.width + x) * 4 + c] as number));
          sum += d;
          count++;
          if (d > 0.1) big++;
        }
      }
    }
    return { mean: sum / count, big: big / count };
  },

  /** True when the same moment gives the same pixels after other moments were drawn. */
  async deterministic(doc: RuneDocument, id: string, time: number) {
    await load(doc, id);
    const first = frame(doc, id, time, { scale: 1 }).data;
    for (const other of [0, 0.3, 0.9, 1.4]) frame(doc, id, other, { scale: 0.7 });
    const again = frame(doc, id, time, { scale: 1 }).data;
    return first.every((v, i) => v === again[i]);
  },

  /** The canvas as a PNG, as the preview shows it. */
  async png(doc: RuneDocument, id: string, time: number, options: RenderOptions) {
    await load(doc, id);
    const { canvas, renderer: r } = renderer();
    r.render(id, time, options);
    return canvas.toDataURL("image/png").split(",")[1] as string;
  },

  /** A frame with ray-traced scenes, finished; `before` is lit and thrown away first. */
  async traced(
    doc: RuneDocument,
    id: string,
    time: number,
    options: RenderOptions,
    before?: { doc: RuneDocument; time: number },
  ) {
    const { renderer: r } = renderer();
    const started = performance.now();
    let longest = 0;
    let steps = 0;
    const finish = async (d: RuneDocument, t: number, share: number) => {
      await load(d, id);
      frame(d, id, t, options);
      for (;;) {
        const began = performance.now();
        const done = await r.refine(50);
        longest = Math.max(longest, performance.now() - began);
        steps++;
        if (done >= share) return;
      }
    };
    if (before) await finish(before.doc, before.time, 0.3);
    await finish(doc, time, 1);
    const { width, height, data } = frame(doc, id, time, options);
    const { device } = r.limits;
    const took = performance.now() - started;
    return { width, height, data: Array.from(data), took, longest, steps, device };
  },

  /** Exports a ray-traced picture and says what it told on the way; stops at `stopAt`. */
  async tracedPicture(doc: RuneDocument, id: string, samples: number, stopAt = 2) {
    const control = new AbortController();
    const shares: number[] = [];
    let previews = 0;
    const started = performance.now();
    try {
      const blob = await exportPicture({
        doc,
        compositionId: id,
        assets,
        scale: 1,
        time: 0,
        transparent: false,
        traced: { samples, clean: true },
        signal: control.signal,
        onProgress(share) {
          shares.push(share);
          if (share >= stopAt) control.abort();
        },
        onPreview(picture) {
          previews++;
          picture.close();
        },
      });
      const picture = await base64(blob);
      return { shares, previews, picture, took: performance.now() - started };
    } catch (error) {
      return { shares, previews, error: (error as Error).name };
    }
  },

  /** A frame drawn before anything was loaded, the same one afterwards, and by a new renderer. */
  async late(doc: RuneDocument, id: string, options: RenderOptions) {
    const comp = doc.compositions?.[id] as { width: number; height: number };
    const read = (r: CompositionRenderer) => {
      let data: number[] = [];
      r.withFrame(id, 0, options, comp.width, comp.height, (target, gpu) => {
        data = Array.from(gpu.read(target));
      });
      return data;
    };
    const fresh = () => {
      const canvas = document.createElement("canvas");
      const made = createRenderer({ canvas, assets }) as CompositionRenderer;
      made.setDocument(doc);
      return made;
    };
    const one = fresh();
    const before = read(one);
    await one.prepare(id);
    const after = read(one);
    one.release();
    const two = fresh();
    await two.prepare(id);
    const right = read(two);
    two.release();
    return { width: comp.width, before, after, right };
  },

  /** The whole float buffer of a frame. */
  async pixels(doc: RuneDocument, id: string, time: number, options: RenderOptions) {
    await load(doc, id);
    const { width, height, data } = frame(doc, id, time, options);
    return { width, height, data: Array.from(data) };
  },

  /** True when a frame is byte for byte the same after `others` were drawn in between. */
  async sceneRepeats(
    doc: RuneDocument,
    others: RuneDocument[],
    id: string,
    time: number,
    options: RenderOptions,
  ) {
    await load(doc, id);
    const first = frame(doc, id, time, options).data;
    for (const other of [...others, doc]) {
      await load(other, id);
      frame(other, id, time * 0.37, { ...options, scale: 0.6, sceneSamples: 5 });
    }
    await load(doc, id);
    const again = new Uint32Array(frame(doc, id, time, options).data.buffer);
    return new Uint32Array(first.buffer).every((v, i) => v === again[i]);
  },

  /** Milliseconds of one still frame at `sceneSamples`, waiting for the chip. */
  async sceneTime(doc: RuneDocument, id: string, sceneSamples: number) {
    await load(doc, id);
    const { canvas, renderer: r } = renderer();
    const gl = canvas.getContext("webgl2") as WebGL2RenderingContext;
    const pixel = new Uint8Array(4);
    const once = (time: number) => {
      const start = performance.now();
      r.render(id, time, { scale: 1, sceneSamples });
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return performance.now() - start;
    };
    // The first compiles programs and filters the environment.
    once(0);
    const times = [1 / 30, 2 / 30, 3 / 30].map(once).sort((a, b) => a - b);
    return { milliseconds: times[1] as number, device: r.limits.device };
  },

  /** Graphics memory after each of `frames` frames of changing documents. */
  async sceneMemory(docs: RuneDocument[], id: string, frames: number) {
    const held: number[] = [];
    for (let i = 0; i < frames; i++) {
      const doc = docs[i % docs.length] as RuneDocument;
      await load(doc, id);
      frame(doc, id, (i % 30) / 30, { scale: 1 });
      const { buffers, sources, scenes } = renderer().renderer.memory;
      held.push(buffers + sources + scenes);
    }
    return held;
  },

  /** The straight 8-bit colour of pixels of an exported picture. */
  async transparentPicture(doc: RuneDocument, id: string) {
    const blob = await exportPicture({
      doc,
      compositionId: id,
      assets,
      scale: 1,
      time: 0,
      transparent: true,
    });
    return base64(blob);
  },

  /** Median milliseconds of `render` plus waiting for the chip to finish. */
  async time(doc: RuneDocument, id: string, frames: number, samples: number) {
    await load(doc, id);
    const { canvas, renderer: r } = renderer();
    const gl = canvas.getContext("webgl2") as WebGL2RenderingContext;
    const pixel = new Uint8Array(4);
    const times: number[] = [];
    for (let i = 0; i < frames + 5; i++) {
      const start = performance.now();
      r.render(id, i / 30, { scale: 1, samples });
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      if (i >= 5) times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    return {
      median: times[times.length >> 1] as number,
      worst: times.at(-1) as number,
      device: r.limits.device,
      maxSize: r.limits.maxSize,
    };
  },

  /** Loses the graphics context and waits for the renderer to come back. */
  async loseContext(doc: RuneDocument, id: string) {
    await load(doc, id);
    const { canvas, renderer: r } = renderer();
    const before = frame(doc, id, 0, { scale: 1 }).data;
    const gl = canvas.getContext("webgl2") as WebGL2RenderingContext;
    const lose = gl.getExtension("WEBGL_lose_context") as WEBGL_lose_context;
    const restored = new Promise<void>((resolve) => {
      r.onRestored = resolve;
    });
    lose.loseContext();
    await new Promise((resolve) => setTimeout(resolve, 100));
    r.render(id, 0, { scale: 1 });
    lose.restoreContext();
    await restored;
    const after = frame(doc, id, 0, { scale: 1 }).data;
    let worst = 0;
    for (let i = 0; i < before.length; i++) {
      worst = Math.max(worst, Math.abs((before[i] as number) - (after[i] as number)));
    }
    return worst;
  },

  async video(
    doc: RuneDocument,
    compositionId: string,
    format: VideoFormat,
    at: [number, number][],
    scale = 1,
    transparent = false,
  ) {
    const progress: number[] = [];
    const blob = await exportVideo({
      doc,
      compositionId,
      assets,
      scale,
      format,
      transparent,
      quality: "high",
      onProgress: (done) => progress.push(done),
    });
    const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error("no video track");
    const sink = new VideoSampleSink(track);
    const stamps: number[] = [];
    const colors: number[][][] = [];
    let space: unknown;
    for await (const sample of sink.samples()) {
      stamps.push(sample.timestamp);
      space = sample.colorSpace.toJSON();
      const canvas = new OffscreenCanvas(sample.displayWidth, sample.displayHeight);
      const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
      sample.draw(ctx, 0, 0);
      colors.push(at.map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data]));
      sample.close();
    }
    return {
      type: blob.type,
      size: blob.size,
      width: await track.getDisplayWidth(),
      height: await track.getDisplayHeight(),
      stamps,
      colors,
      space,
      progress,
    };
  },

  /** A whole film as a file, and how long it took. */
  async film(doc: RuneDocument, compositionId: string, format: VideoFormat) {
    const start = performance.now();
    const blob = await exportVideo({
      doc,
      compositionId,
      assets,
      scale: 1,
      format,
      quality: "high",
    });
    return { seconds: (performance.now() - start) / 1000, data: await base64(blob) };
  },

  /** Draws a second of a film as an export does; the most graphics memory held on the way. */
  async memory(doc: RuneDocument, id: string) {
    await load(doc, id);
    const { renderer: r } = renderer();
    let buffers = 0;
    for (let i = 0; i < 30; i++) {
      frame(doc, id, i / 30, { scale: 1 });
      buffers = Math.max(buffers, r.memory.buffers);
    }
    return buffers;
  },

  /** The most graphics memory held while every frame of a film is drawn at full size. */
  async peak(doc: RuneDocument, id: string) {
    await load(doc, id);
    const { renderer: r } = renderer();
    const comp = doc.compositions?.[id] as { duration: number; fps: number };
    const most = { buffers: 0, sources: 0, total: 0 };
    for (let i = 0; i < Math.round(comp.duration * comp.fps); i++) {
      frame(doc, id, i / comp.fps, { scale: 1 });
      const { buffers, sources } = r.memory;
      most.buffers = Math.max(most.buffers, buffers);
      most.sources = Math.max(most.sources, sources);
      most.total = Math.max(most.total, buffers + sources);
    }
    return most;
  },

  /** Share of pixels that differ visibly between two documents. */
  async difference(a: RuneDocument, b: RuneDocument, id: string, time: number) {
    await load(a, id);
    const one = frame(a, id, time, { scale: 1 }).data;
    await load(b, id);
    const two = frame(b, id, time, { scale: 1 }).data;
    let big = 0;
    for (let i = 0; i < one.length; i++) {
      if (Math.abs((one[i] as number) - (two[i] as number)) > 0.15) big++;
    }
    return big / one.length;
  },

  /** Aborts after two frames; reports what was thrown and how many frames ran. */
  async abort(doc: RuneDocument, compositionId: string, format: VideoFormat) {
    const controller = new AbortController();
    let frames = 0;
    try {
      await exportVideo({
        doc,
        compositionId,
        assets,
        scale: 1,
        format,
        quality: "standard",
        signal: controller.signal,
        onProgress: (done) => {
          frames = done;
          if (done === 2) controller.abort();
        },
      });
      return { name: "none", frames };
    } catch (error) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      return { name: (error as Error).name, frames };
    }
  },

  async picture(doc: RuneDocument, compositionId: string, scale: number, at: [number, number][]) {
    const request: ExportRequest = { doc, compositionId, assets, scale };
    const blob = await exportPicture({ ...request, time: 0, transparent: true });
    const bitmap = await createImageBitmap(blob, { premultiplyAlpha: "none" });
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
    ctx.drawImage(bitmap, 0, 0);
    return {
      width: bitmap.width,
      height: bitmap.height,
      colors: at.map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data]),
    };
  },

  async sequence(doc: RuneDocument, compositionId: string, start = 0) {
    const blob = await exportSequence({
      doc,
      compositionId,
      assets,
      scale: 1,
      transparent: false,
      range: { start, end: 0.2 },
    });
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    return Promise.all(
      Object.entries(files).map(async ([name, data]) => ({
        name,
        signature: [...data.subarray(1, 4)].map((c) => String.fromCharCode(c)).join(""),
        digest: [...new Uint8Array(await crypto.subtle.digest("SHA-256", data.slice()))].join(","),
      })),
    );
  },

  async failure(doc: RuneDocument, compositionId: string, scale: number) {
    try {
      await exportPicture({ doc, compositionId, assets, scale, time: 0, transparent: false });
      return null;
    } catch (error) {
      const e = error as Error & { code?: string };
      return { name: e.name, code: e.code, message: e.message };
    }
  },

  async base64Picture(doc: RuneDocument, compositionId: string) {
    const request: ExportRequest = { doc, compositionId, assets, scale: 1 };
    return base64(await exportPicture({ ...request, time: 0, transparent: false }));
  },
};

export type Harness = typeof harness;
Object.assign(window, { harness });
