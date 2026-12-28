/**
 * Reads DXF files of any version. The file is taken as hostile: its size, the number of shapes, the
 * depth and the total work of nested blocks and every single list are bounded, nothing is evaluated,
 * and what cannot be shown is counted and named instead of guessed.
 */
import {
  createId,
  DRAFT_REACH,
  type DraftEntity,
  type Drafting,
  type DraftLayer,
  type DraftUnit,
  MAX_DRAFT_ENTITIES,
} from "@rune/document";
import { numberedColour } from "./colours.ts";
import { boundaryLoops } from "./dxf-hatch.ts";
import { arcsAlong, type Curve, ellipse, spline, throughPoints } from "./fit-arcs.ts";
import {
  bulgeSeg,
  dist,
  type P,
  polar,
  rad,
  type Seg,
  segEnd,
  segStart,
  sub,
  TAU,
  turn,
} from "./geom.ts";
import { extent, type PolyPoint, shapeFrom } from "./model.ts";
import { blankDrafting, scaleToFit } from "./sheet.ts";
import { Snapper } from "./snap.ts";

export const MAX_DXF_BYTES = 48 * 1024 * 1024;
const MOST_PAIRS = 6_000_000;
const MOST_BLOCK_PAIRS = 1_500_000;
/** Shapes looked at, counting every repeat of a block. */
const MOST_WORK = 300_000;
const MOST_POINTS = 400_000;
const DEEPEST = 12;

export type DxfResult =
  { ok: true; drafting: Drafting; report: DxfReport } | { ok: false; reason: string };
export interface DxfReport {
  shapes: number;
  unit: DraftUnit;
  /** The file does not say its unit. */
  guessed: boolean;
  /** Things left out or changed, ready to be shown. */
  notes: string[];
  /** The notes, told apart. */
  changed: string[];
  dropped: string[];
}
export interface DxfOptions {
  /** Overrides the unit written in the file. */
  unit?: DraftUnit;
  newId?: () => string;
}

const UNITS: Record<number, [mm: number, unit: DraftUnit]> = {
  1: [25.4, "in"],
  2: [304.8, "ft"],
  3: [1609344, "ft"],
  4: [1, "mm"],
  5: [10, "cm"],
  6: [1000, "m"],
  7: [1e6, "m"],
  8: [25.4e-6, "in"],
  9: [0.0254, "in"],
  10: [914.4, "ft"],
  13: [0.001, "mm"],
  14: [100, "cm"],
};
const UNIT_MM: Record<DraftUnit, number> = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 };

interface Raw {
  type: string;
  codes: number[];
  values: string[];
  /** Vertices of an old polyline, attributes of an insert. */
  parts?: Raw[];
}
const num = (v: string | undefined): number => {
  const n = v === undefined ? 0 : Number.parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};
const has = (r: Raw, code: number) => r.codes.includes(code);
const str = (r: Raw, code: number): string | undefined => r.values[r.codes.indexOf(code)];
const val = (r: Raw, code: number, other = 0): number => (has(r, code) ? num(str(r, code)) : other);
const at = (r: Raw, code: number): P => [val(r, code), val(r, code + 10)];
const all = (r: Raw, code: number): number[] =>
  r.codes.flatMap((c, i) => (c === code ? [num(r.values[i])] : []));

function decode(bytes: Uint8Array): string | null {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 65536));
  if (head.startsWith("AutoCAD Binary DXF")) return null;
  const version = /\$ACADVER\s+1\s+(AC\d{4})/.exec(head)?.[1] ?? "AC1009";
  const page = /\$DWGCODEPAGE\s+3\s+ANSI_(\d{3,4})/i.exec(head)?.[1];
  const names: Record<string, string> = {
    "932": "shift_jis",
    "936": "gbk",
    "949": "euc-kr",
    "950": "big5",
    "874": "windows-874",
  };
  if (version < "AC1021" && !(bytes[0] === 0xef && bytes[1] === 0xbb)) {
    try {
      return new TextDecoder(page ? (names[page] ?? `windows-${page}`) : "windows-1252").decode(
        bytes,
      );
    } catch {
      return new TextDecoder("windows-1252").decode(bytes);
    }
  }
  return new TextDecoder("utf-8").decode(bytes);
}

/** Group codes and values, one after the other, without splitting the whole file into lines. */
class Pairs {
  code = -1;
  value = "";
  count = 0;
  private i = 0;
  private readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
  private line(): string | null {
    const { text, i } = this;
    if (i >= text.length) return null;
    let end = text.indexOf("\n", i);
    if (end < 0) end = text.length;
    this.i = end + 1;
    return text.slice(i, text.charCodeAt(end - 1) === 13 && end > i ? end - 1 : end);
  }
  next(): boolean {
    const code = this.line();
    const value = this.line();
    if (code === null || value === null || ++this.count > MOST_PAIRS) return false;
    const n = Number.parseInt(code, 10);
    if (!Number.isInteger(n)) return false;
    this.code = n;
    // The largest strings DXF allows are 2049 long; hostile ones are cut.
    this.value = value.length > 4096 ? value.slice(0, 4096) : value;
    return true;
  }
}

