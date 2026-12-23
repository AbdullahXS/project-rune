/** Test page for fluid layers: renderers that can be thrown away, and frames to compare. */
import type { RuneDocument } from "@rune/document";
import type { FluidTotals } from "../src/fluid/fluid-renderer.ts";
import { createRenderer } from "../src/index.ts";
import type { CompositionRenderer } from "../src/renderer.ts";
import type { RenderAssets, RenderOptions } from "../src/types.ts";

const assets: RenderAssets = {
  image: async () => null,
  font: async (key) => ({
    family: key === "serif" ? "Georgia, serif" : '"Segoe UI", Arial, sans-serif',
  }),
};

let renderer: CompositionRenderer | undefined;
const frames = new Map<string, { width: number; height: number; data: Float32Array }>();

function current() {
  if (!renderer) {
    const canvas = document.createElement("canvas");
    renderer = createRenderer({ canvas, assets }) as CompositionRenderer;
  }
  return renderer;
}

async function load(doc: RuneDocument) {
  const r = current();
  r.setDocument(doc);
  await r.prepare("k_main0000");
  return r;
}

function draw(r: CompositionRenderer, doc: RuneDocument, time: number, options: RenderOptions) {
  const comp = doc.compositions?.k_main0000 as { width: number; height: number };
  const width = Math.round(comp.width * options.scale);
  const height = Math.round(comp.height * options.scale);
  let data: Float32Array = new Float32Array();
  r.withFrame("k_main0000", time, options, width, height, (target, gpu) => {
    data = gpu.read(target);
  });
  return { width, height, data };
}

/** `fluids` is private to the renderer; the tests read its counter and totals. */
const fluids = (r: CompositionRenderer) =>
  (
    r as unknown as {
      fluids: {
        steps: number;
        bytes: number;
        inspect(): FluidTotals | null;
      };
    }
  ).fluids;

const fluid = {
  /** Forgets every state: the next frame starts from step 0. */
  fresh() {
    renderer?.release();
    renderer = undefined;
  },

  async frame(doc: RuneDocument, time: number, name: string, options: Partial<RenderOptions> = {}) {
    const r = await load(doc);
    const before = fluids(r).steps;
    frames.set(name, draw(r, doc, time, { scale: 1, ...options }));
    return { behind: r.behind, steps: fluids(r).steps - before, bytes: fluids(r).bytes };
  },

  /** Draws every frame of 24 a second up to `time`, keeping the last. */
  async play(doc: RuneDocument, time: number, name: string, fps = 24) {
    const r = await load(doc);
    for (let i = 0; i / fps < time - 1e-9; i++) draw(r, doc, i / fps, { scale: 1 });
    frames.set(name, draw(r, doc, time, { scale: 1 }));
  },

  /** How many numbers of two frames differ in their bits. */
  differ(a: string, b: string) {
    const one = new Uint32Array((frames.get(a) as { data: Float32Array }).data.buffer);
    const two = new Uint32Array((frames.get(b) as { data: Float32Array }).data.buffer);
    let count = one.length === two.length ? 0 : one.length;
    for (let i = 0; i < one.length; i++) if (one[i] !== two[i]) count++;
    return count;
  },

  /** Mean of each channel over a rectangle. */
  mean(name: string, x = 0, y = 0, w?: number, h?: number) {
    const f = frames.get(name) as { width: number; height: number; data: Float32Array };
    const [wide, high] = [w ?? f.width - x, h ?? f.height - y];
    const sum = [0, 0, 0, 0];
    for (let j = y; j < y + high; j++) {
      for (let i = x; i < x + wide; i++) {
        for (let c = 0; c < 4; c++) {
          sum[c] = (sum[c] as number) + (f.data[(j * f.width + i) * 4 + c] as number);
        }
      }
    }
    return sum.map((v) => v / (wide * high));
  },

  peak(name: string) {
    let most = 0;
    for (const v of (frames.get(name) as { data: Float32Array }).data) most = Math.max(most, v);
    return most;
  },

  inspect: () => fluids(current()).inspect(),

  /** Loses the graphics context and waits for the renderer to come back. */
  async lose() {
    const r = current();
    const gl = (r.canvas as HTMLCanvasElement).getContext("webgl2") as WebGL2RenderingContext;
    const context = gl.getExtension("WEBGL_lose_context") as WEBGL_lose_context;
    const restored = new Promise<void>((resolve) => {
      r.onRestored = resolve;
    });
    context.loseContext();
    await new Promise((resolve) => setTimeout(resolve, 100));
    context.restoreContext();
    await restored;
  },

  async png(doc: RuneDocument, time: number) {
    const r = await load(doc);
    const start = performance.now();
    r.render("k_main0000", time, { scale: 1 });
    const data = (r.canvas as HTMLCanvasElement).toDataURL("image/png").split(",")[1] as string;
    return { data, milliseconds: performance.now() - start, device: r.limits.device };
  },
};

export type Fluid = typeof fluid;
Object.assign(window, { fluid });
