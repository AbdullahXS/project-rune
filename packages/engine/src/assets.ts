/**
 * One index over everything a design can be built from: drawings, icons, shapes, sections, parts,
 * templates and the open project's own files. Metadata is read from the sources themselves.
 */
import type { RuneDocument, VectorAsset } from "@rune/document";
import { ICONS, SHAPES } from "@rune/graphics";
import { PATTERNS } from "@rune/patterns";
import * as drawings from "@rune/patterns/art";
import { BLOCKS } from "@rune/patterns/blocks";
import { catalogFor } from "@rune/patterns/catalog";
import { getSize } from "@rune/patterns/sizes";
import { hexToOklch, TYPE_PAIRINGS } from "@rune/presets";
import { STYLES } from "./styles.ts";

export type AssetKind = "art" | "icon" | "shape" | "section" | "part" | "template" | "file";
export type Orientation = "landscape" | "portrait" | "square" | "any";

export interface IndexEntry {
  /** `<kind>:<source id>`; how to fetch it again from its source. */
  key: string;
  kind: AssetKind;
  id: string;
  name: string;
  category: string;
  width: number;
  height: number;
  orientation: Orientation;
  /** Colour token names it paints with, or #RRGGBB values when they are fixed. */
  palette: string[];
  /** Style profile ids it suits. */
  styles: string[];
  tags: string[];
  /** What it is good for. */
  uses: string[];
}

const words = (...parts: string[]) => [
  ...new Set(
    parts
      .join(" ")
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 1),
  ),
];

const orientation = (w: number, h: number): Orientation =>
  !w || !h ? "any" : w > h * 1.15 ? "landscape" : h > w * 1.15 ? "portrait" : "square";

/** Style profiles whose tags overlap these words. */
const stylesFor = (tags: readonly string[]) =>
  STYLES.filter((s) => s.tags.some((t) => tags.includes(t))).map((s) => s.id);

const entry = (
  kind: AssetKind,
  id: string,
  name: string,
  category: string,
  [width, height]: [number, number],
  rest: Partial<Pick<IndexEntry, "palette" | "styles" | "tags" | "uses">> = {},
): IndexEntry => {
  const tags = rest.tags ?? words(name, category);
  return {
    key: `${kind}:${id}`,
    kind,
    id,
    name,
    category,
    width,
    height,
    orientation: orientation(width, height),
    palette: rest.palette ?? [],
    styles: rest.styles ?? stylesFor(tags),
    tags,
    uses: rest.uses ?? [],
  };
};

/** Every drawing generator that can be called without arguments of its own. */
function artEntries(): IndexEntry[] {
  const samples: Record<string, unknown[]> = {
    barChart: [[3, 5, 4, 7]],
    lineChart: [[3, 5, 4, 7]],
    sparkline: [[3, 5, 4, 7]],
    donut: [[5, 3, 2]],
    rings: [[70, 45]],
  };
  const out: IndexEntry[] = [];
  for (const [id, make] of Object.entries(drawings)) {
    if (typeof make !== "function" || ["artAsset", "arc", "at"].includes(id)) continue;
    const art = (make as (...args: unknown[]) => drawings.Art)(...(samples[id] ?? []));
    if (!art?.parts) continue;
    const inks = [
      ...new Set(
        art.parts.flatMap((p) => [p.fill ?? (p.stroke ? "none" : "accent"), p.stroke ?? "none"]),
      ),
    ].filter((ink) => ink !== "none") as string[];
    const chart = /chart|donut|rings|spark/i.test(id);
    out.push(
      entry(
        "art",
        id,
        art.name,
        chart ? "Charts" : inks.length > 3 ? "Illustrations" : "Motifs",
        [art.width, art.height],
        {
          palette: inks,
          tags: words(id, art.name, chart ? "data chart" : "illustration"),
          uses: chart ? ["dashboard", "report"] : ["poster", "social", "hero"],
        },
      ),
    );
  }
  return out;
}

let library: IndexEntry[] | undefined;