const plain = (s: string): string =>
  s
    .replace(/\\U\+([0-9a-f]{4})/gi, (_, h: string) => String.fromCharCode(Number.parseInt(h, 16)))
    .replace(/%%([cdp%])/gi, (_, c: string) => ({ c: "⌀", d: "°", p: "±" })[c.toLowerCase()] ?? "%")
    .replace(/%%[uok]/gi, "")
    .replace(/%%(\d{3})/g, (_, n: string) => String.fromCharCode(Number(n)));

/** MTEXT without its formatting codes. */
export function plainMText(raw: string): string {
  let out = "";
  const s = plain(raw.replace(/\\U\+/gi, "\\U+"));
  for (let i = 0; i < s.length; i++) {
    const c = s[i] as string;
    if (c === "{" || c === "}") continue;
    if (c === "^" && s[i + 1] === "J") {
      out += "\n";
      i++;
      continue;
    }
    if (c !== "\\") {
      out += c;
      continue;
    }
    const code = s[++i] ?? "";
    if (code === "P" || code === "X") out += "\n";
    else if (code === "~") out += " ";
    else if ("\\{}".includes(code)) out += code;
    else if (code === "S") {
      const end = s.indexOf(";", i);
      const stop = end < 0 ? s.length : end;
      out += s
        .slice(i + 1, stop)
        .replace(/[#^]/, "/")
        .trim();
      i = stop;
    } else if ("ACFHQTWfpc".includes(code)) {
      const end = s.indexOf(";", i);
      i = end < 0 ? s.length : end;
    }
  }
  return out;
}

/** x' = a·x + c·y + e, y' = b·x + d·y + f */
type Affine = readonly [a: number, b: number, c: number, d: number, e: number, f: number];
const SAME: Affine = [1, 0, 0, 1, 0, 0];
const chain = (m: Affine, n: Affine): Affine => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const put = (m: Affine, p: P): P => [
  m[0] * p[0] + m[2] * p[1] + m[4],
  m[1] * p[0] + m[3] * p[1] + m[5],
];
const swing = (m: Affine, p: P): P => [m[0] * p[0] + m[2] * p[1], m[1] * p[0] + m[3] * p[1]];
/** Turns and scales evenly, maybe mirrored: circles stay circles. */
const even = (m: Affine): boolean => {
  const size = Math.hypot(m[0], m[1]);
  return (
    Math.abs(Math.hypot(m[2], m[3]) - size) <= 1e-9 * size &&
    Math.abs(m[0] * m[2] + m[1] * m[3]) <= 1e-9 * size * size
  );
};

export function readDxf(bytes: Uint8Array, options: DxfOptions = {}): DxfResult {
  if (bytes.length > MAX_DXF_BYTES) return { ok: false, reason: "The file is larger than 48 MB." };
  const text = decode(bytes);
  if (text === null)
    return { ok: false, reason: "Binary DXF files cannot be read. Save it as ASCII DXF." };
  const newId = options.newId ?? (() => createId("e"));
  const pairs = new Pairs(text);

  // ── what the reader collects ──
  let insUnits = 0;
  let metric: boolean | null = null;
  const layers = new Map<string, DraftLayer & { frozen: boolean }>();
  const lineKinds = new Map<string, DraftLayer["line"]>();
  const blocks = new Map<string, { base: P; body: Raw[] }>();
  let blockPairs = 0;
  const skipped = new Map<string, number>();
  const skip = (what: string) => void skipped.set(what, (skipped.get(what) ?? 0) + 1);
  const entities: Record<string, DraftEntity> = {};
  let count = 0;
  let points = 0;
  let work = 0;
  let full = false;
  let curves = 0;
  let mm = 1;
  let section = "";
  let sawEntities = false;

  const nameLine = (name: string): DraftLayer["line"] => {
    const n = name.toUpperCase();
    if (/CENT(ER|RE)|DASHDOT|CHAIN|ACAD_ISO(04|08|10)|MITTE/.test(n)) return "centre";
    if (/PHANTOM|DIVIDE|ACAD_ISO(05|09|12)/.test(n)) return "phantom";
    if (/^DOT|DOTTED|ACAD_ISO07/.test(n)) return "dotted";
    if (/DASH|HIDDEN|ACAD_ISO0[23]|STRICH/.test(n)) return "dashed";
    return lineKinds.get(n) ?? "solid";
  };
  const layerIds = new Map<string, string>();
  const used: DraftLayer[] = [];
  const colourOf = (r: Raw): string | null => {
    if (has(r, 420)) return `#${(val(r, 420) & 0xffffff).toString(16).padStart(6, "0")}`;
    const n = Math.abs(Math.round(val(r, 62, 256)));
    return n === 0 || n > 255 ? null : numberedColour(n);
  };
  const seen = (hex: string): string => (hex.toLowerCase() === "#ffffff" ? "#000000" : hex);

  /** Our layers carry the colour and line; a shape with its own gets a layer beside its own one. */
  const layerFor = (r: Raw, inherited: string | null): string => {
    const own = (str(r, 8) ?? "0").slice(0, 100);
    const name = own === "0" && inherited !== null ? inherited : own;
    const colour = colourOf(r);
    const line = str(r, 6);
    const kind = line && !/^by(layer|block)$/i.test(line) ? nameLine(line) : null;
    const base = layers.get(name.toLowerCase());
    const c = colour && seen(colour) !== base?.color ? seen(colour) : null;
    const k = kind && kind !== (base?.line ?? "solid") ? kind : null;
    const w = val(r, 370, -1);
    const width =
      w > 0 && Math.abs(w / 100 - (base?.width ?? 0.25)) > 0.001
        ? Math.min(5, Math.max(0.05, w / 100))
        : null;
    const key = `${name.toLowerCase()}|${c ?? ""}|${k ?? ""}|${width ?? ""}`;
    const known = layerIds.get(key);
    if (known) return known;
    if (used.length >= 900) return (used[0] as DraftLayer).id;
    const id = `l_${used.length.toString(36)}`;
    const label = [plain(name) || "0", c, k, width && `${width} mm`].filter(Boolean).join(" · ");
    used.push({
      id,
      name: label.slice(0, 120),
      color: c ?? base?.color ?? "#000000",
      width: width ?? base?.width ?? 0.25,
      line: k ?? base?.line ?? "solid",
      ...((base?.hidden || base?.frozen) && { hidden: true }),
      ...(base?.locked && { locked: true }),
    });
    layerIds.set(key, id);
    return id;
  };

  const fits = (e: DraftEntity): boolean =>
    JSON.stringify(e, (_, v) =>
      typeof v === "number" && !(Math.abs(v) <= DRAFT_REACH) ? "bad" : v,
    ).indexOf('"bad"') < 0;
  const take = (e: DraftEntity): string | null => {
    if (count >= MAX_DRAFT_ENTITIES || points > MOST_POINTS) {
      full = true;
      return null;
    }
    if (e.type === "polyline") {
      if (e.points.length < 2) return null;
      points += e.points.length;
    }
    if (e.type === "polyline" && e.points.length > 20_000) {
      // Longer than one shape may be: several that follow each other.
      let last: string | null = null;
      const ring = e.closed ? [...e.points, e.points[0] as PolyPoint] : e.points;
      for (let i = 0; i < ring.length - 1; i += 19_999) {
        last = take({ ...e, id: newId(), closed: false, points: ring.slice(i, i + 20_000) });
      }
      return last;
    }
    if (!fits(e)) {
      skip("shapes too far away or broken");
      return null;
    }
    entities[e.id] = e;
    count++;
    return e.id;
  };
  const takePath = (segs: Seg[], closed: boolean, layer: string): string | null => {
    const good = segs.filter((s) => (s.k === "l" ? dist(s.a, s.b) > 0 : s.r > 0 && s.sweep !== 0));
    if (good.length === 0) return null;
    return take(
      shapeFrom(good, closed && (good.length > 1 || good[0]?.k === "a"), { id: newId(), layer }),
    );
  };
  /** A path that went through a transform which is not even: arcs become parts of ellipses. */
  const bentPath = (segs: readonly Seg[], m: Affine): Seg[] => {
    if (even(m)) {
      const k = Math.hypot(m[0], m[1]);
      const mirrored = m[0] * m[3] - m[1] * m[2] < 0;
      return segs.map((s): Seg => {
        if (s.k === "l") return { k: "l", a: put(m, s.a), b: put(m, s.b) };
        const c = put(m, s.c);
        const from = sub(put(m, segStart(s)), c);
        return {
          k: "a",
          c,
          r: s.r * k,
          a0: Math.atan2(from[1], from[0]),
          sweep: mirrored ? -s.sweep : s.sweep,
        };
      });
    }
    curves++;
    return segs.flatMap((s): Seg[] => {
      if (s.k === "l") return [{ k: "l", a: put(m, s.a), b: put(m, s.b) }];
      const c = put(m, s.c);
      const [u, v] = [swing(m, [s.r, 0]), swing(m, [0, s.r])];
      const curve: Curve = (t) => {
        const [cos, sin] = [Math.cos(t), Math.sin(t)];
        const way = Math.sign(s.sweep) || 1;
        return {
          p: [c[0] + u[0] * cos + v[0] * sin, c[1] + u[1] * cos + v[1] * sin],
          d: [way * (v[0] * cos - u[0] * sin), way * (v[1] * cos - u[1] * sin)],
        };
      };
      return curveArcs(curve, s.a0, s.a0 + s.sweep, Math.hypot(...u) + Math.hypot(...v));
    });
  };
  const curveArcs = (c: Curve, from: number, to: number, size: number): Seg[] =>
    arcsAlong(c, from, to, Math.max(1e-4, Math.min(0.05, size * 1e-5)), 4000);

  const polyline = (r: Raw): { segs: Seg[]; closed: boolean } => {
    const closed = (val(r, 70) & 1) === 1;
    const list: [number, number, number][] = [];
    if (r.type === "LWPOLYLINE") {
      r.codes.forEach((c, i) => {
        const v = num(r.values[i]);
        if (c === 10) list.push([v, 0, 0]);
        else if (c === 20 && list.length) (list.at(-1) as number[])[1] = v;
        else if (c === 42 && list.length) (list.at(-1) as number[])[2] = v;
      });
    } else {
      for (const v of r.parts ?? []) {
        // Points that only steer a curve are not on it.
        if (v.type !== "VERTEX" || val(v, 70) & 16) continue;
        list.push([val(v, 10), val(v, 20), val(v, 42)]);
      }
    }
    const clean = list.filter(
      (p, i) => i === 0 || p[0] !== list[i - 1]?.[0] || p[1] !== list[i - 1]?.[1],
    );
    const first = clean[0];
    const last = clean.at(-1);
    if (closed && clean.length > 2 && first && last && first[0] === last[0] && first[1] === last[1])
      clean.pop();
    const segs: Seg[] = [];
    for (let i = 0; i < clean.length - (closed ? 0 : 1); i++) {
      const [a, b] = [clean[i], clean[(i + 1) % clean.length]] as [number[], number[]];
      segs.push(
        bulgeSeg(
          [a[0] as number, a[1] as number],
          [b[0] as number, b[1] as number],
          a[2] as number,
        ),
      );
    }
    return { segs, closed: closed && clean.length > 1 };
  };

  const words = (r: Raw, m: Affine, layer: string) => {
    const multi = r.type === "MTEXT";
    const raw = multi
      ? r.codes.flatMap((c, i) => (c === 3 || c === 1 ? [r.values[i] as string] : [])).join("")
      : (str(r, 1) ?? "");
    const text = (multi ? plainMText(raw) : plain(raw)).trimEnd().slice(0, 2000);
    if (!text.trim()) return;
    const k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
    const height = val(r, 40, 2.5) * k;
    if (!(height > 0)) return;
    let align: "left" | "centre" | "right" = "left";
    let p = at(r, 10);
    let dir: P = polar(val(r, 50));
    if (multi) {
      if (has(r, 11)) dir = at(r, 11);
      const place = Math.max(1, Math.min(9, val(r, 71, 1))) - 1;
      align = (["left", "centre", "right"] as const)[place % 3] as typeof align;
      const lines = text.split("\n").length;
      // From the top, middle or bottom of the block to the first baseline.
      const down = [1, 1 - (((lines - 1) * 1.7 + 1) / 2 + 0), 0][Math.floor(place / 3)] as number;
      const drop = (Math.floor(place / 3) === 2 ? -(lines - 1) * 1.7 : down) * val(r, 40, 2.5);
      const l = Math.hypot(...dir) || 1;
      p = [p[0] + (dir[1] / l) * drop, p[1] - (dir[0] / l) * drop];
    } else {
      const h = val(r, 72);
      if ([1, 2, 4].includes(h) || val(r, r.type === "TEXT" ? 73 : 74) > 0) {
        align = h === 2 ? "right" : h === 0 ? "left" : "centre";
        p = at(r, 11);
        const v = val(r, r.type === "TEXT" ? 73 : 74);
        const drop = (v === 3 ? 1 : v === 2 || h === 4 ? 0.5 : 0) * val(r, 40);
        p = [p[0] + dir[1] * drop, p[1] - dir[0] * drop];
      }
    }
    const d = swing(m, dir);
    const angle = (Math.atan2(d[1], d[0]) * 180) / Math.PI;
    const where = put(m, p);
    take({
      id: newId(),
      layer,
      type: "text",
      at: [where[0], where[1]],
      text,
      // In millimetres of the drawing for now; the scale of the sheet is chosen at the end.
      height,
      angle: Math.round(angle * 1e9) / 1e9,
      align,
    });
  };

  const show = (r: Raw, m: Affine, inherited: string | null, depth: number) => {
    if (++work > MOST_WORK) full = true;
    if (full) return;
    if (val(r, 67) === 1 && depth === 0) return skip("shapes on layout sheets");
    if (val(r, 60) === 1) return skip("hidden shapes");
    // Seen from behind (0, 0, -1), the drawing is mirrored; tilted planes have no place in it.
    if (r.type !== "HATCH" || has(r, 230)) {
      const n = [val(r, 210), val(r, 220), val(r, 230, 1)];
      if (Math.abs(n[0] as number) > 1e-6 || Math.abs(n[1] as number) > 1e-6)
        return skip("tilted shapes");
      if (
        (n[2] as number) < 0 &&
        !["LINE", "SPLINE", "ELLIPSE", "MTEXT", "DIMENSION"].includes(r.type)
      ) {
        m = chain(m, [-1, 0, 0, 1, 0, 0]);
      }
    }
    const layer = () => layerFor(r, inherited);
    switch (r.type) {
      case "LINE":
        return void takePath(bentPath([{ k: "l", a: at(r, 10), b: at(r, 11) }], m), false, layer());
      case "CIRCLE":
        return void takePath(
          bentPath([{ k: "a", c: at(r, 10), r: val(r, 40), a0: 0, sweep: TAU }], m),
          true,
          layer(),
        );
      case "ARC": {
        const from = rad(val(r, 50));
        const sweep = turn(rad(val(r, 51)) - from) || TAU;
        return void takePath(
          bentPath([{ k: "a", c: at(r, 10), r: val(r, 40), a0: from, sweep }], m),
          false,
          layer(),
        );
      }
      case "LWPOLYLINE":
      case "POLYLINE": {
        if (r.type === "POLYLINE" && val(r, 70) & (16 | 64)) return skip("meshes");
        const { segs, closed } = polyline(r);
        return void takePath(bentPath(segs, m), closed, layer());
      }
      case "ELLIPSE": {
        const curve = ellipse(at(r, 10), at(r, 11), val(r, 40, 1) * (val(r, 230, 1) < 0 ? -1 : 1));
        const from = val(r, 41, 0);
        let to = val(r, 42, TAU);
        if (to <= from) to += TAU;
        curves++;
        const through = affineCurve(curve, m);
        const size = Math.hypot(...at(r, 11)) * (Math.hypot(m[0], m[1]) + Math.hypot(m[2], m[3]));
        if (!(size > 0)) return;
        return void takePath(curveArcs(through, from, to, size), to - from >= TAU - 1e-9, layer());
      }
      case "SPLINE":
        return showSpline(r, m, layer);
      case "TEXT":
      case "MTEXT":
      case "ATTRIB":
        if (r.type === "ATTRIB" && val(r, 70) & 1) return;
        return words(r, m, layer());
      case "SOLID":
      case "TRACE": {
        const c = [10, 11, 13, 12].map((code) => put(m, has(r, code) ? at(r, code) : at(r, 12)));
        const ring = c.filter((p, i) => dist(p, c[(i + 3) % 4] as P) > 0);
        if (ring.length < 3) return;
        return solid(
          [ring.map((a, i): Seg => ({ k: "l", a, b: ring[(i + 1) % ring.length] as P }))],
          layer(),
        );
      }
      case "HATCH": {
        const loops = boundaryLoops(r.codes, r.values).map((loop) => bentPath(loop, m));
        const usable = loops.filter((l) => l.length > 0);
        if (usable.length === 0) return skip("hatches without an outline");
        const step =
          Math.hypot(val(r, 45), val(r, 46)) * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
        const name = (str(r, 2) ?? "").toUpperCase();
        const turned = val(r, 52);
        return solid(usable, layer(), val(r, 70) === 1 ? undefined : { name, step, angle: turned });
      }
      case "INSERT": {
        const block = blocks.get((str(r, 2) ?? "").toLowerCase());
        if (!block) return skip("missing blocks");
        if (depth >= DEEPEST) return skip("blocks nested too deeply");
        const onLayer = str(r, 8) ?? "0";
        const inside = onLayer === "0" ? inherited : onLayer;
        const [c, s] = polar(val(r, 50));
        const [sx, sy] = [val(r, 41, 1) || 1, val(r, 42, 1) || 1];
        const [cols, rows] = [val(r, 70, 1), val(r, 71, 1)].map((n) =>
          Math.max(1, Math.min(1000, Math.round(n))),
        ) as [number, number];
        for (let i = 0; i < rows && !full; i++) {
          for (let j = 0; j < cols && !full; j++) {
            const [dx, dy] = [j * val(r, 44), i * val(r, 45)];
            const o = at(r, 10);
            const place: Affine = [
              c * sx,
              s * sx,
              -s * sy,
              c * sy,
              o[0] + c * dx - s * dy,
              o[1] + s * dx + c * dy,
            ];
            const local = chain(chain(m, place), [1, 0, 0, 1, -block.base[0], -block.base[1]]);
            for (const child of block.body) {
              show(child, local, inside, depth + 1);
              if (full) break;
            }
          }
        }
        for (const a of r.parts ?? []) if (a.type === "ATTRIB") show(a, m, inside, depth + 1);
        return;
      }
      case "DIMENSION":
        return showDimension(r, m, layer, inherited, depth);
      case "LEADER": {
        const xs = all(r, 10);
        const ys = all(r, 20);
        const pts = xs.map((x, i): P => put(m, [x, ys[i] ?? 0]));
        return void takePath(
          pts.slice(1).map((b, i): Seg => ({ k: "l", a: pts[i] as P, b })),
          false,
          layer(),
        );
      }
      case "ATTDEF":
      case "VIEWPORT":
      case "SEQEND":
        return;
      case "POINT":
        return skip("points");
      default:
        return skip(`${r.type.slice(0, 40).toLowerCase()} objects`);
    }
  };
  const affineCurve =
    (c: Curve, m: Affine): Curve =>
    (t) => {
      const { p, d } = c(t);
      return { p: put(m, p), d: swing(m, d) };
    };

  const showSpline = (r: Raw, m: Affine, layer: () => string) => {
    const degree = Math.round(val(r, 71, 3));
    const knots = all(r, 40);
    const [xs, ys] = [all(r, 10), all(r, 20)];
    const control = xs.map((x, i): P => put(m, [x, ys[i] ?? 0]));
    const closed = (val(r, 70) & 1) === 1;
    const ready =
      control.length > degree &&
      degree >= 1 &&
      degree <= 11 &&
      knots.length === control.length + degree + 1;
    curves++;
    const size = (ps: P[]) => ps.slice(1).reduce((sum, p, i) => sum + dist(p, ps[i] as P), 0);
    const out: Seg[] = [];
    if (ready) {
      const weights = all(r, 41);
      const curve = spline(
        degree,
        knots,
        control,
        weights.length === control.length ? weights : undefined,
      );
      // Every span on its own, so that corners at repeated knots stay corners.
      for (let i = degree; i < control.length; i++) {
        const [a, b] = [knots[i] as number, knots[i + 1] as number];
        const gap = (b - a) * 1e-9;
        if (b > a) out.push(...curveArcs(curve, a, b - gap, size(control)));
        if (out.length > 20_000) break;
      }
    } else {
      const [fx, fy] = [all(r, 11), all(r, 21)];
      const through = fx.map((x, i): P => put(m, [x, fy[i] ?? 0]));
      if (through.length < 2) return skip("broken curves");
      const curve = throughPoints(through, closed);
      for (let i = 0; i < through.length - (closed ? 0 : 1); i++) {
        out.push(...curveArcs(curve, i, i + 1 - 1e-12, size(through)));
      }
    }
    const ends = out.length > 1 && dist(segStart(out[0] as Seg), segEnd(out.at(-1) as Seg)) < 1e-4;
    takePath(out, ends, layer());
  };

  /** A filled area. Its outline is kept on a hidden layer, because only its inside was drawn. */
  const solid = (
    loops: Seg[][],
    layer: string,
    lines?: { name: string; step: number; angle: number },
  ) => {
    const ids = loops.flatMap((l) => takePath(l, true, hiddenLayer()) ?? []);
    if (ids.length === 0) return;
    const pattern = !lines
      ? "solid"
      : /ANSI32|STEEL|DOUBLE/.test(lines.name)
        ? "double"
        : /ANSI37|CROSS|NET|SQUARE/.test(lines.name)
          ? "cross"
          : /BRICK|AR-B8|AR-B88|BRSTD/.test(lines.name)
            ? "brick"
            : /CONC|SAND/.test(lines.name)
              ? "concrete"
              : /INSUL|BATT|HONEY/.test(lines.name)
                ? "insulation"
                : /EARTH|GRASS/.test(lines.name)
                  ? "earth"
                  : /DOT/.test(lines.name)
                    ? "dots"
                    : "lines";
    if (lines && pattern === "lines" && !/ANSI31|^LINE|_LINES$|^_?USER/.test(lines.name))
      otherPatterns.add(lines.name || "unnamed");
    take({
      id: newId(),
      layer,
      type: "hatch",
      of: ids.slice(0, 500),
      pattern,
      // Millimetres of the drawing until the scale is known.
      spacing: lines?.step ? lines.step / (pattern === "double" ? 2 : 1) : 0,
      angle: lines?.angle ?? 0,
    });
  };
  const otherPatterns = new Set<string>();
  let outlines: string | null = null;
  const hiddenLayer = (): string => {
    if (!outlines) {
      outlines = `l_${used.length.toString(36)}`;
      used.push({
        id: outlines,
        name: "Hatch outlines",
        color: "#808080",
        width: 0.13,
        line: "solid",
        hidden: true,
      });
    }
    return outlines;
  };

  const showDimension = (
    r: Raw,
    m: Affine,
    layer: () => string,
    inherited: string | null,
    depth: number,
  ) => {
    const type = val(r, 70) & 7;
    const own = (str(r, 1) ?? "").trim();
    const said =
      own && own !== "<>" ? { text: plainMText(own).replace(/\n/g, " ").slice(0, 80) } : {};
    const p = (code: number): [number, number] => [...put(m, at(r, code))] as [number, number];
    const base = { id: newId(), layer: layer(), ...said };
    const angleBy = Math.atan2(m[1], m[0]) * (180 / Math.PI);
    if (even(m) && (type === 0 || type === 1) && has(r, 13) && has(r, 14)) {
      const [a, b, q] = [p(13), p(14), p(10)];
      const linear = type === 0;
      const angle = linear ? (((val(r, 50) + angleBy) % 360) + 360) % 360 : 0;
      const d = linear ? polar(angle) : dirOf(a, b);
      const v = sub(q, a);
      take({
        ...base,
        type: "dimension",
        kind: linear ? "linear" : "aligned",
        from: { p: a },
        to: { p: b },
        off: d[0] * v[1] - d[1] * v[0],
        ...(linear && { angle }),
      });
      return;
    }
    if (even(m) && type === 5 && has(r, 15)) {
      const [a, b, c, on] = [p(13), p(14), p(15), p(10)];
      const aim = (x: P) => Math.atan2(x[1] - c[1], x[0] - c[0]);
      const inFirst = turn(aim(on) - aim(a)) <= turn(aim(b) - aim(a));
      take({
        ...base,
        type: "angle",
        corner: { p: c },
        from: { p: inFirst ? a : b },
        to: { p: inFirst ? b : a },
        off: dist(on, c),
      });
      return;
    }
    if (even(m) && (type === 3 || type === 4) && has(r, 15)) {
      const [q, tip] = [p(10), p(15)];
      const centre: P = type === 4 ? q : [(q[0] + tip[0]) / 2, (q[1] + tip[1]) / 2];
      rounds.push({ centre, tip, across: type === 3, words: p(11), base });
      return;
    }
    const block = blocks.get((str(r, 2) ?? "").toLowerCase());
    if (!block) return skip("dimensions without a picture");
    drawnDimensions++;
    for (const child of block.body) show(child, m, str(r, 8) ?? inherited, depth + 1);
  };
  const dirOf = (a: P, b: P): P => {
    const l = dist(a, b) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  };
  let drawnDimensions = 0;
  const rounds: {
    centre: P;
    tip: P;
    across: boolean;
    words: P;
    base: { id: string; layer: string; text?: string };
  }[] = [];

  // ── through the file, once ──
  let raw: Raw | null = null;
  let parent: Raw | null = null;
  let block: { name: string; base: P; body: Raw[] } | null = null;
  let table = "";
  const finish = () => {
    const r = raw;
    raw = null;
    if (!r) return;
    if (section === "TABLES") {
      if (r.type === "LAYER") {
        const name = str(r, 2) ?? "0";
        const flags = val(r, 70);
        if (layers.size < 5000) {
          const width = val(r, 370, -3);
          layers.set(name.toLowerCase(), {
            id: "",
            name,
            color: seen(colourOf(r) ?? "#000000"),
            width: width > 0 ? Math.min(5, Math.max(0.05, width / 100)) : 0.25,
            line: nameLine(str(r, 6) ?? ""),
            frozen: (flags & 1) === 1,
            ...(val(r, 62) < 0 && { hidden: true }),
            ...(flags & 4 && { locked: true }),
          });
        }
      } else if (r.type === "LTYPE" && lineKinds.size < 5000) {
        const dash = all(r, 49);
        const kind =
          dash.length === 0
            ? "solid"
            : dash.length <= 2
              ? dash[0] === 0
                ? "dotted"
                : "dashed"
              : dash.length <= 4
                ? "centre"
                : "phantom";
        lineKinds.set((str(r, 2) ?? "").toUpperCase(), kind);
      }
      return;
    }
    // Vertices and attributes belong to what came before them.
    if (r.type === "SEQEND") {
      const whole = parent;
      parent = null;
      if (whole) deliver(whole);
      return;
    }
    if (parent && (r.type === "VERTEX" || r.type === "ATTRIB")) {
      parent.parts ??= [];
      if (parent.parts.length < 200_000) parent.parts.push(r);
      return;
    }
    if (parent) {
      const whole = parent;
      parent = null;
      deliver(whole);
    }
    if (r.type === "POLYLINE" || (r.type === "INSERT" && val(r, 66) === 1)) parent = r;
    else deliver(r);
  };
  const deliver = (r: Raw) => {
    if (section === "BLOCKS") {
      if (r.type === "BLOCK")
        block = { name: (str(r, 2) ?? "").toLowerCase(), base: at(r, 10), body: [] };
      else if (r.type === "ENDBLK") {
        if (block) blocks.set(block.name, block);
        block = null;
      } else if (block && blockPairs < MOST_BLOCK_PAIRS) {
        blockPairs += r.codes.length + (r.parts?.length ?? 0) * 8;
        block.body.push(r);
      } else if (block) full = true;
    } else if (section === "ENTITIES") show(r, scaleUp, null, 0);
  };
  let scaleUp: Affine = SAME;
  let variable = "";
  let unitName: DraftUnit = "mm";
  let guessed = false;
  const settleUnit = () => {
    const known = UNITS[insUnits];
    guessed = !known && !options.unit;
    unitName = options.unit ?? known?.[1] ?? (metric === false ? "in" : "mm");
    mm = options.unit ? UNIT_MM[options.unit] : (known?.[0] ?? UNIT_MM[unitName]);
    scaleUp = [mm, 0, 0, mm, 0, 0];
  };
  while (pairs.next()) {
    const { code, value } = pairs;
    if (code === 0) {
      finish();
      const type = value.trim().toUpperCase();
      if (type === "SECTION" || type === "ENDSEC" || type === "EOF") {
        if (parent) {
          deliver(parent);
          parent = null;
        }
        if (type === "EOF") break;
        section = "";
        if (type === "SECTION" && pairs.next() && pairs.code === 2) {
          section = pairs.value.trim().toUpperCase();
          if (section === "ENTITIES") {
            sawEntities = true;
            settleUnit();
          }
        }
        continue;
      }
      if (type === "TABLE") {
        table = "";
        continue;
      }
      if (
        section === "TABLES"
          ? type === "LAYER" || type === "LTYPE"
          : section === "ENTITIES" || section === "BLOCKS"
      ) {
        raw = { type, codes: [], values: [] };
      }
      continue;
    }
    if (section === "HEADER") {
      if (code === 9) variable = value.trim().toUpperCase();
      else if (variable === "$INSUNITS" && code === 70) insUnits = num(value);
      else if (variable === "$MEASUREMENT" && code === 70) metric = num(value) === 1;
    } else if (raw && raw.codes.length < 500_000) {
      raw.codes.push(code);
      raw.values.push(code === 1 || code === 3 ? value : value.trim());
    }
  }
  finish();
  if (parent) deliver(parent);
  void table;
  if (!sawEntities) return { ok: false, reason: "This is not a DXF file, or it holds no drawing." };

  // ── put together ──
  const shapesOnly = (): Record<string, DraftEntity> => entities;
  const box = extent(shapesOnly());
  if (count === 0 || (!box && !Object.values(entities).some((e) => e.type === "text"))) {
    return {
      ok: false,
      reason: skipped.size
        ? `Nothing in it can be drawn (${listOf(skipped)}).`
        : "The drawing is empty.",
    };
  }
  const d = blankDrafting(unitName);
  const size: P = box ? [box.x1 - box.x0, box.y1 - box.y0] : [100, 100];
  const scale = scaleToFit(size, unitName);
  const texts: number[] = [];
  const clampPaper = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));
  for (const [id, e] of Object.entries(entities)) {
    if (e.type === "text") {
      texts.push(e.height);
      entities[id] = { ...e, height: clampPaper(e.height / scale, 0.01, 1000) };
    } else if (e.type === "hatch") {
      entities[id] = { ...e, spacing: e.spacing > 0 ? clampPaper(e.spacing / scale, 0.2, 100) : 3 };
    }
  }
  const drafting: Drafting = {
    ...d,
    scale,
    origin: box ? [Math.round((box.x0 + box.x1) / 2), Math.round((box.y0 + box.y1) / 2)] : [0, 0],
    layers: used.length ? used : d.layers,
    entities,
  };
  tie(drafting, rounds, take);

  const changed: string[] = [];
  const dropped: string[] = [];
  if (full)
    dropped.push(
      `Only the first ${count.toLocaleString("en-GB")} shapes were read; the drawing is larger.`,
    );
  if (curves)
    changed.push(
      `${curves} ${curves === 1 ? "curve" : "curves"} became arcs that stay within 0.05 mm.`,
    );
  if (drawnDimensions)
    changed.push(
      `${drawnDimensions} dimensions are lines and text, because their kind has no counterpart.`,
    );
  if (otherPatterns.size)
    changed.push(`Hatches drawn with plain lines: ${[...otherPatterns].slice(0, 6).join(", ")}.`);
  if (skipped.size) dropped.push(`Left out: ${listOf(skipped)}.`);
  const notes = [...dropped, ...changed];
  const report = { shapes: count, unit: unitName, guessed, notes, changed, dropped };
  return { ok: true, drafting, report };
}

