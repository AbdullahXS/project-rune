import type { Composition, LayerOf, RuneDocument } from "@rune/document";
import {
  emitterAt,
  FLUID_RATE,
  type FluidStep,
  type FluidStepSource,
  type FrameContent,
  fluidSettings,
  fluidStepAt,
  type Matrix,
} from "@rune/motion";
import {
  FloatType,
  HalfFloatType,
  LinearFilter,
  NearestFilter,
  RedFormat,
  RGBAFormat,
  type Texture,
  WebGLRenderTarget,
} from "three";
import { COPY } from "../gpu/glsl.ts";
import type { Gpu, Target } from "../gpu/gpu.ts";
import type { AssetStore } from "../sources/assets.ts";
import {
  type FluidGrid,
  fluidGrid,
  nearestStep,
  openEdges,
  pressureLevels,
  thinned,
} from "./grid.ts";
import * as S from "./shaders.ts";
import { fluidSourceKey, type SourceKey } from "./source-key.ts";

export type FluidContent = Extract<FrameContent, { type: "fluid" }>;

/**
 * Draws a layer that smoke comes from as it looks at composition time `time`, alone, on a buffer
 * that covers the whole fluid layer. The caller releases it. Null when it cannot be seen.
 */
export type DrawFluidSource = (
  layerId: string,
  time: number,
  width: number,
  height: number,
) => Target | null;

export interface FluidRequest {
  doc: RuneDocument;
  comp: Composition;
  layer: LayerOf<"fluid">;
  content: FluidContent;
  /** Layer pixels to pixels of the buffer drawn on. */
  matrix: Matrix;
  source: DrawFluidSource;
  /** Milliseconds this frame may spend on steps; an export has no limit. */
  patience: number;
}

/** What the cells hold together; speeds are cells per second. */
export interface FluidTotals {
  density: number;
  heat: number;
  divergence: number;
  speed: number;
  fastest: number;
  hottest: number;
}

/** Steps between kept states, to begin with. */
const INTERVAL = 30;
/** Graphics memory for kept states, and for whole flows that are no longer on screen. */
const KEPT_BYTES = 128 * 1024 * 1024;
const TOTAL_BYTES = 320 * 1024 * 1024;
const MOST_FLOWS = 8;
/** Pressure solver: V cycles, and sweeps before and after each finer grid and on the coarsest. */
const CYCLES = 2;
const COARSEST = 8;
/** Vorticity confinement at `swirl` 1. */
const CONFINE = 14;

interface Own extends Target {
  readonly bytes: number;
}
/** A flow worked out as far as step `n`. */
interface Head {
  n: number;
  state: Own;
  used: number;
}
interface Flow {
  grid: FluidGrid;
  /** Two, so a composition used twice at different times does not go back and forth. */
  heads: Head[];
  kept: Map<number, Own>;
  interval: number;
  /** Pictures of source layers that did not change from one step to the next. */
  shapes: Map<number, { look: string; target: Own }>;
  used: number;
  /** Frame in which it was last stepped. */
  stepped: number;
  busy: boolean;
}
interface Scratch {
  a: Own;
  b: Own;
  potential: Own;
  curl: Own;
  levels: { w: number; h: number; p: [Own, Own]; rhs: Own }[];
  present: Own;
  lit: Own;
}

export class FluidRenderer {
  readonly gpu: Gpu;
  /** Steps were left over for lack of time: the picture shows an earlier moment, draw again. */
  behind = false;
  /** Steps worked out since the start. */
  steps = 0;
  private readonly assets: AssetStore;
  private readonly flows = new Map<string, Flow>();
  private readonly scratches = new Map<string, Scratch>();
  private readonly keys = new WeakMap<
    LayerOf<"fluid">,
    { doc: RuneDocument; settings: string; sources: SourceKey }
  >();
  private frame = 0;
  private spent = 0;
  private last: Head | null = null;
  private lastGrid: FluidGrid | null = null;
  private renderable: boolean | null = null;

