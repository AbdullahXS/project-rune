/**
 * The drawing steps of a PDF page as elements: text as words, paths as drawings, pictures as
 * pictures. The steps come from pdf.js, already decoded; nothing in here runs or fetches anything.
 */
import {
  type Gradient,
  type IdFactory,
  PathDataSchema,
  type VectorAsset,
  type VectorNode,
} from "@rune/document";
import {
  applyMatrix,
  assetBounds,
  type Cut,
  cutOf,
  cutPath,
  formatNumber,
  IDENTITY,
  invert,
  lies,
  type Matrix,
  maskPolygon,
  multiply,
  parseColor,
  parsePath,
  type Rgba,
  toCssGradient,
  toHex,
} from "@rune/graphics";
import { outlineStroke } from "@rune/graphics/boolean";
import { withOpacity } from "../colour.ts";
import { assemble, type Letters } from "../lines.ts";
import { readFontName } from "../names.ts";
import {
  around,
  type Box,
  CannotOpen,
  type GroupPart,
  type Part,
  type PicturePart,
  type Pictures,
  type Report,
  room,
} from "../parts.ts";
import { placed } from "../place.ts";
import { estimate, type Measure } from "../widths.ts";
import { type Figure, paintMesh } from "./mesh.ts";

/** Names of the steps, as `OPS` of pdf.js has them. */
export type Ops = Record<string, number>;
export interface Steps {
  fnArray: ArrayLike<number>;
  argsArray: ArrayLike<unknown>;
}
export interface PageInput {
  steps: Steps;
  ops: Ops;
  /** From the units of the page to page pixels. */
  matrix: Matrix;
  width: number;
  height: number;
  /** A thing the steps speak of by name: a picture, a font, a gradient, the outline of a letter. */
  find: (id: string) => unknown;
  /** Whether a layer of the file is shown. */
  shows?: ((layer: unknown) => boolean) | undefined;
}
/** What only drawing can show: painted through a mask of many tones. It becomes a picture. */
export interface Island {
  part: PicturePart;
  /** Steps it takes, from and to with the last one included; the mask comes first. */
  steps: [number, number][];
}
export interface PageOptions {
  ids: IdFactory;
  report: Report;
  pictures: Pictures;
  measure?: Measure | undefined;
  /** Takes the parts that have to be drawn. Without it their masks are left out. */
  islands?: Island[] | undefined;
}

const LIMITS = {
  steps: 600_000,
  shapes: 20_000,
  letters: 400_000,
  depth: 12,
  tiles: 2500,
  pixels: 300_000_000,
  side: 16_384,
  path: 200_000,
  cutTime: 10_000,
  islands: 40,
};
/** More loose drawings than this on one page are put together. */
const MAX_DRAWINGS = 250;
const MAX_SHAPES_EACH = 4000;

interface Font {
  name?: string;
  loadedName?: string;
  bold?: boolean;
  black?: boolean;
  italic?: boolean;
  vertical?: boolean;
  isType3Font?: boolean;
  isMonospace?: boolean;
  isSerifFont?: boolean;
  fontMatrix?: number[];
  charProcOperatorList?: Record<string, Steps>;
}
interface Glyph {
  fontChar: string;
  unicode: string;
  width: number;
  vmetric?: number[] | null;
  isSpace?: boolean;
  operatorListId?: string;
}
interface Pixels {
  width: number;
  height: number;
  kind?: number;
  data?: Uint8Array | Uint8ClampedArray | string | null;
}
type Ink =
  | { kind: "plain"; color: string }
  | { kind: "shading"; ir: unknown[]; matrix: Matrix }
  | { kind: "tiles"; args: unknown[]; base: Matrix };

interface State {
  ctm: Matrix;
  cuts: readonly Cut[];
  fill: Ink;
  stroke: Ink;
  fillAlpha: number;
  strokeAlpha: number;
  blend: string;
  /** Fades out what is painted. */
  fade: Fade | null;
  lineWidth: number;
  cap: "butt" | "round" | "square";
  join: "miter" | "round" | "bevel";
  dash: number[];
  font: Font | null;
  fontSize: number;
  letterSpace: number;
  wordSpace: number;
  stretch: number;
  leading: number;
  rise: number;
  mode: number;
  text: Matrix;
  x: number;
  y: number;
  lineX: number;
  lineY: number;
}
/** What a mask that is painted itself comes to, as far as an element can have it. */
interface Fade {
  gradient?: Gradient;
  box?: Box;
  even?: number;
  /** The steps that paint a mask no element can have. */
  steps?: [number, number];
}
interface Shape {
  node: Extract<VectorNode, { type: "path" }>;
  box: Box;
  blend: string;
}
type Item =
  | { kind: "shape"; shape: Shape }
  | { kind: "letters"; letters: Letters }
  | { kind: "part"; part: Part };

const BLENDS = new Set(
  "multiply screen overlay darken lighten color-dodge color-burn hard-light soft-light difference exclusion hue saturation color luminosity".split(
    " ",
  ),
);
const overlaps = (a: Box, b: Box, slack: number) =>
  a.x < b.x + b.width + slack &&
  b.x < a.x + a.width + slack &&
  a.y < b.y + b.height + slack &&
  b.y < a.y + a.height + slack;
const numbers = (v: unknown): number[] =>
  v && typeof v === "object" && "length" in v ? Array.from(v as ArrayLike<number>, Number) : [];
const asMatrix = (v: unknown): Matrix => {
  const n = numbers(v);
  return n.length === 6 && n.every(Number.isFinite) ? (n as unknown as Matrix) : IDENTITY;
};
const scaleOf = (m: Matrix) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
const rectPath = (r: ArrayLike<number>, m: Matrix) => {
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = Array.from(r);
  const p = [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ].map(([x, y]) => applyMatrix(m, { x: x as number, y: y as number }));
  return `M${p.map((q) => `${formatNumber(q.x)} ${formatNumber(q.y)}`).join("L")}Z`;
};
/** Letters a person can read, not places of a private table. */
const readable = (text: string) =>
  // biome-ignore lint/suspicious/noControlCharactersInRegex: broken fonts give just these.
  text !== "" && !/[\u0000-\u0008\u000e-\u001f\ue000-\uf8ff\ufffd]/.test(text);