/** Everything that ships with the app. Built once, on first use. */
export function libraryIndex(): readonly IndexEntry[] {
  library ??= [
    ...artEntries(),
    ...ICONS.map((i) =>
      entry("icon", i.name, i.name.replaceAll("-", " "), "Icons", [24, 24], {
        palette: ["text"],
        tags: words(i.name, String(i.keywords)),
        styles: STYLES.map((s) => s.id),
        uses: ["interface", "list"],
      }),
    ),
    ...SHAPES.map((s) => {
      const [, , w, h] = s.create().viewBox;
      return entry("shape", s.id, s.name, "Shapes", [w, h], {
        palette: ["accent"],
        tags: words(s.name, ...s.keywords),
        uses: ["decoration"],
      });
    }),
    ...PATTERNS.map((p) =>
      entry("section", p.id, p.name, p.category, [1280, 0], {
        palette: ["bg", "surface", "text", "accent"],
        tags: words(p.name, p.category, ...p.keywords),
        uses: ["website"],
      }),
    ),
    ...BLOCKS.map((b) =>
      entry("part", b.id, b.name, b.category, [b.width, b.height], {
        palette: ["surface", "text", "accent"],
        tags: words(b.name, b.category, b.keywords),
        uses: [b.group === "ui" ? "interface" : "graphic"],
      }),
    ),
    ...(["website", "ui", "graphic"] as const).flatMap((kind) =>
      catalogFor(kind).map((t) => {
        const size = getSize(t.sizes?.[0] ?? "");
        const pairing = TYPE_PAIRINGS.find((p) => p.id === t.look.pairing);
        const tags = words(t.name, t.category, t.keywords, ...(pairing?.tags ?? []));
        const long = t.landscape && size && size.height > size.width;
        const [w, h] = size ? [size.width, size.height] : [kind === "website" ? 1280 : 0, 0];
        return entry("template", t.id, t.name, t.category, long ? [h, w] : [w, h], {
          palette: [t.look.colors.bg, t.look.colors.text, t.look.colors.accent, t.look.pop],
          tags,
          uses: [kind, t.category.toLowerCase()],
        });
      }),
    ),
  ];
  return library;
}

const round = (v: number) => Math.round(v * 200) / 200;

/** A vector's shape with position, scale, ids and colours taken out. */
export function vectorFingerprint(asset: VectorAsset): string {
  const [vx, vy, vw, vh] = asset.viewBox;
  const scale = Math.max(vw, vh) || 1;
  const x = (v: number) => round((v - vx) / scale);
  const y = (v: number) => round((v - vy) / scale);
  const parts = Object.values(asset.nodes).map((n) => {
    if (n.type === "rect")
      return `r ${x(n.x)} ${y(n.y)} ${round(n.width / scale)} ${round(n.height / scale)}`;
    if (n.type === "ellipse")
      return `e ${x(n.cx)} ${y(n.cy)} ${round(n.rx / scale)} ${round(n.ry / scale)}`;
    if (n.type === "line") return `l ${x(n.x1)} ${y(n.y1)} ${x(n.x2)} ${y(n.y2)}`;
    if (n.type === "path")
      return `p ${n.d.replace(/-?\d+(\.\d+)?/g, (v) => String(round(Number(v) / scale)))}`;
    return "g";
  });
  return parts.sort().join("|");
}

/** The open project's pictures and drawings. */
export function documentIndex(doc: RuneDocument): IndexEntry[] {
  const hex = (paint: unknown) =>
    paint && typeof paint === "object" && "token" in paint
      ? doc.dna.color[String(paint.token).slice(6)]?.value
      : typeof paint === "string" && paint.startsWith("#")
        ? paint
        : undefined;
  return Object.values(doc.assets).flatMap((asset) => {
    if (asset.kind !== "image" && asset.kind !== "vector") return [];
    const vector = asset.kind === "vector";
    const size: [number, number] = vector
      ? [asset.viewBox[2], asset.viewBox[3]]
      : [asset.storage.width, asset.storage.height];
    const palette = vector
      ? [
          ...new Set(
            Object.values(asset.nodes).flatMap((n) => [hex(n.fill), hex(n.stroke)].filter(Boolean)),
          ),
        ]
      : [];
    return [
      entry("file", asset.id, asset.name, vector ? "Drawings" : "Pictures", size, {
        palette: palette as string[],
        uses: ["this project"],
      }),
    ];
  });
}

export interface Duplicate {
  reason: "same file" | "same shape";
  ids: string[];
}