  constructor(gpu: Gpu, assets: AssetStore) {
    this.gpu = gpu;
    this.assets = assets;
  }

  /** Graphics memory held between frames, in bytes. */
  get bytes(): number {
    let sum = 0;
    for (const flow of this.flows.values()) sum += flowBytes(flow);
    for (const s of this.scratches.values()) sum += every(s).reduce((n, t) => n + t.bytes, 0);
    return sum;
  }

  /** A new picture begins: the time it may spend starts over. */
  beginFrame(): void {
    this.frame++;
    this.spent = 0;
    this.behind = false;
  }

  draw(out: Target, request: FluidRequest): void {
    // Without float buffers a flow cannot be held; the layer stays empty.
    if (!this.gpu.limits.highRange) return;
    const { field } = request.content;
    const grid = fluidGrid(field.width, field.height, field.detail);
    const key = this.keyOf(request);
    let flow = this.flows.get(key);
    if (!flow) {
      flow = {
        grid,
        heads: [],
        kept: new Map(),
        interval: INTERVAL,
        shapes: new Map(),
        used: 0,
        stepped: -1,
        busy: false,
      };
      this.flows.set(key, flow);
    }
    flow.used = this.frame;
    flow.busy = true;
    try {
      const head = this.reach(flow, request, field.steps);
      this.last = head;
      this.lastGrid = grid;
      const ahead = head.n === field.steps ? field.part / FLUID_RATE : 0;
      this.show(out, head, grid, request, ahead);
    } finally {
      flow.busy = false;
    }
    this.trim();
  }

  /** Totals of the flow drawn last, read back from the chip: for tests. */
  inspect(): FluidTotals | null {
    const { last: head, lastGrid: grid } = this;
    if (!head || !grid) return null;
    const data = this.gpu.read(head.state);
    const row = (grid.cols + 1) * 4;
    let [density, heat, divergence, speed, fastest, hottest] = [0, 0, 0, 0, 0, 0];
    for (let y = 0; y < grid.rows; y++) {
      for (let x = 0; x < grid.cols; x++) {
        const i = y * row + x * 4;
        const [u, v] = [data[i] as number, data[i + 1] as number];
        density += data[i + 2] as number;
        heat += data[i + 3] as number;
        divergence += Math.abs((data[i + 4] as number) - u + (data[i + row + 1] as number) - v);
        speed += Math.hypot(u, v);
        fastest = Math.max(fastest, Math.hypot(u, v));
        hottest = Math.max(hottest, data[i + 3] as number);
      }
    }
    const cells = grid.cols * grid.rows;
    return {
      density,
      heat,
      divergence: divergence / cells,
      speed: speed / cells,
      fastest,
      hottest,
    };
  }

  /** After a lost context: every object on the chip is gone. */
  reset(): void {
    this.flows.clear();
    this.scratches.clear();
    this.last = null;
    this.renderable = null;
  }

  dispose(): void {
    for (const flow of this.flows.values()) drop(flow);
    for (const s of this.scratches.values()) for (const t of every(s)) t.target.dispose();
    this.reset();
  }

  private keyOf({ doc, comp, layer }: FluidRequest): string {
    let known = this.keys.get(layer);
    if (known?.doc !== doc) {
      known = { doc, settings: fluidSettings(layer), sources: fluidSourceKey(doc, comp, layer) };
      this.keys.set(layer, known);
    }
    // A source drawn before its font or picture arrived must not be kept.
    const loaded = known.sources.layers.map((from) => {
      if (from.type === "text") {
        const { font, weight, italic = false } = from.props;
        return this.assets.face(doc, font.token.slice("font.".length), weight, italic)?.family;
      }
      if (from.type === "image") return this.assets.picture(doc, from.props.assetId)?.key;
      if (from.type === "vector") return this.assets.drawing(doc, from.props.assetId)?.key;
      return null;
    });
    return JSON.stringify([comp.id, layer.id, known.settings, known.sources.key, loaded]);
  }

