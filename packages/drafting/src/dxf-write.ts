/**
 * A drawing as a DXF file (AC1018, the format of 2004, which every CAD program reads). Lines stay
 * lines and arcs stay arcs, dimensions are real dimensions with their picture in a block, hatches
 * keep their pattern. Layout of the file: "DXF Reference", Autodesk; checked with ezdxf.
 */
import type { DraftEntity, Drafting, DraftLayer } from "@rune/document";
import { nearestNumber, rgbOf } from "./colours.ts";
import {
  type Box,
  deg,
  isFull,
  joinBoxes,
  type P,
  polar,
  rad,
  type Seg,
  segEnd,
  segStart,
} from "./geom.ts";
import { PATTERNS } from "./hatch.ts";
import { dashOf, hatchRegion, type Mark, measured, pictureOf, textCorners } from "./marks.ts";
import { anchorAt, boxOf, isShape, polyPoints, sideOf } from "./model.ts";
import type { Region } from "./region.ts";
import { MM } from "./units.ts";

type Pair = [code: number, value: string | number];
const REAL = (code: number) =>
  (code >= 10 && code < 60) || (code >= 140 && code < 150) || (code >= 210 && code < 240);

/** All digits, never with an exponent. */
function real(n: number): string {
  if (!Number.isFinite(n) || n === 0) return "0.0";
  const s = String(n);
  if (s.includes("e"))
    return n
      .toFixed(Math.abs(n) < 1 ? 16 : 1)
      .replace(/0+$/, "")
      .replace(/\.$/, ".0");
  return s.includes(".") ? s : `${s}.0`;
}