export function readObjects(page: PageInput, options: PageOptions): Part[] {
  const { ops, find } = page;
  const { report, pictures, ids } = options;
  const measure = options.measure ?? estimate;
  const stepName = new Map(Object.entries(ops).map(([name, code]) => [code, name]));
  let steps = 0;
  let shapes = 0;
  let lettersRead = 0;
  let pixels = 0;
  let cutting = 0;
  const seen = new Map<unknown, string>();

  const start = (ctm: Matrix, cuts: readonly Cut[]): State => ({
    ctm,
    cuts,
    fill: { kind: "plain", color: "#000000" },
    stroke: { kind: "plain", color: "#000000" },
    fillAlpha: 1,
    strokeAlpha: 1,
    blend: "normal",
    fade: null,
    lineWidth: 1,
    cap: "butt",
    join: "miter",
    dash: [],
    font: null,
    fontSize: 0,
    letterSpace: 0,
    wordSpace: 0,
    stretch: 1,
    leading: 0,
    rise: 0,
    mode: 0,
    text: IDENTITY,
    x: 0,
    y: 0,
    lineX: 0,
    lineY: 0,
  });

  const drawnHere = new Map<Part, Island>();
  /** Puts a picture where something is painted through a mask; the next piece may join it. */
  const island = (
    items: Item[],
    last: Item | undefined,
    box: Box,
    blend: string,
    steps: Island["steps"],
  ) => {
    const x = Math.max(0, box.x);
    const y = Math.max(0, box.y);
    const width = Math.min(page.width, box.x + box.width) - x;
    const height = Math.min(page.height, box.y + box.height) - y;
    if (width < 0.05 || height < 0.05) return;
    const here = { x, y, width, height };
    const list = options.islands ?? [];
    const joined = last?.kind === "part" && drawnHere.get(last.part);
    // What one mask covers is one picture; so are shadows that touch.
    const near =
      joined &&
      (joined.steps.includes(steps[0] as [number, number]) || overlaps(joined.part.box, here, 1));
    if (
      joined &&
      joined.part.blend === (blend === "normal" ? undefined : blend) &&
      (near || list.length >= LIMITS.islands)
    ) {
      joined.part.box = around([joined.part.box, here]);
      joined.steps.push(...steps);
      return;
    }
    if (list.length >= LIMITS.islands) {
      report.dropped("Some parts that fade out were left out");
      return;
    }
    const part: PicturePart = {
      kind: "picture",
      name: "Picture",
      box: here,
      picture: `f${list.length + 1}-${ids("a")}`,
      ...(blend !== "normal" && { blend }),
    };
    const made = { part, steps };
    list.push(made);
    drawnHere.set(part, made);
    report.changed("Parts that fade out became pictures");
    items.push({ kind: "part", part });
  };

  /** Runs steps and gives what they paint, from the bottom up. */
  const run = (list: Steps, first: State, depth: number): Item[] => {
    if (depth > LIMITS.depth) {
      report.dropped("Drawings nested too deeply were left out");
      return [];
    }
    let items: Item[] = [];
    let s: State = { ...first };
    const saved: State[] = [];
    /** The base of patterns, which is that of the form around them. */
    let base = first.ctm;
    const bases: Matrix[] = [];
    let pendingClip: "nonzero" | "evenodd" | null = null;
    const shown: boolean[] = [];
    const visible = () => shown.every(Boolean);
    const groups: {
      items: Item[];
      state: State;
      smask: boolean;
      marks: number;
      from: number;
    }[] = [];
    let lastMask: Fade | null | undefined = null;

    // ── paint ────────────────────────────────────────────────────────────────
    const shadingOf = (
      ink: Extract<Ink, { kind: "shading" }>,
      alpha: number,
      box: Box,
    ): { gradient: Gradient | null; first: string } | null => {
      const [kind, type, , stops, p0, p1, r0, r1] = ink.ir;
      if (kind !== "RadialAxial") return null;
      const a = numbers(p0);
      const b = numbers(p1);
      let list = (stops as [number, string][]).map(([offset, color]) => {
        const c = parseColor(color) ?? { r: 0, g: 0, b: 0, a: 1 };
        return { offset, color: { ...c, a: c.a * alpha } as Rgba };
      });
      const paint = list[0] ? toHex(list[0].color) : "#000000";
      let [cx, cy, r] = [b[0] ?? 0, b[1] ?? 0, Number(r1) || 0];
      if (type === "radial") {
        let inner = Number(r0) || 0;
        if (inner > r) {
          [cx, cy] = [a[0] ?? 0, a[1] ?? 0];
          [r, inner] = [inner, r];
          list = list.map((x) => ({ ...x, offset: 1 - x.offset })).reverse();
        }
        // The inner circle is where the first colour ends.
        if (inner > 0 && r > 0)
          list = list.map((x) => ({ ...x, offset: (inner + x.offset * (r - inner)) / r }));
        const apart = Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[1] ?? 0) - (b[1] ?? 0));
        if (apart > 0.1 * r) report.changed("Round gradients with a moved middle became even ones");
      }
      const gradient = toCssGradient(
        {
          type: type === "radial" ? "radial" : "linear",
          stops: list,
          x1: a[0] ?? 0,
          y1: a[1] ?? 0,
          x2: b[0] ?? 0,
          y2: b[1] ?? 0,
          cx,
          cy,
          r,
        },
        ink.matrix,
        box,
        (w) => report.changed(w),
      );
      return { gradient, first: paint };
    };
    /** The one colour of an ink where only one is possible. */
    const plain = (ink: Ink, alpha: number, what: string): string => {
      if (ink.kind === "plain")
        return ink.color === "transparent" ? ink.color : withOpacity(ink.color, alpha);
      if (ink.kind === "shading" && ink.ir[0] === "RadialAxial") {
        report.changed(`${what} with a gradient have one colour now`);
        const stops = ink.ir[3] as [number, string][];
        return withOpacity(stops[Math.floor(stops.length / 2)]?.[1] ?? "#000000", alpha);
      }
      report.changed(`${what} with a pattern have one colour now`);
      return withOpacity(
        ink.kind === "tiles" && typeof ink.args[1] === "string" ? ink.args[1] : "#808080",
        alpha,
      );
    };

    const push = (node: Shape["node"], blend = s.blend) => {
      if (++shapes > LIMITS.shapes)
        throw new CannotOpen(
          "This page has more shapes than can be opened as objects. Open it as a picture.",
        );
      const box = boundsOf(node);
      if (box) items.push({ kind: "shape", shape: { node, box, blend } });
    };
    const boundsOf = (node: Shape["node"]): Box | null => {
      const asset = { viewBox: [0, 0, 1, 1], nodes: { [node.id]: node }, rootIds: [node.id] };
      const found = assetBounds(asset as unknown as VectorAsset);
      if (!found) return null;
      const reach = node.stroke
        ? ((node.strokeWidth ?? 1) / 2) * (node.strokeLinejoin === "miter" ? 1.5 : 1)
        : 0;
      return {
        x: found.x - reach,
        y: found.y - reach,
        width: found.width + 2 * reach,
        height: found.height + 2 * reach,
      };
    };
    const fresh = (d: string): Shape["node"] => ({ id: ids("v"), type: "path", d, fill: "none" });
    /** Cuts to what the clips leave. Null: nothing, "whole": all of it. */
    const cutTo = (d: string, evenodd: boolean, box: Box): string | null | "whole" => {
      const across: Cut[] = [];
      for (const cut of s.cuts) {
        const how = lies(box, cut, 0.02);
        if (how === "outside") return null;
        if (how === "across") across.push(cut);
      }
      if (across.length === 0) return "whole";
      if (cutting > LIMITS.cutTime) {
        report.dropped("Some shapes are no longer cut at the edge of their frame");
        return "whole";
      }
      const from = Date.now();
      try {
        return cutPath(d, evenodd, across) || null;
      } catch {
        return "whole";
      } finally {
        cutting += Date.now() - from;
      }
    };
    const fits = (d: string) => {
      if (d.length <= LIMITS.path && PathDataSchema.safeParse(d).success) return true;
      report.dropped("Shapes with too many points were left out");
      return false;
    };

    const fillPath = (path: string, evenodd: boolean, ink: Ink = s.fill, alpha = s.fillAlpha) => {
      if (ink.kind === "plain" && ink.color === "transparent") return;
      const node = fresh(path);
      const whole = boundsOf(node);
      if (!whole) return;
      const cut = cutTo(path, evenodd, whole);
      if (cut === null) return;
      const d = cut === "whole" ? path : cut;
      if (!fits(d)) return;
      node.d = d;
      if (evenodd && cut === "whole") node.fillRule = "evenodd";
      const faded = alpha * (s.fade?.even ?? 1);
      if (ink.kind === "plain") {
        node.fill = withOpacity(ink.color, faded);
        const made = s.fade?.gradient && fadeInto(ink.color, alpha, s.fade.gradient);
        if (made) node.fillGradient = made;
        push(node);
        return;
      }
      const box = boundsOf(node) ?? whole;
      if (ink.kind === "shading") {
        const made = shadingOf(ink, faded, box);
        if (made) {
          node.fill = made.first;
          if (made.gradient)
            node.fillGradient = s.fade?.gradient
              ? fadeBoth(made.gradient, s.fade.gradient)
              : made.gradient;
          push(node);
        } else meshIn(ink, d, box, faded);
        return;
      }
      tilesIn(ink, d, evenodd && cut === "whole", box, faded);
    };

    /** One colour that fades as the mask does. */
    const fadeInto = (color: string, alpha: number, mask: Gradient): Gradient => ({
      ...mask,
      stops: mask.stops.map((stop) => ({
        ...stop,
        color: withOpacity(color, alpha * light(stop.color as string)),
      })),
    });
    const fadeBoth = (paint: Gradient, mask: Gradient): Gradient => {
      const same =
        paint.type === mask.type && Math.abs((paint.angle ?? 180) - (mask.angle ?? 180)) < 2;
      if (!same) {
        report.changed("A gradient that also fades out is only a gradient now");
        return paint;
      }
      const at = [...new Set([...paint.stops, ...mask.stops].map((x) => x.at ?? 0))]
        .sort((a, b) => a - b)
        .slice(0, 8);
      return {
        ...paint,
        stops: at.map((p) => ({
          at: p,
          color: withOpacity(colourAt(paint, p), light(colourAt(mask, p))),
        })),
      };
    };

    // ── patterns ─────────────────────────────────────────────────────────────
    const meshIn = (ink: Extract<Ink, { kind: "shading" }>, d: string, box: Box, alpha: number) => {
      if (ink.ir[0] !== "Mesh") {
        report.dropped("Colours of a kind that cannot be read were left out");
        return;
      }
      const inside = {
        x: Math.max(0, box.x),
        y: Math.max(0, box.y),
        width: Math.min(page.width, box.x + box.width) - Math.max(0, box.x),
        height: Math.min(page.height, box.y + box.height) - Math.max(0, box.y),
      };
      if (inside.width < 0.5 || inside.height < 0.5) return;
      const k = Math.min(2, 1600 / Math.max(inside.width, inside.height));
      const width = Math.max(1, Math.round(inside.width * k));
      const height = Math.max(1, Math.round(inside.height * k));
      const rgba = paintMesh(
        ink.ir[2] as ArrayLike<number>,
        ink.ir[3] as ArrayLike<number>,
        ink.ir[4] as Figure[],
        (x, y) => applyMatrix(ink.matrix, { x, y }),
        inside,
        width,
        height,
      );
      const key = store({ width, height, rgba }, rgba);
      const points = maskPolygon([parsePath(d)], inside);
      items.push({
        kind: "part",
        part: {
          kind: "picture",
          name: "Colours",
          box: inside,
          ...(alpha < 0.999 && { opacity: alpha }),
          ...(points && { clip: points }),
          picture: key,
        },
      });
      report.changed("Colour meshes became pictures");
    };

    const tilesIn = (
      ink: Extract<Ink, { kind: "tiles" }>,
      d: string,
      evenodd: boolean,
      box: Box,
      alpha: number,
    ) => {
      const [, color, list, own, frame, xStep, yStep, paintType] = ink.args;
      const m = multiply(ink.base, asMatrix(own));
      const f = numbers(frame);
      const [stepX, stepY] = [Math.abs(Number(xStep)), Math.abs(Number(yStep))];
      const back = invert(m);
      const cut = cutOf(d, evenodd);
      if (!back || !cut || !(stepX > 0 && stepY > 0) || f.length !== 4) return;
      const corners = [
        [box.x, box.y],
        [box.x + box.width, box.y],
        [box.x, box.y + box.height],
        [box.x + box.width, box.y + box.height],
      ].map(([x, y]) => applyMatrix(back, { x: x as number, y: y as number }));
      const from = {
        x: Math.floor((Math.min(...corners.map((c) => c.x)) - (f[2] as number)) / stepX),
        y: Math.floor((Math.min(...corners.map((c) => c.y)) - (f[3] as number)) / stepY),
      };
      const to = {
        x: Math.ceil((Math.max(...corners.map((c) => c.x)) - (f[0] as number)) / stepX),
        y: Math.ceil((Math.max(...corners.map((c) => c.y)) - (f[1] as number)) / stepY),
      };
      const count = (to.x - from.x + 1) * (to.y - from.y + 1);
      if (!(count > 0 && count <= LIMITS.tiles)) {
        const node = fresh(d);
        node.fill = plain(ink, alpha, "Shapes");
        push(node);
        return;
      }
      for (let y = from.y; y <= to.y; y++) {
        for (let x = from.x; x <= to.x; x++) {
          const at = multiply(m, [1, 0, 0, 1, x * stepX, y * stepY]);
          const tile = cutOf(rectPath(f, at), false);
          if (!tile || lies(tile.box, cut) === "outside") continue;
          const state = start(at, lies(tile.box, cut) === "inside" ? [tile] : [tile, cut]);
          if (paintType === 2 && typeof color === "string") {
            state.fill = { kind: "plain", color };
            state.stroke = { kind: "plain", color };
          }
          state.fillAlpha = alpha;
          state.strokeAlpha = alpha;
          items.push(...run(list as Steps, state, depth + 1));
        }
      }
    };

    // ── outlines ─────────────────────────────────────────────────────────────
    const strokePath = (path: string, m: Matrix) => {
      const ink = s.stroke;
      if (ink.kind === "plain" && ink.color === "transparent") return;
      const alpha = s.strokeAlpha * (s.fade?.even ?? 1);
      // A line of no width is as thin as the paper allows, which is a hair here.
      const width = Math.min(1000, Math.max(0.35, s.lineWidth * scaleOf(m)));
      const node = fresh(path);
      node.strokeWidth = Math.round(width * 1000) / 1000;
      node.strokeLinecap = s.cap;
      node.strokeLinejoin = s.join;
      const dash = s.dash.map((v) => Math.min(1000, Math.abs(v) * scaleOf(m)));
      if (dash.length > 0 && dash.some((v) => v > 0)) {
        node.strokeDash = (dash.length % 2 ? [...dash, ...dash] : dash).slice(0, 6);
      }
      node.stroke = "#000000";
      const box = boundsOf(node);
      if (!box) return;
      const across = s.cuts.some((cut) => lies(box, cut, width) === "across");
      if (s.cuts.some((cut) => lies(box, cut, 0) === "outside")) return;
      if (ink.kind !== "plain" || across) {
        // Cut or painted in many colours, the line is a shape of its own.
        const outline = outlineStroke(node);
        if (outline) {
          fillPath(outline, false, ink, s.strokeAlpha);
          return;
        }
      }
      node.stroke = plain(ink, alpha, "Lines");
      if (fits(path)) push(node);
    };

    const pathOf = (data: ArrayLike<number>, m: Matrix): string => {
      let d = "";
      const p = (i: number) => {
        const q = applyMatrix(m, { x: data[i] as number, y: data[i + 1] as number });
        return `${formatNumber(q.x)} ${formatNumber(q.y)}`;
      };
      for (let i = 0; i < data.length; ) {
        const step = data[i++];
        if (step === 0) d += `M${p(i)}`;
        else if (step === 1) d += `L${p(i)}`;
        else if (step === 2) d += `C${p(i)} ${p(i + 2)} ${p(i + 4)}`;
        else if (step === 3) d += "Z";
        else return "";
        i += step === 2 ? 6 : step === 3 ? 0 : 2;
        if (d.length > 4 * LIMITS.path) return d;
      }
      return d.startsWith("M") && !d.includes("NaN") ? d : "";
    };

    const paintPath = (code: number, d: string) => {
      const name = stepName.get(code) ?? "";
      if (!d || !visible()) return;
      const even = name.startsWith("eo") || name === "closeEOFillStroke";
      const fills = /fill/i.test(name);
      const strokes = /stroke/i.test(name);
      const count = items.length;
      if (fills) fillPath(d, even);
      if (!strokes) return;
      const only = items.length === count + 1 ? items.at(-1) : undefined;
      strokePath(name.startsWith("close") && !d.endsWith("Z") ? `${d}Z` : d, s.ctm);
      const edge = items.at(-1);
      // Filled and outlined at once is one shape.
      if (
        only?.kind === "shape" &&
        edge?.kind === "shape" &&
        edge !== only &&
        items.length === count + 2 &&
        edge.shape.node.stroke &&
        only.shape.node.d === edge.shape.node.d
      ) {
        const { stroke, strokeWidth, strokeLinecap, strokeLinejoin, strokeDash } = edge.shape.node;
        Object.assign(only.shape.node, {
          stroke,
          strokeWidth,
          strokeLinecap,
          strokeLinejoin,
          ...(strokeDash && { strokeDash }),
        });
        only.shape.box = edge.shape.box;
        items.pop();
      }
    };

    // ── text ─────────────────────────────────────────────────────────────────
    const show = (glyphs: unknown[]) => {
      const { font } = s;
      if (!font || !s.fontSize) return;
      const size = Math.abs(s.fontSize);
      const dir = s.fontSize < 0 ? -1 : 1;
      const unit = (font.isType3Font ? (font.fontMatrix?.[0] ?? 0.001) : 0.001) * size;
      const whole = multiply(s.ctm, s.text);
      const name = readFontName(font.name ?? "");
      const weight = font.black ? 900 : font.bold ? Math.max(700, name.weight) : name.weight;
      const across = Math.hypot(whole[2], whole[3]);
      const along = Math.hypot(whole[0], whole[1]) * Math.abs(s.stretch);
      const flipped = whole[0] * whole[3] - whole[1] * whole[2] > 0 !== dir < 0;
      let angle = (Math.atan2(whole[1] * dir, whole[0] * dir) * 180) / Math.PI;
      angle = Math.abs(angle) < 0.05 ? 0 : Math.round(angle * 100) / 100;
      const hidden = s.mode % 4 === 3;
      const fill = hidden
        ? "transparent"
        : s.mode % 4 === 1
          ? "transparent"
          : plain(s.fill, 1, "Texts");
      const lined = s.mode % 4 === 1 || s.mode % 4 === 2;
      let piece = "";
      let pieceFrom = 0;
      let x = 0;
      let unread: { glyph: Glyph; x: number }[] = [];
      const place = (at: number) =>
        applyMatrix(whole, { x: s.x + at * s.stretch * dir, y: s.y + s.rise });
      const flush = (to: number) => {
        if (piece.trim() && visible()) {
          const at = place(pieceFrom);
          lettersRead += piece.length;
          if (lettersRead > LIMITS.letters)
            throw new CannotOpen(
              "This page has more text than can be opened as objects. Open it as a picture.",
            );
          const letters: Letters = {
            text: piece,
            ...at,
            angle,
            width: (to - pieceFrom) * along,
            size: size * across,
            family: name.family,
            hint: { serif: Boolean(font.isSerifFont), mono: Boolean(font.isMonospace) },
            weight,
            italic: name.italic || Boolean(font.italic),
            color: fill,
            opacity: hidden ? 1 : s.fillAlpha * (s.fade?.even ?? 1),
            ...(lined && {
              stroke: {
                width: Math.max(0.25, s.lineWidth * scaleOf(s.ctm)),
                color: plain(s.stroke, 1, "Outlines of text"),
              },
            }),
            spacing: Math.round(((s.letterSpace * along) / (size * across)) * 1000) / 1000,
          };
          const box = {
            x: Math.min(at.x, place(to).x),
            y: Math.min(at.y, place(to).y) - (angle ? 0 : 0.5 * letters.size),
            width: Math.abs(place(to).x - at.x),
            height: Math.abs(place(to).y - at.y) + (angle ? 0 : 0.5 * letters.size),
          };
          const outside = s.cuts.some((cut) => lies(box, cut) === "outside");
          if (!outside && letters.size > 0.05) {
            if (Math.abs(along / across - 1) > 0.25)
              report.changed("Narrow or wide text has the usual width of its font");
            if (flipped) report.changed("Mirrored text was set the right way round");
            items.push({ kind: "letters", letters });
          }
        }
        piece = "";
      };
      for (const g of glyphs) {
        if (typeof g === "number") {
          const step = ((font.vertical ? 1 : -1) * g * size) / 1000;
          // A leap this wide is a space or a column, which `assemble` tells apart.
          if (Math.abs(step) > 0.16 * size) flush(x);
          x += step;
          if (!piece) pieceFrom = x;
          continue;
        }
        if (!g || typeof g !== "object") continue;
        const glyph = g as Glyph;
        const space = (glyph.isSpace ? s.wordSpace : 0) + s.letterSpace;
        const width = font.vertical
          ? -(glyph.vmetric?.[0] ?? -1000) * unit
          : (glyph.width || 0) * unit;
        if (readable(glyph.unicode)) {
          if (!piece) pieceFrom = x;
          piece += glyph.unicode.replace(/[\t\n\r\f]/g, " ");
        } else {
          flush(x);
          unread.push({ glyph, x });
        }
        x += width + space * dir;
        if (!piece) pieceFrom = x;
      }
      flush(x);
      if (font.vertical) {
        if (glyphs.length > 1) report.changed("Vertical text was set from left to right");
        s.y -= x;
      } else s.x += x * s.stretch * dir;
      if (hidden || !visible()) unread = [];
      for (const { glyph, x: at } of unread) {
        // Signs without a letter: their outline is all there is.
        const p = place(at);
        const m: Matrix = [
          whole[0] * s.stretch * dir,
          whole[1] * s.stretch * dir,
          whole[2],
          whole[3],
          p.x,
          p.y,
        ];
        if (font.isType3Font) {
          const list = font.charProcOperatorList?.[glyph.operatorListId ?? ""];
          if (!list) continue;
          const inner = multiply(multiply(m, [size, 0, 0, size, 0, 0]), asMatrix(font.fontMatrix));
          items.push(
            ...run(
              list,
              {
                ...start(inner, s.cuts),
                fill: s.fill,
                stroke: s.fill,
                fillAlpha: s.fillAlpha,
                strokeAlpha: s.fillAlpha,
              },
              depth + 1,
            ),
          );
          continue;
        }
        const outline = find(`${font.loadedName}_path_${glyph.fontChar}`);
        if (typeof outline !== "string" || !outline) continue;
        const d = movePath(outline, multiply(m, [size, 0, 0, size, 0, 0]));
        if (d) {
          fillPath(d, false);
          report.changed("Signs of a symbol font became drawings");
        }
      }
    };

    // ── pictures ─────────────────────────────────────────────────────────────
    const store = (
      image: { width: number; height: number; rgba: Uint8ClampedArray },
      key: unknown,
    ): string => {
      const known = seen.get(key);
      if (known) return known;
      const name = `p${pictures.size + 1}`;
      pictures.set(name, { kind: "pixels", ...image });
      seen.set(key, name);
      return name;
    };
    const place = (key: string, m: Matrix, name = "Picture") => {
      const { leans, ...at } = placed(
        { x: 0, y: 0, width: 1, height: 1 },
        multiply(m, [1, 0, 0, -1, 0, 1]),
      );
      if (!(at.box.width > 0.01 && at.box.height > 0.01)) return;
      if (leans) report.changed("Leaning pictures were set straight");
      const alpha = s.fillAlpha * (s.fade?.even ?? 1);
      if (s.fade?.gradient) report.dropped("Pictures no longer fade out");
      const blend = s.blend !== "normal" ? { blend: s.blend } : {};
      let part: PicturePart = {
        kind: "picture",
        name,
        ...at,
        ...(alpha < 0.999 && { opacity: alpha }),
        ...blend,
        picture: key,
      };
      for (const cut of s.cuts) {
        const how = lies(room(part), cut, 0.6);
        if (how === "outside") return;
        if (how === "inside") continue;
        const straight = !part.rotate && !part.flipX && !part.flipY && !part.clip;
        if (cut.rect && straight) {
          const { box } = part;
          const x = Math.max(box.x, cut.rect.x);
          const y = Math.max(box.y, cut.rect.y);
          const width = Math.min(box.x + box.width, cut.rect.x + cut.rect.width) - x;
          const height = Math.min(box.y + box.height, cut.rect.y + cut.rect.height) - y;
          if (width < 0.05 || height < 0.05) return;
          const crop = part.crop ?? { x: 0, y: 0, width: 1, height: 1 };
          part = {
            ...part,
            box: { x, y, width, height },
            crop: {
              x: crop.x + ((x - box.x) / box.width) * crop.width,
              y: crop.y + ((y - box.y) / box.height) * crop.height,
              width: (width / box.width) * crop.width,
              height: (height / box.height) * crop.height,
            },
          };
          continue;
        }
        const points = straight ? maskPolygon([parsePath(cut.d)], part.box) : null;
        if (points) part = { ...part, clip: points };
        else report.dropped("A picture is no longer cut out");
      }
      items.push({ kind: "part", part });
    };
    const pixelsOf = (image: Pixels | null | undefined, mask: string | null): string | null => {
      const data =
        typeof image?.data === "string" ? (find(image.data) as Pixels | null)?.data : image?.data;
      if (!image || !data || typeof data === "string") {
        report.dropped("A picture could not be read");
        return null;
      }
      const { width, height } = image;
      const known = seen.get(mask ? `${mask}` : data);
      if (known && !mask) return known;
      pixels += width * height;
      if (
        !(width > 0 && height > 0 && width <= LIMITS.side && height <= LIMITS.side) ||
        pixels > LIMITS.pixels
      ) {
        report.dropped("Pictures too large to open were left out");
        return null;
      }
      const rgba = new Uint8ClampedArray(width * height * 4);
      const row = (width + 7) >> 3;
      if (mask) {
        const c = parseColor(mask) ?? { r: 0, g: 0, b: 0, a: 1 };
        for (let y = 0, o = 0; y < height; y++) {
          for (let x = 0; x < width; x++, o += 4) {
            if (((data[y * row + (x >> 3)] ?? 255) >> (7 - (x & 7))) & 1) continue;
            rgba[o] = c.r;
            rgba[o + 1] = c.g;
            rgba[o + 2] = c.b;
            rgba[o + 3] = 255;
          }
        }
        return store({ width, height, rgba }, rgba);
      }
      if (image.kind === 1) {
        for (let y = 0, o = 0; y < height; y++) {
          for (let x = 0; x < width; x++, o += 4) {
            const v = ((data[y * row + (x >> 3)] ?? 0) >> (7 - (x & 7))) & 1 ? 255 : 0;
            rgba[o] = v;
            rgba[o + 1] = v;
            rgba[o + 2] = v;
            rgba[o + 3] = 255;
          }
        }
      } else if (image.kind === 2) {
        for (let i = 0, o = 0; o < rgba.length; i += 3, o += 4) {
          rgba[o] = data[i] as number;
          rgba[o + 1] = data[i + 1] as number;
          rgba[o + 2] = data[i + 2] as number;
          rgba[o + 3] = 255;
        }
      } else rgba.set(data.subarray(0, rgba.length));
      return store({ width, height, rgba }, data);
    };
    const paintImage = (image: unknown, m: Matrix, mask = false) => {
      if (!visible()) return;
      const key = pixelsOf(image as Pixels, mask ? plain(s.fill, 1, "Stencils") : null);
      if (key) place(key, m);
    };

    // ── the steps ────────────────────────────────────────────────────────────
    const clip = (d: string, evenodd: boolean) => {
      const cut = cutOf(d, evenodd);
      s.cuts = cut ? [...s.cuts, cut] : [...s.cuts, nothing];
    };
    const save = () => {
      if (saved.length > 5000) throw new CannotOpen("This page is nested too deeply.");
      saved.push({ ...s });
    };
    const restore = () => {
      s = saved.pop() ?? s;
    };
    for (let i = 0; i < list.fnArray.length; i++) {
      if (++steps > LIMITS.steps)
        throw new CannotOpen(
          "This page has more in it than can be opened as objects. Open it as a picture.",
        );
      const code = list.fnArray[i] as number;
      const args = (list.argsArray[i] ?? []) as unknown[];
      const [a, b, c, d, e, f] = args;
      let before = items.length;
      let from = i;
      const n = Number(a);
      switch (stepName.get(code)) {
        case "save":
          save();
          break;
        case "restore":
          restore();
          break;
        case "transform":
          s.ctm = multiply(s.ctm, asMatrix(args));
          break;
        case "setLineWidth":
          s.lineWidth = Math.abs(n);
          break;
        case "setLineCap":
          s.cap = (["butt", "round", "square"] as const)[n] ?? "butt";
          break;
        case "setLineJoin":
          s.join = (["miter", "round", "bevel"] as const)[n] ?? "miter";
          break;
        case "setDash":
          s.dash = numbers(a);
          break;
        case "setGState":
          for (const [key, value] of (a ?? []) as [string, unknown][]) {
            if (key === "LW") s.lineWidth = Number(value);
            else if (key === "LC")
              s.cap = (["butt", "round", "square"] as const)[Number(value)] ?? "butt";
            else if (key === "LJ")
              s.join = (["miter", "round", "bevel"] as const)[Number(value)] ?? "miter";
            else if (key === "D") s.dash = numbers((value as unknown[])[0]);
            else if (key === "Font") {
              const [id, size] = value as [string, number];
              s.font = find(id) as Font | null;
              s.fontSize = size;
            } else if (key === "CA") s.strokeAlpha = Number(value);
            else if (key === "ca") s.fillAlpha = Number(value);
            else if (key === "BM") {
              const blend = value === "source-over" ? "normal" : String(value);
              if (blend !== "normal" && !BLENDS.has(blend))
                report.changed(`Blend mode “${blend}” became “normal”`);
              s.blend = BLENDS.has(blend) ? blend : "normal";
            } else if (key === "SMask") {
              s.fade = value ? (lastMask ?? null) : null;
              lastMask = null;
            }
          }
          break;
        case "setFillRGBColor":
          s.fill = { kind: "plain", color: String(a).toUpperCase() };
          break;
        case "setStrokeRGBColor":
          s.stroke = { kind: "plain", color: String(a).toUpperCase() };
          break;
        case "setFillTransparent":
          s.fill = { kind: "plain", color: "transparent" };
          break;
        case "setStrokeTransparent":
          s.stroke = { kind: "plain", color: "transparent" };
          break;
        case "setFillColorN":
        case "setStrokeColorN": {
          let ink: Ink = { kind: "plain", color: "#000000" };
          if (a === "TilingPattern") ink = { kind: "tiles", args, base };
          else if (a === "Shading") {
            const ir = find(String(b));
            ink = {
              kind: "shading",
              ir: Array.isArray(ir) ? ir : ["Dummy"],
              matrix: multiply(base, c ? asMatrix(c) : IDENTITY),
            };
          }
          if (stepName.get(code) === "setFillColorN") s.fill = ink;
          else s.stroke = ink;
          break;
        }
        case "shadingFill": {
          if (!visible()) break;
          const ir = find(String(a));
          if (!Array.isArray(ir)) break;
          // It paints everything the clips leave.
          const ink: Ink = { kind: "shading", ir, matrix: s.ctm };
          const inner = s.cuts.reduce<Cut | null>(
            (best, cut) =>
              !best || cut.box.width * cut.box.height < best.box.width * best.box.height
                ? cut
                : best,
            null,
          );
          if (inner && inner !== nothing) fillPath(inner.d, inner.evenodd, ink);
          break;
        }
        case "clip":
          pendingClip = "nonzero";
          break;
        case "eoClip":
          pendingClip = "evenodd";
          break;
        case "constructPath": {
          const data = (b as unknown[] | undefined)?.[0];
          const path = data ? pathOf(data as ArrayLike<number>, s.ctm) : "";
          if (stepName.get(n) !== "endPath") paintPath(n, path);
          if (pendingClip) {
            clip(path, pendingClip === "evenodd");
            pendingClip = null;
          }
          break;
        }
        case "endPath":
          pendingClip = null;
          break;
        case "rawFillPath": {
          const path = pathOf((a ?? []) as ArrayLike<number>, s.ctm);
          if (path) paintPath(ops.fill as number, path);
          break;
        }
        case "beginText":
          s.text = IDENTITY;
          s.x = s.y = s.lineX = s.lineY = 0;
          break;
        case "endText":
          if (s.mode >= 4) report.changed("Pictures inside letters are no longer cut by them");
          break;
        case "setCharSpacing":
          s.letterSpace = n;
          break;
        case "setWordSpacing":
          s.wordSpace = n;
          break;
        case "setHScale":
          s.stretch = n / 100;
          break;
        case "setLeading":
          s.leading = -n;
          break;
        case "setFont":
          s.font = find(String(a)) as Font | null;
          s.fontSize = Number(b);
          break;
        case "setTextRenderingMode":
          s.mode = n;
          break;
        case "setTextRise":
          s.rise = n;
          break;
        case "setTextMatrix": {
          // One list in some versions, six numbers in others.
          s.text = asMatrix(typeof a === "number" ? args : a);
          s.x = s.y = s.lineX = s.lineY = 0;
          break;
        }
        case "setLeadingMoveText":
        case "moveText":
          if (stepName.get(code) === "setLeadingMoveText") s.leading = Number(b);
          s.x = s.lineX += n;
          s.y = s.lineY += Number(b);
          break;
        case "nextLine":
          s.x = s.lineX;
          s.y = s.lineY += s.leading;
          break;
        case "showText":
          show((a ?? []) as unknown[]);
          break;
        case "beginMarkedContent":
          shown.push(true);
          break;
        case "beginMarkedContentProps":
          shown.push(a !== "OC" || !page.shows || page.shows(b));
          if (!shown.at(-1)) report.dropped("Hidden layers were left out");
          break;
        case "endMarkedContent":
          shown.pop();
          break;
        case "paintFormXObjectBegin": {
          save();
          bases.push(base);
          if (a) s.ctm = multiply(s.ctm, asMatrix(a));
          base = s.ctm;
          const frame = numbers(b);
          if (frame.length === 4) clip(rectPath(frame, s.ctm), false);
          break;
        }
        case "paintFormXObjectEnd":
          restore();
          base = bases.pop() ?? base;
          break;
        case "beginGroup": {
          const group = (a ?? {}) as {
            matrix?: unknown;
            bbox?: unknown;
            smask?: { subtype?: string } | null;
          };
          save();
          groups.push({
            items,
            state: { ...s },
            smask: Boolean(group.smask),
            marks: shown.length,
            from: i,
          });
          items = [];
          const frame = numbers(group.bbox);
          const m = group.matrix ? multiply(s.ctm, asMatrix(group.matrix)) : s.ctm;
          if (frame.length === 4) clip(rectPath(frame, m), false);
          s.fillAlpha = 1;
          s.strokeAlpha = 1;
          s.blend = "normal";
          s.fade = null;
          break;
        }
        case "endGroup": {
          const group = groups.pop();
          if (!group) break;
          const inside = items;
          items = group.items;
          before = items.length;
          from = group.from;
          restore();
          if (group.smask) {
            const kind = ((a ?? {}) as { smask?: { subtype?: string } }).smask?.subtype;
            lastMask = fadeOf(inside, kind === "Alpha");
            if (lastMask === undefined) {
              const drawn = depth === 0 && options.islands;
              if (!drawn) report.dropped("Soft masks were left out");
              lastMask = drawn ? { steps: [from, i] } : null;
            }
            break;
          }
          const { state } = group;
          const alpha = state.fillAlpha * (state.fade?.even ?? 1);
          const looks = alpha < 0.999 || state.blend !== "normal";
          if (state.fade?.gradient) {
            // One shape can fade by itself; several cannot as a whole.
            const only = inside[0];
            if (inside.length === 1 && only?.kind === "shape" && !only.shape.node.stroke) {
              const { node } = only.shape;
              node.fillGradient = node.fillGradient
                ? fadeBoth(node.fillGradient, state.fade.gradient)
                : fadeInto(node.fill as string, 1, state.fade.gradient);
            } else report.dropped("Groups no longer fade out");
          }
          if (!looks) items.push(...inside);
          else {
            const parts = arrange(inside);
            const [one] = parts;
            if (parts.length === 1 && one) {
              items.push({
                kind: "part",
                part: {
                  ...one,
                  ...(alpha < 0.999 && { opacity: (one.opacity ?? 1) * alpha }),
                  ...(state.blend !== "normal" && { blend: state.blend }),
                },
              });
            } else if (parts.length > 1) {
              const made: GroupPart = {
                kind: "group",
                name: "Group",
                box: around(parts.map(room)),
                ...(alpha < 0.999 && { opacity: alpha }),
                ...(state.blend !== "normal" && { blend: state.blend }),
                children: parts,
              };
              items.push({ kind: "part", part: made });
            }
          }
          break;
        }
        case "beginAnnotation": {
          save();
          const frame = numbers(b);
          s = start(first.ctm, first.cuts);
          if (frame.length === 4) clip(rectPath(frame, s.ctm), false);
          s.ctm = multiply(multiply(s.ctm, asMatrix(c)), asMatrix(d));
          bases.push(base);
          base = s.ctm;
          break;
        }
        case "endAnnotation":
          restore();
          base = bases.pop() ?? base;
          break;
        case "paintImageXObject":
          paintImage(find(String(a)), s.ctm);
          break;
        case "paintInlineImageXObject":
          paintImage(a, s.ctm);
          break;
        case "paintImageXObjectRepeat": {
          const image = find(String(a));
          const at = numbers(d);
          for (let k = 0; k + 1 < at.length; k += 2) {
            paintImage(
              image,
              multiply(s.ctm, [Number(b), 0, 0, Number(c), at[k] as number, at[k + 1] as number]),
            );
          }
          break;
        }
        case "paintInlineImageXObjectGroup": {
          // Small pictures were put on one sheet; each is a part of it.
          const sheet = a as Pixels;
          if (!visible()) break;
          const key = pixelsOf(sheet, null);
          if (!key) break;
          for (const one of (b ?? []) as {
            transform: unknown;
            x: number;
            y: number;
            w: number;
            h: number;
          }[]) {
            const count = items.length;
            place(key, multiply(s.ctm, asMatrix(one.transform)));
            const made = items.length > count ? items.at(-1) : undefined;
            if (made?.kind === "part" && made.part.kind === "picture") {
              const crop = made.part.crop ?? { x: 0, y: 0, width: 1, height: 1 };
              made.part.crop = {
                x: (one.x + crop.x * one.w) / sheet.width,
                y: (one.y + crop.y * one.h) / sheet.height,
                width: (crop.width * one.w) / sheet.width,
                height: (crop.height * one.h) / sheet.height,
              };
            }
          }
          break;
        }
        case "paintImageMaskXObject":
          paintImage(a, s.ctm, true);
          break;
        case "paintImageMaskXObjectGroup":
          for (const one of (a ?? []) as (Pixels & { transform: unknown })[]) {
            paintImage(one, multiply(s.ctm, asMatrix(one.transform)), true);
          }
          break;
        case "paintImageMaskXObjectRepeat": {
          const at = numbers(f);
          const key = visible() ? pixelsOf(a as Pixels, plain(s.fill, 1, "Stencils")) : null;
          for (let k = 0; key && k + 1 < at.length; k += 2) {
            place(
              key,
              multiply(s.ctm, [
                Number(b),
                Number(c) || 0,
                Number(d) || 0,
                Number(e),
                at[k] as number,
                at[k + 1] as number,
              ]),
            );
          }
          break;
        }
        case "paintSolidColorImageMask":
          if (visible()) fillPath(rectPath([0, 0, 1, 1], s.ctm), false);
          break;
        default:
          break;
      }
      if (s.fade?.steps && items.length > before) {
        const last = items[before - 1];
        const box = around(items.splice(before).map(boxOf));
        if (visible()) island(items, last, box, s.blend, [s.fade.steps, [from, i]]);
      }
    }
    while (groups.length > 0) items = [...(groups.pop() as (typeof groups)[0]).items, ...items];
    return items;
  };

  // ── putting together ───────────────────────────────────────────────────────
  const drawing = (list: readonly Shape[]): Part => {
    const box = around(list.map((x) => x.box));
    const frame = { ...box, width: Math.max(0.5, box.width), height: Math.max(0.5, box.height) };
    const asset: VectorAsset = {
      id: ids("a"),
      kind: "vector",
      name: "Drawing",
      viewBox: [frame.x, frame.y, frame.width, frame.height],
      nodes: Object.fromEntries(list.map((x) => [x.node.id, x.node])),
      rootIds: list.map((x) => x.node.id),
      origin: "imported",
    };
    const blend = list[0]?.blend ?? "normal";
    return {
      kind: "vector",
      name: list.length === 1 ? "Shape" : "Drawing",
      box: frame,
      ...(blend !== "normal" && { blend }),
      asset,
    };
  };

  /** Shapes that touch are one drawing; those apart from each other are several. */
  const drawings = (list: readonly Shape[]): Part[] => {
    const large = 0.25 * page.width * page.height;
    const out: Part[] = [];
    let some: Shape[] = [];
    const flush = () => {
      const clusters: { box: Box; list: Shape[] }[] = [];
      for (const shape of some) {
        const touching = clusters.filter(
          (k) =>
            overlaps(k.box, shape.box, 1.5) &&
            k.list[0]?.blend === shape.blend &&
            k.list.length < MAX_SHAPES_EACH,
        );
        // A shape over others of another kind has to stay over them.
        const [into] = touching;
        if (!into) {
          clusters.push({ box: shape.box, list: [shape] });
          continue;
        }
        const order = new Map(some.map((x, i) => [x, i]));
        for (const other of touching.slice(1)) {
          into.list.push(...other.list);
          into.box = around([into.box, other.box]);
          clusters.splice(clusters.indexOf(other), 1);
        }
        if (touching.length > 1)
          into.list.sort((p, q) => (order.get(p) ?? 0) - (order.get(q) ?? 0));
        into.list.push(shape);
        into.box = around([into.box, shape.box]);
      }
      if (clusters.length > MAX_DRAWINGS) {
        for (let i = 0; i < some.length; i += MAX_SHAPES_EACH)
          out.push(drawing(some.slice(i, i + MAX_SHAPES_EACH)));
      } else out.push(...clusters.map((k) => drawing(k.list)));
      some = [];
    };
    for (const shape of list) {
      // Large areas are the ground the rest lies on, and are of use by themselves.
      if (shape.box.width * shape.box.height > large && !shape.node.stroke) {
        flush();
        out.push(drawing([shape]));
      } else some.push(shape);
    }
    flush();
    return out;
  };

  /** Shapes first and the words over them, for as long as no shape lies over words before it. */
  const arrange = (items: readonly Item[]): Part[] => {
    const out: Part[] = [];
    let some: Shape[] = [];
    let letters: Letters[] = [];
    let taken: Box[] = [];
    const flush = () => {
      out.push(...drawings(some), ...assemble(letters, measure));
      some = [];
      letters = [];
      taken = [];
    };
    for (const item of items) {
      if (item.kind === "letters") {
        const l = item.letters;
        letters.push(l);
        if (l.color === "transparent" && !l.stroke) continue;
        const w = l.width ?? 0;
        const r = (l.angle * Math.PI) / 180;
        const [ex, ey] = [l.x + w * Math.cos(r), l.y + w * Math.sin(r)];
        const up = 0.7 * l.size;
        taken.push({
          x: Math.min(l.x, ex, l.x + up * Math.sin(r)),
          y: Math.min(l.y, ey, l.y - up * Math.cos(r)),
          width: Math.max(1, Math.abs(ex - l.x) + Math.abs(up * Math.sin(r))),
          height: Math.max(1, Math.abs(ey - l.y) + Math.abs(up * Math.cos(r))),
        });
        continue;
      }
      if (item.kind === "part") {
        flush();
        out.push(item.part);
        continue;
      }
      if (taken.some((box) => overlaps(box, item.shape.box, -0.5))) {
        // A line under words is no reason to part them.
        const { height, width } = item.shape.box;
        if (Math.min(height, width) > 2.5) flush();
      }
      some.push(item.shape);
    }
    flush();
    return out;
  };

  const frame = cutOf(`M0 0H${page.width}V${page.height}H0Z`, false);
  return arrange(run(page.steps, start(page.matrix, frame ? [frame] : []), 0));
}

