/**
 * The pictures of all entities, made once and remade only where something changed. The screen and
 * the artwork on the page both read from it.
 */
import type { Drafting, DraftLayer, DraftSheet, VectorAsset, VectorNode } from "@rune/document";
import { type Box, isFull, joinBoxes, type P, type Seg, segEnd, segStart } from "./geom.ts";
import {
  dashOf,
  type Mark,
  type Picture,
  pictureBox,
  pictureOf,
  textRuns,
  thinOf,
} from "./marks.ts";
import { needs } from "./model.ts";
import type { Path } from "./offset.ts";
import { PX_PER_MM, pxPerReal } from "./units.ts";

export interface Page {
  picture: Picture;
  box: Box | null;
}

/** Everything of a sheet that changes how annotations look. */
const look = (d: DraftSheet) =>
  JSON.stringify([d.unit, d.precision, d.scale, d.origin, d.textHeight, d.ends]);

export class Book {
  drafting: Drafting;
  readonly pages = new Map<string, Page>();
  constructor(d: Drafting) {
    this.drafting = d;
    for (const id of Object.keys(d.entities)) this.make(id);
  }
  private make(id: string) {
    const e = this.drafting.entities[id];
    if (!e) return void this.pages.delete(id);
    const picture = pictureOf(this.drafting, e);
    this.pages.set(id, { picture, box: pictureBox(picture, this.drafting.scale) });
  }
  /** Returns the names of all entities whose picture is new or gone. */
  update(d: Drafting): Set<string> {
    const old = this.drafting;
    this.drafting = d;
    const changed = new Set<string>();
    const anew = look(old) !== look(d);
    if (old.entities !== d.entities) {
      for (const [id, e] of Object.entries(d.entities)) if (old.entities[id] !== e) changed.add(id);
      for (const id of Object.keys(old.entities))
        if (!Object.hasOwn(d.entities, id)) changed.add(id);
    }
    for (const [id, e] of Object.entries(d.entities)) {
      const about = needs(e);
      if (about.some((n) => changed.has(n)) || (anew && (about.length > 0 || e.type === "text"))) {
        changed.add(id);
      }
    }
    for (const id of changed) this.make(id);
    return changed;
  }
  /** Around everything on visible layers. */
  box(): Box | null {
    const { layers, entities } = this.drafting;
    const hidden = new Set(layers.filter((l) => l.hidden).map((l) => l.id));
    const boxes: Box[] = [];
    for (const [id, page] of this.pages) {
      const e = entities[id];
      if (e && page.box && !hidden.has(e.layer)) boxes.push(page.box);
    }
    return joinBoxes(boxes);
  }
}

// ── artwork ───────────────────────────────────────────────────────────────────
type PathNode = Extract<VectorNode, { type: "path" }>;
type Group = Extract<VectorNode, { type: "group" }>;

function code(text: string): string {
  let [a, b] = [0x811c9dc5, 0x9e3779b9];
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ text.charCodeAt(i), 0x85ebca6b) + 1;
  }
  return (a >>> 0).toString(36).padStart(7, "0") + (b >>> 0).toString(36).padStart(7, "0");
}
const groupId = (layer: string) => `v_g${code(layer)}`;
const PER_PATH = 6000;

/** Shapes share paths in groups of about a hundred, so that one change rewrites one of them. */
const bucketsFor = (count: number): number => 2 ** Math.max(0, Math.ceil(Math.log2(count / 96)));
const bucketOf = (id: string, buckets: number): number => {
  let h = 0;
  for (let i = 2; i < id.length; i++) h = (Math.imul(h, 31) + id.charCodeAt(i)) >>> 0;
  return (h ^ (h >>> 13)) % buckets;
};