  /** Steps a head of the flow up to `target`, or as far as there is time for. */
  private reach(flow: Flow, request: FluidRequest, target: number): Head {
    const head = this.headFor(flow, target);
    const { patience, layer, content } = request;
    const limited = Number.isFinite(patience);
    let chunk = limited ? 1 : 32;
    while (head.n < target) {
      // One step a frame at least, or a flow behind another would never arrive.
      if (limited && this.spent >= patience && flow.stepped === this.frame) break;
      const start = performance.now();
      let done = 0;
      while (done < chunk && head.n < target) {
        const step = fluidStepAt(layer.props, content.field.begin, head.n);
        this.step(flow, head, step, request);
        head.n++;
        done++;
        this.steps++;
        if (head.n % flow.interval === 0 && !flow.kept.has(head.n)) this.keep(flow, head);
      }
      flow.stepped = this.frame;
      if (head.n >= target && !limited) break;
      // Work is only queued; reading a pixel back waits until the chip has done it.
      this.wait(head.state);
      const took = performance.now() - start;
      this.spent += took;
      if (limited) {
        const each = took / Math.max(1, done);
        chunk = Math.max(1, Math.min(16, Math.floor((patience - this.spent) / each)));
      }
    }
    if (head.n < target) this.behind = true;
    head.used = this.frame;
    return head;
  }

  private headFor(flow: Flow, target: number): Head {
    const from = nearestStep(target, [...flow.heads.map((h) => h.n), ...flow.kept.keys()]);
    const there = flow.heads.find((h) => h.n === from && h.n <= target);
    if (there) return there;
    let head: Head;
    if (flow.heads.length < 2) {
      head = { n: 0, state: this.stateTarget(flow.grid), used: 0 };
      flow.heads.push(head);
    } else {
      head = flow.heads.reduce((a, b) => (a.used <= b.used ? a : b));
    }
    const kept = flow.kept.get(from);
    if (kept) this.copy(kept.texture, head.state);
    else this.gpu.clear(head.state);
    head.n = from;
    return head;
  }

  private keep(flow: Flow, head: Head) {
    const target = this.stateTarget(flow.grid);
    this.copy(head.state.texture, target);
    flow.kept.set(head.n, target);
    this.trim();
  }

  private copy(from: Texture, to: Target) {
    this.gpu.pass(COPY, { uTex: from, uOpacity: 1, uOffset: [0, 0] }, to);
  }