/** A clip that leaves nothing. */
const nothing: Cut = {
  d: "M-1 -1L-1 -1Z",
  evenodd: false,
  loops: [],
  box: { x: -1e9, y: -1e9, width: 0, height: 0 },
  rect: null,
};

/** Moves an outline of straight and curved pieces, as letters have them. */
export function movePath(d: string, m: Matrix): string {
  let out = "";
  for (const [, letter, rest] of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    const v = (rest ?? "").match(/-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/gi)?.map(Number) ?? [];
    if (letter === "Z" || letter === "z") {
      out += "Z";
      continue;
    }
    if (!letter || !"MLCQ".includes(letter) || v.length % 2) return "";
    out += letter;
    for (let i = 0; i < v.length; i += 2) {
      const p = applyMatrix(m, { x: v[i] as number, y: v[i + 1] as number });
      out += `${i ? " " : ""}${formatNumber(p.x)} ${formatNumber(p.y)}`;
    }
  }
  return out;
}

/** How much a colour in a mask lets through. */
const light = (color: string): number => {
  const c = parseColor(color);
  return c ? ((0.3 * c.r + 0.59 * c.g + 0.11 * c.b) / 255) * c.a : 1;
};
function colourAt(g: Gradient, at: number): string {
  const stops = [...g.stops].sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
  const next = stops.findIndex((s) => (s.at ?? 0) >= at);
  const b = stops[next < 0 ? stops.length - 1 : next];
  const a = stops[Math.max(0, (next < 0 ? stops.length : next) - 1)];
  if (!a || !b) return "#000000";
  const [x, y] = [parseColor(a.color as string), parseColor(b.color as string)];
  if (!x || !y) return "#000000";
  const span = (b.at ?? 0) - (a.at ?? 0);
  const t = span > 0 ? Math.max(0, Math.min(1, (at - (a.at ?? 0)) / span)) : 1;
  return toHex({
    r: x.r + (y.r - x.r) * t,
    g: x.g + (y.g - x.g) * t,
    b: x.b + (y.b - x.b) * t,
    a: x.a + (y.a - x.a) * t,
  });
}