class Pen {
  readonly parts: string[] = [];
  private text = "";
  private count = 0;
  private readonly k: number;
  private readonly o: P;
  constructor(d: DraftSheet) {
    this.k = pxPerReal(d.scale);
    this.o = d.origin;
  }
  private at(p: P): string {
    return `${num((p[0] - this.o[0]) * this.k)} ${num((this.o[1] - p[1]) * this.k)}`;
  }
  private put(s: string) {
    this.text += s;
    this.count++;
  }
  private turnPage() {
    if (this.text) this.parts.push(this.text);
    this.text = "";
    this.count = 0;
  }
  path({ segs, closed }: Path) {
    if (segs.length === 0) return;
    if (this.count > PER_PATH) this.turnPage();
    this.put(`M${this.at(segStart(segs[0] as Seg))}`);
    let broken = false;
    for (const s of segs) {
      if (this.count > PER_PATH * 1.5) {
        this.turnPage();
        this.put(`M${this.at(segStart(s))}`);
        broken = true;
      }
      if (s.k === "l") this.put(`L${this.at(s.b)}`);
      else {
        const r = num(s.r * this.k);
        // Turning left in the drawing is turning left on the page, where y points down.
        const way = s.sweep > 0 ? 0 : 1;
        const halves = isFull(s) || Math.abs(s.sweep) > Math.PI * 1.9 ? [0.5, 1] : [1];
        for (const t of halves) {
          const big = Math.abs(s.sweep) / halves.length > Math.PI ? 1 : 0;
          this.put(`A${r} ${r} 0 ${big} ${way} ${this.at(segEnd({ ...s, sweep: s.sweep * t }))}`);
        }
      }
    }
    if (closed && !broken) this.put("Z");
  }
  run(points: P[]) {
    if (this.count > PER_PATH) this.turnPage();
    for (const [i, p] of points.entries()) this.put(`${i === 0 ? "M" : "L"}${this.at(p)}`);
  }
  done(): string[] {
    this.turnPage();
    return this.parts;
  }
}
const num = (n: number): string => {
  const r = Math.round(n * 1e4) / 1e4;
  return Object.is(r, -0) || Math.abs(r) < 1e-4 ? "0" : String(r);
};

function nodesOf(book: Book, layer: DraftLayer, key: string, ids: readonly string[]): PathNode[] {
  const d = book.drafting;
  const pens: Record<"s" | "t" | "x" | "f", Pen> = {
    s: new Pen(d),
    t: new Pen(d),
    x: new Pen(d),
    f: new Pen(d),
  };
  const heavy: Record<string, Pen> = {};
  const areas: { id: string; d: string }[] = [];
  const take = (id: string, m: Mark, solid: boolean) => {
    if (m.k === "stroke") for (const p of m.paths) (m.thin ? pens.t : pens.s).path(p);
    else if (m.k === "text") {
      // Lines a tenth of the letters' height, as the standard has them.
      const w = String(Math.round(m.height * 100));
      heavy[w] ??= new Pen(d);
      for (const run of textRuns(m, d.scale)) (heavy[w] as Pen).run(run);
    } else if (solid) {
      const pen = new Pen(d);
      for (const segs of m.region) pen.path({ segs, closed: true });
      pen.done().forEach((text, i) => {
        areas.push({ id: `v_a${code(id)}${i.toString(36)}`, d: text });
      });
    } else for (const segs of m.region) pens.f.path({ segs, closed: true });
  };
  for (const id of ids) {
    const solid = d.entities[id]?.type === "hatch";
    for (const m of book.pages.get(id)?.picture.marks ?? []) take(id, m, solid);
  }
  const px = (mm: number) => Math.round(mm * PX_PER_MM * 1000) / 1000;
  const paint = {
    fill: "none",
    stroke: layer.color,
    strokeLinecap: "round",
    strokeLinejoin: "round",
  } as const;
  const make = (kind: string, pen: Pen, style: Partial<PathNode>): PathNode[] =>
    pen.done().map((text, i) => ({
      id: `v_${kind}${key}${i.toString(36)}`,
      type: "path",
      d: text,
      ...style,
    }));
  const dash = dashOf(layer);
  return [
    ...areas.map((a): PathNode => ({ ...a, type: "path", fill: layer.color, fillRule: "evenodd" })),
    ...make("s", pens.s, {
      ...paint,
      strokeWidth: px(layer.width),
      ...(dash && { strokeDash: dash.map(px), strokeLinecap: "butt" }),
    }),
    ...make("t", pens.t, { ...paint, strokeWidth: px(thinOf(layer.width)) }),
    ...make("f", pens.f, { fill: layer.color }),
    ...Object.entries(heavy).flatMap(([w, pen]) =>
      make(`x${Number(w).toString(36)}q`, pen, { ...paint, strokeWidth: px(Number(w) / 1000) }),
    ),
  ];
}