  private wait(state: Target) {
    const gl = this.gpu.three.getContext() as WebGL2RenderingContext;
    this.gpu.three.setRenderTarget(state.target);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, new Float32Array(4));
  }

  private step(flow: Flow, head: Head, step: FluidStep, request: FluidRequest) {
    const { gpu } = this;
    const { layer } = request;
    const { grid } = flow;
    const { cols, rows, cell } = grid;
    // Source layers first: drawing them may itself work out another flow.
    const shapes = step.sources.map((source, i) =>
      source.layerId && acts(source) ? this.shapeOf(flow, i, source.layerId, step, request) : null,
    );
    const s = this.scratch(grid);
    const walls = layer.props.walls ? 1 : 0;
    const cells = [cols, rows];
    const wind = [step.wind[0] / cell, step.wind[1] / cell];
    const shared = { uCells: cells, uWalls: walls };
    const since = step.time - request.content.field.begin;
    const longer = Math.max(layer.props.width, layer.props.height);

    gpu.pass(S.ADVECT, { ...shared, uState: head.state.texture, uWind: wind }, s.a);
    gpu.pass(
      S.CORRECT,
      { ...shared, uState: head.state.texture, uForward: s.a.texture, uWind: wind },
      s.b,
    );
    let [now, next] = [s.b, s.a];

    step.sources.forEach((source, i) => {
      const shape = shapes[i];
      if (!acts(source) || (source.layerId && !shape)) return;
      const [w, h] = source.size;
      gpu.pass(
        S.SOURCE,
        {
          uState: now.texture,
          uShape: shape ?? null,
          uCells: cells,
          uCell: cell,
          uLayer: [layer.props.width, layer.props.height],
          uFromLayer: source.layerId ? 1 : 0,
          uPosition: [...source.position],
          uRadius: [Math.abs(w) / 2, Math.abs(h) / 2],
          uGive: [source.amount, source.heat],
          uPush: [source.push[0] / cell, source.push[1] / cell],
          uWind: wind,
          uGrain: source.layerId
            ? longer / 45
            : Math.max(cell * 3, Math.min(longer / 12, Math.max(Math.abs(w), Math.abs(h)) / 3)),
          uSeed: seedAt(layer.props.seed, i + 1),
          uTime: since,
        },
        next,
      );
      [now, next] = [next, now];
    });

    if (step.turbulence > 0) {
      const grain = longer / 9;
      gpu.pass(
        S.POTENTIAL,
        { uCell: cell, uGrain: grain, uSeed: seedAt(layer.props.seed, 0), uTime: since },
        s.potential,
      );
    }
    if (step.swirl > 0) gpu.pass(S.CURL, { uState: now.texture, uCells: cells }, s.curl);
    gpu.pass(
      S.FORCES,
      {
        ...shared,
        uState: now.texture,
        uCurl: s.curl.texture,
        uPotential: s.potential.texture,
        uLift: step.lift / cell,
        uSwirl: step.swirl * CONFINE,
        // Cells per second squared for one cell of difference in the potential.
        uStir: (step.turbulence / cell) * (longer / 9 / cell),
        uKeep: [step.slow, step.fade, step.cool].map((rate) => Math.exp(-rate / FLUID_RATE)),
      },
      next,
    );
    this.project(s, next, head.state, walls);
  }

  /** Takes out of the flow what would push it together, with a fixed number of multigrid cycles. */
  private project(s: Scratch, from: Own, to: Own, walls: number) {
    const { gpu } = this;
    const { levels } = s;
    const [fine] = levels as [Scratch["levels"][number]];
    gpu.pass(S.DIVERGENCE, { uState: from.texture }, fine.rhs);
    const pressure = levels.map((l) => l.p[0]);
    const spare = levels.map((l) => l.p[1]);
    const edges = levels.map((_, k) => (walls ? [0, 0, 0, 0] : openEdges(fine.w, fine.h, k)));
    const smooth = (k: number, sweeps: number) => {
      const { w, h, rhs } = levels[k] as Scratch["levels"][number];
      for (let i = 0; i < sweeps * 2; i++) {
        const [p, out] = [pressure[k] as Own, spare[k] as Own];
        gpu.pass(
          S.SMOOTH,
          {
            uP: p.texture,
            uRhs: rhs.texture,
            uCells: [w, h],
            uEdge: edges[k] as number[],
            uColour: i & 1,
          },
          out,
        );
        [pressure[k], spare[k]] = [out, p];
      }
    };
    const deepest = levels.length - 1;
    gpu.clear(pressure[0] as Own);
    for (let cycle = 0; cycle < CYCLES; cycle++) {
      for (let k = 0; k < deepest; k++) {
        smooth(k, 1);
        const { w, h, rhs } = levels[k] as Scratch["levels"][number];
        gpu.pass(
          S.RESTRICT,
          {
            uP: (pressure[k] as Own).texture,
            uRhs: rhs.texture,
            uCells: [w, h],
            uEdge: edges[k] as number[],
          },
          (levels[k + 1] as Scratch["levels"][number]).rhs,
        );
        gpu.clear(pressure[k + 1] as Own);
      }
      smooth(deepest, COARSEST);
      for (let k = deepest - 1; k >= 0; k--) {
        const [p, out] = [pressure[k] as Own, spare[k] as Own];
        gpu.pass(
          S.PROLONG,
          {
            uP: p.texture,
            uCoarse: (pressure[k + 1] as Own).texture,
            uWalls: walls,
            uEdge: edges[k + 1] as number[],
          },
          out,
        );
        [pressure[k], spare[k]] = [out, p];
        smooth(k, 2);
      }
    }
    gpu.pass(
      S.GRADIENT,
      {
        uState: from.texture,
        uP: (pressure[0] as Own).texture,
        uCells: [fine.w, fine.h],
        uWalls: walls,
      },
      to,
    );
  }

  /** The picture of a source layer at one step; one that has not changed is not drawn again. */
  private shapeOf(
    flow: Flow,
    index: number,
    layerId: string,
    step: FluidStep,
    request: FluidRequest,
  ): Texture | null {
    const { doc, comp, layer, source } = request;
    const from = emitterAt(doc, comp, layer, layerId, step.time, 0);
    if (!from) return null;
    let look = JSON.stringify(from, function (this: { compositionId?: string }, key, value) {
      return key === "time" && this.compositionId ? undefined : value;
    });
    // Effects may move by themselves with time.
    if (look.includes('"effects":[{')) look += step.time;
    const known = flow.shapes.get(index);
    if (known?.look === look) return known.target.texture;
    const { cols, rows } = flow.grid;
    const drawn = source(layerId, step.time, cols, rows);
    if (!drawn) return null;
    const target =
      known?.target ?? this.target(cols, rows, { type: HalfFloatType, linear: true, red: false });
    this.copy(drawn.texture, target);
    this.gpu.release(drawn);
    flow.shapes.set(index, { look, target });
    return target.texture;
  }

  private show(
    out: Target,
    head: Head,
    grid: FluidGrid,
    { content, matrix, layer }: FluidRequest,
    ahead: number,
  ) {
    const { gpu } = this;
    const { look, width, height } = content.field;
    const step = head.n;
    if (step === 0) return;
    const s = this.scratch(grid);
    const cells = [grid.cols, grid.rows];
    gpu.pass(S.PRESENT_STATE, { uState: head.state.texture }, s.present);
    const angle = ((look.light?.direction ?? -90) * Math.PI) / 180;
    gpu.pass(
      S.LIGHT,
      {
        uPresent: s.present.texture,
        uCells: cells,
        uToward: [Math.cos(angle), Math.sin(angle)],
        uCover: look.cover,
      },
      s.lit,
    );
    const colours = new Float32Array(64);
    const stops = new Float32Array(16);
    look.colors.slice(0, 16).forEach((stop, i) => {
      colours.set(stop.v, i * 4);
      stops[i] = stop.t;
    });
    const { wind } = fluidStepAt(layer.props, content.field.begin, step);
    gpu.quad(
      S.DRAW,
      {
        uPresent: s.present.texture,
        uLit: s.lit.texture,
        uCells: cells,
        uCell: grid.cell,
        uLayer: [width, height],
        uWind: [wind[0] / grid.cell, wind[1] / grid.cell],
        uAhead: ahead,
        uColours: colours,
        uStops: stops,
        uCount: Math.min(16, look.colors.length),
        uByHeat: look.by === "heat" ? 1 : 0,
        uCover: look.cover,
        uGlow: look.glow,
        uLight: look.light?.amount ?? 0,
        uTint: (look.light?.color ?? [1, 1, 1, 1]).slice(0, 3),
        // Open edges fade out, so nothing ends in a straight line.
        uFeather: layer.props.walls ? 1e-3 : Math.min(width, height) * 0.06,
      },
      out,
      matrix,
      { x: -width / 2, y: -height / 2, width, height },
    );
  }

  private scratch({ cols, rows }: FluidGrid): Scratch {
    const size = `${cols}x${rows}`;
    let s = this.scratches.get(size);
    if (!s) {
      const state = { type: this.floatType(), linear: false, red: false };
      const one = { ...state, red: true };
      const soft = { type: HalfFloatType, linear: true, red: false };
      s = {
        a: this.target(cols + 1, rows + 1, state),
        b: this.target(cols + 1, rows + 1, state),
        potential: this.target(cols + 1, rows + 1, one),
        curl: this.target(cols, rows, one),
        levels: pressureLevels(cols, rows).map(([w, h]) => ({
          w,
          h,
          p: [this.target(w, h, one), this.target(w, h, one)],
          rhs: this.target(w, h, one),
        })),
        present: this.target(cols, rows, soft),
        lit: this.target(cols, rows, soft),
      };
      this.scratches.set(size, s);
    }
    return s;
  }

  private floatType() {
    this.renderable ??= Boolean(this.gpu.three.getContext().getExtension("EXT_color_buffer_float"));
    return this.renderable ? FloatType : HalfFloatType;
  }

  private stateTarget({ cols, rows }: FluidGrid): Own {
    const options = { type: this.floatType(), linear: false, red: false };
    return this.target(cols + 1, rows + 1, options);
  }

  /** Not from the pool of `Gpu`: that takes everything back at the end of a frame. */
  private target(
    width: number,
    height: number,
    options: { type: typeof FloatType | typeof HalfFloatType; linear: boolean; red: boolean },
  ): Own {
    const filter = options.linear ? LinearFilter : NearestFilter;
    const target = new WebGLRenderTarget(width, height, {
      format: options.red ? RedFormat : RGBAFormat,
      type: options.type,
      minFilter: filter,
      magFilter: filter,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    });
    const bytes = width * height * (options.red ? 1 : 4) * (options.type === FloatType ? 4 : 2);
    return { target, texture: target.texture, width, height, kind: "nearest", bytes };
  }

  /** Forgets flows long out of sight and thins the kept states, within the memory allowed. */
  private trim() {
    const idle = () =>
      [...this.flows]
        .filter(([, f]) => !f.busy && f.used < this.frame)
        .sort((a, b) => a[1].used - b[1].used);
    for (const [key, flow] of idle()) {
      if (this.flows.size <= MOST_FLOWS && this.bytes <= TOTAL_BYTES) break;
      drop(flow);
      this.flows.delete(key);
    }
    const sizes = new Set([...this.flows.values()].map((f) => `${f.grid.cols}x${f.grid.rows}`));
    for (const [size, s] of this.scratches) {
      if (sizes.has(size)) continue;
      for (const t of every(s)) t.target.dispose();
      this.scratches.delete(size);
    }
    const kept = () => {
      let sum = 0;
      for (const f of this.flows.values()) for (const t of f.kept.values()) sum += t.bytes;
      return sum;
    };
    while (kept() > KEPT_BYTES) {
      const [most] = [...this.flows.values()].sort((a, b) => b.kept.size - a.kept.size);
      if (!most?.kept.size) break;
      const gone = thinned(most.kept.keys(), most.interval);
      most.interval *= 2;
      for (const n of gone) {
        most.kept.get(n)?.target.dispose();
        most.kept.delete(n);
      }
    }
  }
}

const acts = (s: FluidStepSource) =>
  s.amount > 0 || s.heat > 0 || s.push[0] !== 0 || s.push[1] !== 0;

/** A different corner of the noise for every seed and use. */
function seedAt(seed: number, use: number): number[] {
  let x = (seed ^ Math.imul(use + 1, 0x9e3779b9)) >>> 0;
  return [0, 1, 2].map(() => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return (x >>> 16) / 256;
  });
}

const every = (s: Scratch): Own[] => [
  s.a,
  s.b,
  s.potential,
  s.curl,
  s.present,
  s.lit,
  ...s.levels.flatMap((l) => [...l.p, l.rhs]),
];

function flowBytes(flow: Flow): number {
  let sum = 0;
  for (const h of flow.heads) sum += h.state.bytes;
  for (const t of flow.kept.values()) sum += t.bytes;
  for (const s of flow.shapes.values()) sum += s.target.bytes;
  return sum;
}

function drop(flow: Flow) {
  for (const h of flow.heads) h.state.target.dispose();
  for (const t of flow.kept.values()) t.target.dispose();
  for (const s of flow.shapes.values()) s.target.target.dispose();
}