/** Text in plain ASCII, with the codes CAD programs know for other signs. */
export function dxfText(text: string): string {
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0) as number;
    if (ch === "⌀" || ch === "∅") out += "%%c";
    else if (ch === "°") out += "%%d";
    else if (ch === "±") out += "%%p";
    else if (code < 32) out += " ";
    else if (code < 127) out += ch;
    else if (code <= 0xffff) out += `\\U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
    else out += "?";
  }
  return out;
}
const mtext = (text: string): string => dxfText(text).replace(/\\(?!U\+)|[{}]/g, (c) => `\\${c}`);

const WEIGHTS = [
  0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200,
  211,
];
const weight = (mm: number): number =>
  WEIGHTS.reduce((a, b) => (Math.abs(b - mm * 100) < Math.abs(a - mm * 100) ? b : a));

const LINE_NAMES: Record<DraftLayer["line"], string> = {
  solid: "CONTINUOUS",
  dashed: "DASHED",
  centre: "CENTER",
  dotted: "DOT",
  phantom: "PHANTOM",
};

/** Names the format does not allow, made safe and unique. */
function layerNames(layers: readonly DraftLayer[]): Map<string, string> {
  const used = new Set<string>();
  return new Map(
    layers.map((l) => {
      const base =
        dxfText(l.name.replace(/[<>/\\":;?*|=`,]/g, "_").trim()).slice(0, 200) || "Layer";
      let name = base;
      for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base}_${i}`;
      used.add(name.toLowerCase());
      return [l.id, name];
    }),
  );
}

export interface DxfFile {
  text: string;
  /** Unit of the numbers in the file. */
  unit: "mm" | "cm" | "m" | "in";
}

export function writeDxf(d: Drafting): DxfFile {
  const unit = d.unit === "ft" ? "in" : d.unit;
  const per = MM[unit];
  const names = layerNames(d.layers);
  const lines: string[] = [];
  let handle = 0x100;
  const next = () => (handle++).toString(16).toUpperCase();
  let sink = lines;
  const put = (...pairs: Pair[]) => {
    for (const [code, value] of pairs) {
      sink.push(
        String(code),
        typeof value === "number" && REAL(code) ? real(value) : String(value),
      );
    }
  };
  const xy = (code: number, p: P): Pair[] => [
    [code, p[0] / per],
    [code + 10, p[1] / per],
    [code + 20, 0],
  ];
  const flat = (code: number, p: P): Pair[] => xy(code, p).slice(0, 2);

  const MODEL = next();
  const PAPER = next();
  const start = (type: string, layer: string, owner: string, sub: string, more: Pair[] = []) => {
    put([0, type], [5, next()], [330, owner], [100, "AcDbEntity"], [8, layer], ...more, [100, sub]);
  };

  const seg = (s: Seg, layer: string, owner: string, more: Pair[] = []) => {
    if (s.k === "l") {
      start("LINE", layer, owner, "AcDbLine", more);
      put(...xy(10, s.a), ...xy(11, s.b));
    } else if (isFull(s)) {
      start("CIRCLE", layer, owner, "AcDbCircle", more);
      put(...xy(10, s.c), [40, s.r / per]);
    } else {
      start("ARC", layer, owner, "AcDbCircle", more);
      const [a, b] = s.sweep > 0 ? [s.a0, s.a0 + s.sweep] : [s.a0 + s.sweep, s.a0];
      const turnOf = (x: number) => ((deg(x) % 360) + 360) % 360;
      put(...xy(10, s.c), [40, s.r / per], [100, "AcDbArc"], [50, turnOf(a)], [51, turnOf(b)]);
    }
  };
  const words = (m: Extract<Mark, { k: "text" }>, layer: string, owner: string) => {
    const height = (m.height * d.scale) / per;
    if (m.text.includes("\n")) {
      start("MTEXT", layer, owner, "AcDbMText");
      // The attachment point is the top of the first line.
      const up = polar(m.angle + 90);
      const top: P = [m.at[0] + up[0] * m.height * d.scale, m.at[1] + up[1] * m.height * d.scale];
      const attach = { left: 1, centre: 2, right: 3 }[m.align];
      const text = m.text.split(/\r?\n/).map(mtext).join("\\P");
      put(...xy(10, top), [40, height], [41, 0], [71, attach], [72, 5]);
      let rest = text;
      while (rest.length > 250) {
        put([3, rest.slice(0, 250)]);
        rest = rest.slice(250);
      }
      put([1, rest], [7, "Standard"], [50, m.angle], [73, 1], [44, 1.02]);
      return;
    }
    start("TEXT", layer, owner, "AcDbText");
    const align = { left: 0, centre: 1, right: 2 }[m.align];
    let from = m.at;
    if (align) from = textCorners(m, d.scale)[0] as P;
    put(
      ...xy(10, from),
      [40, height],
      [1, dxfText(m.text)],
      [50, m.angle],
      [7, "Standard"],
      [72, align],
    );
    if (align) put(...xy(11, m.at));
    put([100, "AcDbText"]);
  };
  const area = (
    region: Region,
    layer: string,
    owner: string,
    pattern?: DraftEntity & { type: "hatch" },
  ) => {
    const solid = !pattern || pattern.pattern === "solid";
    start("HATCH", layer, owner, "AcDbHatch");
    put([10, 0], [20, 0], [30, 0], [210, 0], [220, 0], [230, 1]);
    put(
      [2, solid ? "SOLID" : `RUNE_${pattern.pattern.toUpperCase()}`],
      [70, solid ? 1 : 0],
      [71, 0],
    );
    put([91, region.length]);
    region.forEach((loop, i) => {
      const points = polyPoints(loop, true);
      put(
        [92, i === 0 ? 3 : 2],
        [72, points.some((p) => p[2]) ? 1 : 0],
        [73, 1],
        [93, points.length],
      );
      for (const p of points) {
        put(...flat(10, [p[0], p[1]]));
        if (points.some((q) => q[2])) put([42, p[2] ?? 0]);
      }
      put([97, 0]);
    });
    put([75, 0], [76, solid ? 1 : 2]);
    if (!solid) {
      const size = (pattern.spacing * d.scale) / per;
      const families = PATTERNS[pattern.pattern];
      put([52, pattern.angle], [41, size], [77, 0], [78, families.length]);
      const [hc, hs] = [Math.cos(rad(pattern.angle)), Math.sin(rad(pattern.angle))];
      for (const f of families) {
        const a = pattern.angle + f.angle;
        const [c, s] = polar(a);
        put([53, a]);
        put([43, d.origin[0] / per + (f.at[0] * hc - f.at[1] * hs) * size]);
        put([44, d.origin[1] / per + (f.at[0] * hs + f.at[1] * hc) * size]);
        put([45, (f.step[0] * c - f.step[1] * s) * size]);
        put([46, (f.step[0] * s + f.step[1] * c) * size]);
        put([79, f.dash?.length ?? 0], ...(f.dash ?? []).map((x): Pair => [49, x * size]));
      }
    }
    const box = joinBoxes(region.flat().map((s) => segBoxOf(s))) as Box;
    put([98, 1], [10, (box.x0 + box.x1) / 2 / per], [20, (box.y0 + box.y1) / 2 / per]);
  };
  const mark = (m: Mark, layer: string, owner: string) => {
    if (m.k === "text") return words(m, layer, owner);
    if (m.k === "stroke") {
      for (const p of m.paths) for (const s of p.segs) seg(s, layer, owner);
      return;
    }
    for (const loop of m.region) {
      if (loop.length === 3 && loop.every((s) => s.k === "l")) {
        const [a, b, c] = loop.map(segStart) as [P, P, P];
        start("SOLID", layer, owner, "AcDbTrace");
        put(...xy(10, a), ...xy(11, b), ...xy(12, c), ...xy(13, c));
      } else area([loop], layer, owner);
    }
  };

  // Entities first: the blocks of dimensions come before them in the file.
  interface Block {
    name: string;
    record: string;
    body: string[];
  }
  const blocks: Block[] = [];
  const entities: string[] = [];
  const dimension = (e: DraftEntity, layer: string): boolean => {
    const all = d.entities;
    const pic = pictureOf(d, e);
    if (pic.lost) return true;
    const words = pic.marks.find((m) => m.k === "text");
    if (words?.k !== "text") return false;
    const block: Block = { name: `*D${blocks.length}`, record: next(), body: [] };
    const head = (type: number, line: P, sub: string, own: string | undefined, value: number) => {
      sink = entities;
      start("DIMENSION", layer, MODEL, "AcDbDimension");
      put([2, block.name], ...xy(10, line), ...xy(11, words.at), [70, type + 32], [71, 8]);
      if (own?.trim()) put([1, dxfText(own)]);
      put([42, value], [3, "RUNE"], [100, sub]);
    };
    if (e.type === "dimension") {
      const m = measured(all, e);
      if (!m) return true;
      head(e.kind === "linear" ? 0 : 1, m.q, "AcDbAlignedDimension", e.text, m.value / per);
      put(...xy(13, m.a), ...xy(14, m.b));
      if (e.kind === "linear") put([50, e.angle ?? 0], [100, "AcDbRotatedDimension"]);
    } else if (e.type === "radius") {
      const s = sideOf(all, e.of);
      if (s?.k !== "a") return true;
      const out = polar(e.turn);
      const tip: P = [s.c[0] + out[0] * s.r, s.c[1] + out[1] * s.r];
      const far: P = [s.c[0] - out[0] * s.r, s.c[1] - out[1] * s.r];
      const value = (e.across ? s.r * 2 : s.r) / per;
      head(
        e.across ? 3 : 4,
        e.across ? far : s.c,
        e.across ? "AcDbDiametricDimension" : "AcDbRadialDimension",
        e.text,
        value,
      );
      put(...xy(15, tip), [40, Math.max(0, e.off - s.r) / per]);
    } else if (e.type === "angle") {
      const [c, a, b] = [e.corner, e.from, e.to].map((x) => anchorAt(all, x)) as [P, P, P];
      const sweep = rad(pic.value as number);
      const mid = Math.atan2(a[1] - c[1], a[0] - c[0]) + sweep / 2;
      const on: P = [c[0] + Math.cos(mid) * e.off, c[1] + Math.sin(mid) * e.off];
      head(5, on, "AcDb3PointAngularDimension", e.text, sweep);
      put(...xy(13, a), ...xy(14, b), ...xy(15, c));
    } else return false;
    sink = block.body;
    for (const m of pic.marks) mark(m, layer, block.record);
    blocks.push(block);
    return true;
  };
  for (const e of Object.values(d.entities)) {
    const layer = names.get(e.layer);
    if (layer === undefined) continue;
    sink = entities;
    if (e.type === "polyline") {
      start("LWPOLYLINE", layer, MODEL, "AcDbPolyline");
      put([90, e.points.length], [70, e.closed ? 1 : 0], [43, 0]);
      for (const [x, y, bulge] of e.points) {
        put(...flat(10, [x, y]));
        if (bulge) put([42, bulge]);
      }
    } else if (e.type === "arc") {
      start("ARC", layer, MODEL, "AcDbCircle");
      put(...xy(10, e.c), [40, e.r / per], [100, "AcDbArc"], [50, e.from], [51, e.to]);
    } else if (e.type === "hatch") {
      const region = hatchRegion(d.entities, e);
      if (region) area(region, layer, MODEL, e);
    } else if (!dimension(e, layer)) {
      sink = entities;
      for (const m of pictureOf(d, e).marks) mark(m, layer, MODEL);
    }
  }

  // ── the file around them ────────────────────────────────────────────────────
  sink = lines;
  const box = joinBoxes(
    Object.values(d.entities).flatMap((e) => (isShape(e) ? (boxOf(e) ?? []) : [])),
  ) ?? {
    x0: 0,
    y0: 0,
    x1: 100 * d.scale,
    y1: 100 * d.scale,
  };
  const section = (name: string, body: () => void) => {
    put([0, "SECTION"], [2, name]);
    body();
    put([0, "ENDSEC"]);
  };
  const imperial = unit === "in";
  put([999, "Rune"]);
  const seedAt = lines.length;
  section("HEADER", () => {
    put([9, "$ACADVER"], [1, "AC1018"], [9, "$DWGCODEPAGE"], [3, "ANSI_1252"]);
    put([9, "$HANDSEED"], [5, "FFFFF"]);
    put([9, "$INSUNITS"], [70, { in: 1, mm: 4, cm: 5, m: 6 }[unit]]);
    put([9, "$MEASUREMENT"], [70, imperial ? 0 : 1]);
    put(
      [9, "$LUNITS"],
      [70, d.unit === "ft" ? 4 : imperial ? 5 : 2],
      [9, "$LUPREC"],
      [70, d.precision],
    );
    put([9, "$EXTMIN"], ...xy(10, [box.x0, box.y0]), [9, "$EXTMAX"], ...xy(10, [box.x1, box.y1]));
    put([9, "$LTSCALE"], [40, 1], [9, "$LWDISPLAY"], [290, 1], [9, "$DIMSTYLE"], [2, "RUNE"]);
    put([9, "$DIMSCALE"], [40, d.scale / per], [9, "$DIMTXT"], [40, d.textHeight]);
  });
  const seedLine = lines.indexOf("FFFFF", seedAt);

  const table = (name: string, rows: ((owner: string) => void)[]) => {
    const own = next();
    put([0, "TABLE"], [2, name], [5, own], [330, "0"], [100, "AcDbSymbolTable"], [70, rows.length]);
    if (name === "DIMSTYLE") put([100, "AcDbDimStyleTable"], [71, rows.length]);
    for (const row of rows) row(own);
    put([0, "ENDTAB"]);
  };
  const row = (type: string, owner: string, sub: string, name: string, own = next()) => {
    put(
      [0, type],
      [type === "DIMSTYLE" ? 105 : 5, own],
      [330, owner],
      [100, "AcDbSymbolTableRecord"],
    );
    put([100, sub], [2, name]);
    return own;
  };
  section("TABLES", () => {
    const mid: P = [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2];
    const tall = Math.max(box.y1 - box.y0, (box.x1 - box.x0) / 1.6, 1) * 1.1;
    table("VPORT", [
      (o) => {
        row("VPORT", o, "AcDbViewportTableRecord", "*Active");
        put([70, 0], [10, 0], [20, 0], [11, 1], [21, 1], ...flat(12, mid), [13, 0], [23, 0]);
        put(
          [14, 10],
          [24, 10],
          [15, 10],
          [25, 10],
          [16, 0],
          [26, 0],
          [36, 1],
          [17, 0],
          [27, 0],
          [37, 0],
        );
        put([40, tall / per], [41, 1.6], [42, 50], [43, 0], [44, 0], [50, 0], [51, 0]);
        put([71, 0], [72, 1000], [73, 1], [74, 3], [75, 0], [76, 0], [77, 0], [78, 0]);
      },
    ]);
    const kinds = ["dashed", "centre", "dotted", "phantom"] as const;
    const pattern = (name: string, note: string, dash: number[]) => (o: string) => {
      row("LTYPE", o, "AcDbLinetypeTableRecord", name);
      put([70, 0], [3, note], [72, 65], [73, dash.length]);
      put([40, dash.reduce((a, b) => a + Math.abs(b), 0)]);
      for (const x of dash) put([49, x], [74, 0]);
    };
    table("LTYPE", [
      pattern("BYBLOCK", "", []),
      pattern("BYLAYER", "", []),
      pattern("CONTINUOUS", "Solid line", []),
      ...kinds.map((line) => {
        const dash = dashOf({ line, width: 0.25 }) as number[];
        const real = dash.map((x, i) => ((i % 2 ? -x : x > 1 ? x : 0) * d.scale) / per);
        return pattern(LINE_NAMES[line], line, real);
      }),
    ]);
    const layer = (name: string, l?: DraftLayer) => (o: string) => {
      row("LAYER", o, "AcDbLayerTableRecord", name);
      const number = l ? nearestNumber(l.color) : 7;
      put([70, l?.locked ? 4 : 0], [62, l?.hidden ? -number : number]);
      if (l && number !== 7) {
        const [r, g, b] = rgbOf(l.color);
        put([420, r * 65536 + g * 256 + b]);
      }
      put([6, l ? LINE_NAMES[l.line] : "CONTINUOUS"], [370, l ? weight(l.width) : -3]);
    };
    const own = d.layers.map((l) => layer(names.get(l.id) as string, l));
    const zero = d.layers.some((l) => names.get(l.id) === "0");
    table("LAYER", zero ? own : [layer("0"), ...own]);
    table("STYLE", [
      (o) => {
        row("STYLE", o, "AcDbTextStyleTableRecord", "Standard");
        put([70, 0], [40, 0], [41, 1], [50, 0], [71, 0], [42, 2.5], [3, "isocp.shx"], [4, ""]);
      },
    ]);
    table("VIEW", []);
    table("UCS", []);
    table("APPID", [
      (o) => {
        row("APPID", o, "AcDbRegAppTableRecord", "ACAD");
        put([70, 0]);
      },
    ]);
    table("DIMSTYLE", [
      (o) => {
        row("DIMSTYLE", o, "AcDbDimStyleTableRecord", "RUNE");
        const h = d.textHeight;
        put([70, 0], [40, d.scale / per], [41, h], [42, 1], [44, 2], [140, h], [147, h * 0.45]);
        if (d.ends === "tick") put([142, h * 0.55]);
        put(
          [73, 0],
          [74, 0],
          [77, 1],
          [271, d.precision],
          [277, d.unit === "ft" ? 4 : imperial ? 5 : 2],
        );
        put([78, 8], [179, Math.min(3, d.precision)]);
      },
    ]);
    table("BLOCK_RECORD", [
      (o) => void row("BLOCK_RECORD", o, "AcDbBlockTableRecord", "*Model_Space", MODEL),
      (o) => void row("BLOCK_RECORD", o, "AcDbBlockTableRecord", "*Paper_Space", PAPER),
      ...blocks.map(
        (b) => (o: string) => void row("BLOCK_RECORD", o, "AcDbBlockTableRecord", b.name, b.record),
      ),
    ]);
  });
  section("BLOCKS", () => {
    const block = (name: string, record: string, body: string[]) => {
      put([0, "BLOCK"], [5, next()], [330, record], [100, "AcDbEntity"], [8, "0"]);
      put([100, "AcDbBlockBegin"], [2, name], [70, name.startsWith("*D") ? 1 : 0]);
      put([10, 0], [20, 0], [30, 0], [3, name], [1, ""]);
      for (const x of body) lines.push(x);
      put(
        [0, "ENDBLK"],
        [5, next()],
        [330, record],
        [100, "AcDbEntity"],
        [8, "0"],
        [100, "AcDbBlockEnd"],
      );
    };
    block("*Model_Space", MODEL, []);
    block("*Paper_Space", PAPER, []);
    for (const b of blocks) block(b.name, b.record, b.body);
  });
  section("ENTITIES", () => {
    for (const x of entities) lines.push(x);
  });
  section("OBJECTS", () => {
    const [root, group] = [next(), next()];
    put(
      [0, "DICTIONARY"],
      [5, root],
      [330, "0"],
      [100, "AcDbDictionary"],
      [281, 1],
      [3, "ACAD_GROUP"],
      [350, group],
    );
    put([0, "DICTIONARY"], [5, group], [330, root], [100, "AcDbDictionary"], [281, 1]);
  });
  put([0, "EOF"]);
  lines[seedLine] = next();
  return { text: `${lines.join("\r\n")}\r\n`, unit };
}
const segBoxOf = (s: Seg): Box => {
  const [a, b] = [segStart(s), segEnd(s)];
  return {
    x0: Math.min(a[0], b[0]),
    y0: Math.min(a[1], b[1]),
    x1: Math.max(a[0], b[0]),
    y1: Math.max(a[1], b[1]),
  };
};