const boxOf = (item: Item): Box => {
  if (item.kind === "shape") return item.shape.box;
  if (item.kind === "part") return room(item.part);
  const { x, y, size, width = 0, angle } = item.letters;
  const far = angle ? width + size : 0;
  return {
    x: x - far,
    y: y - size - far,
    width: width + 2 * far,
    height: 1.4 * size + 2 * far,
  };
};

/**
 * What a painted mask comes to: one shape of one colour or gradient. Null: it hides nothing.
 * Undefined: no element can have it.
 */
function fadeOf(items: readonly Item[], alphaOnly: boolean): Fade | null | undefined {
  const [only] = items;
  if (items.length === 1 && only?.kind === "shape") {
    const { node, box } = only.shape;
    const as = (color: string) => {
      const c = parseColor(color);
      return alphaOnly && c ? toHex({ r: 255, g: 255, b: 255, a: c.a }) : color;
    };
    if (node.fillGradient) {
      const { fillGradient: g } = node;
      return {
        box,
        gradient: { ...g, stops: g.stops.map((s) => ({ ...s, color: as(s.color as string) })) },
      };
    }
    if (node.fill && node.fill !== "none") {
      const even = light(as(node.fill as string));
      return even > 0.999 ? null : { even };
    }
  }
  return items.length > 0 ? undefined : null;
}