const listOf = (m: Map<string, number>): string =>
  [...m]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([k, n]) => `${n} ${k}`)
    .join(", ");

/** Dimensions in a file only know places. Where a shape has a point there, they hold on to it. */
function tie(
  d: Drafting,
  rounds: readonly {
    centre: P;
    tip: P;
    across: boolean;
    words: P;
    base: { id: string; layer: string; text?: string };
  }[],
  take: (e: DraftEntity) => string | null,
) {
  const snapper = new Snapper(d);
  const kinds = new Set(["end", "mid", "centre", "quarter", "crossing"] as const);
  const hold = (a: { p: [number, number] }) =>
    snapper.snap(a.p, { reach: 1e-3, kinds })?.anchor ?? a;
  for (const [id, e] of Object.entries(d.entities)) {
    if (e.type === "dimension" && "p" in e.from && "p" in e.to) {
      d.entities[id] = { ...e, from: hold(e.from), to: hold(e.to) };
    } else if (e.type === "angle" && "p" in e.corner && "p" in e.from && "p" in e.to) {
      d.entities[id] = { ...e, corner: hold(e.corner), from: hold(e.from), to: hold(e.to) };
    }
  }
  for (const { centre, tip, across, words, base } of rounds) {
    const on = snapper.index
      .near({ x0: tip[0] - 0.01, y0: tip[1] - 0.01, x1: tip[0] + 0.01, y1: tip[1] + 0.01 })
      .find(
        (n) =>
          n.seg.k === "a" &&
          dist(n.seg.c, centre) < 0.01 &&
          Math.abs(n.seg.r - dist(tip, centre)) < 0.01,
      );
    const v = sub(tip, centre);
    const turned = (Math.atan2(v[1], v[0]) * 180) / Math.PI;
    let of = on && { e: on.id, ...(d.entities[on.id]?.type === "polyline" && { s: on.s }) };
    if (!of) {
      // The circle itself is missing: a point of the dimension is better than none.
      const id = take({
        id: base.id.replace(/^e_/, "e_R"),
        layer: base.layer,
        type: "arc",
        c: [centre[0], centre[1]],
        r: dist(tip, centre),
        from: turned - 5,
        to: turned + 5,
      });
      if (!id) continue;
      of = { e: id };
    }
    take({ ...base, type: "radius", of, across, turn: turned, off: dist(words, centre) });
  }
}