export function findDuplicates(doc: RuneDocument): Duplicate[] {
  const groups = new Map<string, Duplicate>();
  for (const asset of Object.values(doc.assets)) {
    const [key, reason] =
      asset.kind === "vector"
        ? [`v:${vectorFingerprint(asset)}`, "same shape" as const]
        : [`f:${asset.storage.sha256}`, "same file" as const];
    const group = groups.get(key) ?? { reason, ids: [] };
    group.ids.push(asset.id);
    groups.set(key, group);
  }
  return [...groups.values()].filter((g) => g.ids.length > 1);
}

export interface Query {
  text?: string;
  kind?: AssetKind;
  category?: string;
  orientation?: Orientation;
  /** #RRGGBB colours to sit beside. */
  palette?: readonly string[];
  style?: string;
  use?: string;
  limit?: number;
}

export interface Match {
  entry: IndexEntry;
  score: number;
  reason: string;
}

/** How close two sets of colours are, 0 to 1, by the nearest hue and lightness of each. */
function paletteFit(mine: readonly string[], wanted: readonly string[]): number {
  const solid = mine.filter((c) => c.startsWith("#")).map((c) => hexToOklch(c.slice(0, 7)));
  if (!solid.length) return 0;
  const want = wanted.map((c) => hexToOklch(c.slice(0, 7)));
  const distance = (a: ReturnType<typeof hexToOklch>, b: ReturnType<typeof hexToOklch>) => {
    const hue = Math.min(Math.abs(a.h - b.h), 360 - Math.abs(a.h - b.h)) / 180;
    return Math.abs(a.l - b.l) * 0.5 + hue * Math.min(a.c, b.c) * 4 + Math.abs(a.c - b.c) * 2;
  };
  const total = want.reduce((sum, w) => sum + Math.min(...solid.map((s) => distance(s, w))), 0);
  return Math.max(0, 1 - total / want.length);
}

/** Entries that satisfy the query, best first, each saying why. */
export function search(query: Query, extra: readonly IndexEntry[] = []): Match[] {
  const terms = words(query.text ?? "");
  const out: Match[] = [];
  for (const e of [...extra, ...libraryIndex()]) {
    if (query.kind && e.kind !== query.kind) continue;
    if (query.category && e.category !== query.category) continue;
    if (query.orientation && e.orientation !== query.orientation && e.orientation !== "any")
      continue;
    let score = 0;
    const why: string[] = [];
    if (terms.length) {
      const hits = terms.filter((t) => e.tags.some((tag) => tag.startsWith(t)));
      if (hits.length < terms.length) continue;
      score += 2 + terms.filter((t) => e.tags.includes(t)).length;
      why.push(`matches “${hits.join(" ")}”`);
    }
    if (query.style && e.styles.includes(query.style)) {
      score += 1;
      why.push(`${query.style} style`);
    }
    if (query.use && e.uses.includes(query.use)) {
      score += 1;
      why.push(`made for ${query.use}`);
    }
    if (query.palette?.length) {
      // Token-painted art takes the project's colours, so it always fits.
      const follows = e.palette.length > 0 && !e.palette.some((c) => c.startsWith("#"));
      const fit = follows ? 0.9 : paletteFit(e.palette, query.palette);
      score += fit;
      if (follows) why.push("follows your colours");
      else if (fit > 0.7) why.push("close to your colours");
    }
    out.push({ entry: e, score, reason: why.join(", ") || e.category });
  }
  out.sort((a, b) => b.score - a.score || a.entry.key.localeCompare(b.entry.key));
  return out.slice(0, query.limit ?? 60);
}

/** Things that go well with one entry: shared tags, styles and uses, from another kind. */
export function goesWith(key: string, limit = 8): Match[] {
  const all = libraryIndex();
  const from = all.find((e) => e.key === key);
  if (!from) return [];
  const shared = (a: readonly string[], b: readonly string[]) => a.filter((x) => b.includes(x));
  return all
    .filter((e) => e.kind !== from.kind)
    .map((e) => {
      const tags = shared(from.tags, e.tags);
      const uses = shared(from.uses, e.uses);
      const styles = shared(from.styles, e.styles);
      return {
        entry: e,
        score: tags.length * 2 + uses.length + Math.min(styles.length, 3) * 0.2,
        reason: tags.length
          ? `also about ${tags.slice(0, 2).join(" and ")}`
          : uses.length
            ? `also for ${uses[0]}`
            : "same style",
      };
    })
    .filter((m) => m.score >= 1)
    .sort((a, b) => b.score - a.score || a.entry.key.localeCompare(b.entry.key))
    .slice(0, limit);
}