export interface Art {
  set: VectorNode[];
  remove: string[];
  rootIds: string[];
  viewBox: [number, number, number, number];
}

/** Room left around the drawing, in pixels, so that line ends are not cut off. */
const EDGE = 1;

function frame(book: Book): Art["viewBox"] {
  const d = book.drafting;
  const box = book.box();
  if (!box) return [0, 0, 100, 100];
  const k = pxPerReal(d.scale);
  const widest = Math.max(...d.layers.filter((l) => !l.hidden).map((l) => l.width), 0);
  const edge = (widest / 2) * PX_PER_MM + EDGE;
  const r = (n: number) => Math.round(n * 100) / 100;
  // Whole pixels, so that an element of the same size shows the drawing at its true scale.
  return [
    r((box.x0 - d.origin[0]) * k - edge),
    r((d.origin[1] - box.y1) * k - edge),
    Math.ceil((box.x1 - box.x0) * k + 2 * edge),
    Math.ceil((box.y1 - box.y0) * k + 2 * edge),
  ];
}

/**
 * The artwork that changed. `changed` null redoes everything. `had` is the artwork as it was;
 * nodes of the changed parts that are no longer needed are named in `remove`.
 */
export function artOf(
  book: Book,
  changed: ReadonlySet<string> | null,
  had: VectorAsset["nodes"],
  before?: Drafting,
): Art {
  const d = book.drafting;
  const count = Object.keys(d.entities).length;
  const buckets = bucketsFor(count);
  const whole = !changed || !before || bucketsFor(Object.keys(before.entities).length) !== buckets;
  const dirty = new Set<string>();
  const name = (layer: string, b: number) => `${code(layer)}${b.toString(36).padStart(3, "0")}`;
  if (!whole) {
    for (const id of changed) {
      for (const e of [d.entities[id], before.entities[id]]) {
        if (e) dirty.add(name(e.layer, bucketOf(id, buckets)));
      }
    }
  }
  const lists = new Map<string, string[]>();
  for (const [id, e] of Object.entries(d.entities)) {
    const key = name(e.layer, bucketOf(id, buckets));
    if (!whole && !dirty.has(key)) continue;
    const list = lists.get(key);
    if (list) list.push(id);
    else lists.set(key, [id]);
  }
  // The names of solid areas do not say their bucket, so they are looked up.
  const goneAreas = new Set(whole ? [] : [...changed].map((id) => `v_a${code(id)}`));
  const set: VectorNode[] = [];
  const kept = new Set<string>();
  const roots: string[] = [];
  const isStale = (id: string) =>
    whole ||
    (id.startsWith("v_a")
      ? goneAreas.has(id.slice(0, 17))
      : [...dirty].some((key) => id.includes(key)));
  for (const layer of d.layers) {
    const made: PathNode[] = [];
    for (let b = 0; b < buckets; b++) {
      const ids = lists.get(name(layer.id, b));
      if (ids) made.push(...nodesOf(book, layer, name(layer.id, b), ids.sort()));
    }
    const id = groupId(layer.id);
    const old = had[id] as Group | undefined;
    const fresh = new Set(made.map((n) => n.id));
    const stay = whole ? [] : (old?.children ?? []).filter((c) => !fresh.has(c) && !isStale(c));
    const children = [...stay, ...fresh].sort(byPaint);
    for (const n of made) set.push(n);
    for (const c of children) kept.add(c);
    if (children.length === 0) continue;
    kept.add(id);
    roots.push(id);
    const group: Group = {
      id,
      type: "group",
      name: layer.name,
      children,
      ...(layer.hidden && { hidden: true }),
    };
    if (JSON.stringify(old) !== JSON.stringify(group)) set.push(group);
  }
  return {
    set,
    remove: Object.keys(had).filter((id) => !kept.has(id)),
    rootIds: roots,
    viewBox: frame(book),
  };
}
/** Areas lie under lines, lines under letters. */
const LEVEL = "astfx";
const byPaint = (a: string, b: string): number =>
  LEVEL.indexOf(a[2] as string) - LEVEL.indexOf(b[2] as string) || (a < b ? -1 : 1);

/** Millimetres of paper the artwork covers. */
export const paperSize = (viewBox: readonly number[]): { width: number; height: number } => ({
  width: (viewBox[2] as number) / PX_PER_MM,
  height: (viewBox[3] as number) / PX_PER_MM,
});
