/** Draws pictures of entities on a 2D canvas. Positions are worked out here, in doubles. */
import type { Drafting, DraftLayer } from "@rune/document";
import {
  type Book,
  type Box,
  dashOf,
  isFull,
  type Mark,
  type Path,
  type Picture,
  PX_PER_MM,
  segStart,
  textCorners,
  textRuns,
  thinOf,
} from "@rune/drafting";
import { type Size, toScreen, type View, visible } from "./view.ts";

type Ctx = CanvasRenderingContext2D;

function trace(ctx: Ctx, v: View, s: Size, { segs, closed }: Path) {
  const first = segs[0];
  if (!first) return;
  const start = toScreen(v, s, segStart(first));
  ctx.moveTo(start[0], start[1]);
  for (const seg of segs) {
    if (seg.k === "l") {
      const p = toScreen(v, s, seg.b);
      ctx.lineTo(p[0], p[1]);
    } else {
      const c = toScreen(v, s, seg.c);
      const r = seg.r * v.zoom;
      if (r > 1e6) {
        // So flat that the canvas would lose its digits: straight from place to place.
        for (let i = 1; i <= 32; i++) {
          const a = seg.a0 + (seg.sweep * i) / 32;
          ctx.lineTo(c[0] + Math.cos(a) * r, c[1] - Math.sin(a) * r);
        }
      } else ctx.arc(c[0], c[1], r, -seg.a0, -(seg.a0 + seg.sweep), seg.sweep > 0);
      if (isFull(seg)) ctx.closePath();
    }
  }
  if (closed) ctx.closePath();
}

export interface Look {
  color: string;
  /** Pixels of line width for one millimetre of paper. */
  perMm: number;
  /** Lines at least this wide, to highlight. */
  least?: number;
  dash?: number[] | null;
}

export function paintMark(
  ctx: Ctx,
  v: View,
  s: Size,
  scale: number,
  m: Mark,
  width: number,
  look: Look,
) {
  ctx.strokeStyle = look.color;
  ctx.fillStyle = look.color;
  if (m.k === "fill") {
    ctx.beginPath();
    for (const segs of m.region) trace(ctx, v, s, { segs, closed: true });
    ctx.fill("evenodd");
    return;
  }
  if (m.k === "text") {
    const px = m.height * scale * v.zoom;
    ctx.setLineDash([]);
    if (px < 3.5) {
      // Too small to read: a light bar where the words are.
      const c = textCorners(m, scale).map((p) => toScreen(v, s, p));
      ctx.globalAlpha *= 0.35;
      ctx.beginPath();
      for (const [i, p] of c.entries()) ctx[i ? "lineTo" : "moveTo"](p[0], p[1]);
      ctx.fill();
      ctx.globalAlpha /= 0.35;
      return;
    }
    ctx.lineWidth = Math.max(look.least ?? 0.8, px / 10);
    ctx.beginPath();
    for (const run of textRuns(m, scale)) {
      run.forEach((p, i) => {
        const q = toScreen(v, s, p);
        if (i) ctx.lineTo(q[0], q[1]);
        else ctx.moveTo(q[0], q[1]);
      });
    }
    ctx.stroke();
    return;
  }
  ctx.lineWidth = Math.max(look.least ?? 0.7, (m.thin ? thinOf(width) : width) * look.perMm);
  ctx.setLineDash(m.thin || !look.dash ? [] : look.dash.map((n) => n * look.perMm));
  ctx.beginPath();
  for (const p of m.paths) trace(ctx, v, s, p);
  ctx.stroke();
}

export function paintPicture(
  ctx: Ctx,
  v: View,
  s: Size,
  scale: number,
  pic: Picture,
  layer: DraftLayer,
  look: Look,
) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const m of pic.marks) paintMark(ctx, v, s, scale, m, layer.width, look);
}

/** The whole drawing. Returns how many shapes were in view. */
export function paintDrawing(
  ctx: Ctx,
  v: View,
  s: Size,
  book: Book,
  faded: ReadonlySet<string>,
): number {
  const d: Drafting = book.drafting;
  const view: Box = visible(v, s);
  const perMm = v.zoom * d.scale;
  const layers = new Map(d.layers.filter((l) => !l.hidden).map((l) => [l.id, l]));
  // Areas first, then lines, so that no fill covers a line.
  const later: [Picture, DraftLayer][] = [];
  let shown = 0;
  const looks = new Map(
    [...layers].map(([id, l]) => [id, { color: l.color, perMm, dash: dashOf(l) }]),
  );
  for (const [id, e] of Object.entries(d.entities)) {
    const layer = layers.get(e.layer);
    const page = book.pages.get(id);
    const box = page?.box;
    if (!layer || !page || !box || faded.has(id)) continue;
    if (box.x0 > view.x1 || box.x1 < view.x0 || box.y0 > view.y1 || box.y1 < view.y0) continue;
    shown++;
    if (e.type !== "hatch") {
      later.push([page.picture, layer]);
      continue;
    }
    const dense = e.pattern !== "solid" && e.spacing * perMm < 2.5;
    ctx.globalAlpha = dense ? 0.25 : 1;
    if (dense) {
      // Lines this close are a tone.
      const mark = page.picture.marks[0];
      if (mark)
        paintMark(ctx, v, s, d.scale, thinned(mark), layer.width, looks.get(e.layer) as Look);
    } else paintPicture(ctx, v, s, d.scale, page.picture, layer, looks.get(e.layer) as Look);
    ctx.globalAlpha = 1;
  }
  for (const [pic, layer] of later) {
    paintPicture(ctx, v, s, d.scale, pic, layer, looks.get(layer.id) as Look);
  }
  ctx.setLineDash([]);
  return shown;
}
const thinned = (m: Mark): Mark =>
  m.k === "stroke" && m.paths.length > 600
    ? { ...m, paths: m.paths.filter((_, i) => i % Math.ceil(m.paths.length / 600) === 0) }
    : m;

export function paintGrid(ctx: Ctx, v: View, s: Size, step: number, color: string) {
  const px = step * v.zoom;
  if (px < 6) return;
  const view = visible(v, s);
  ctx.fillStyle = color;
  const [x0, y0] = [Math.ceil(view.x0 / step), Math.ceil(view.y0 / step)];
  for (let i = x0; i * step <= view.x1; i++) {
    const x = toScreen(v, s, [i * step, 0])[0];
    for (let j = y0; j * step <= view.y1; j++) {
      const y = toScreen(v, s, [0, j * step])[1];
      const strong = i % 10 === 0 && j % 10 === 0;
      const r = strong ? 1.2 : 0.6;
      ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
  }
}
export const paperZoom = (scale: number): number => PX_PER_MM / scale;
