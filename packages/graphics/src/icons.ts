import { createId, type IdFactory, type VectorAsset, type VectorNode } from "@rune/document";
import { ICON_DATA } from "./icons.data.ts";

export interface IconInfo {
  name: string;
  keywords: readonly string[];
}

export interface IconOptions {
  ids?: IdFactory | undefined;
  /** Default `{ token: "color.text" }`. */
  stroke?: NonNullable<VectorNode["stroke"]> | undefined;
  /** In the 24×24 icon grid. Default 2. */
  strokeWidth?: number | undefined;
}

const byName = new Map(ICON_DATA.map(([name, keywords, d]) => [name, { name, keywords, d }]));

export const ICONS: readonly IconInfo[] = ICON_DATA.map(([name, keywords]) => ({
  name,
  keywords: keywords ? keywords.split(",") : [],
}));

/** A 24×24 outline icon as a vector asset. Throws on an unknown name. */
export function iconAsset(name: string, options: IconOptions = {}): VectorAsset {
  const icon = byName.get(name);
  if (!icon) throw new Error(`Unknown icon: ${name}`);
  return iconFromPath(name, icon.d, options);
}

/** An outline on the 24×24 icon grid as an asset. */
export function iconFromPath(name: string, d: string, options: IconOptions = {}): VectorAsset {
  const ids = options.ids ?? createId;
  const id = ids("v");
  return {
    id: ids("a"),
    kind: "vector",
    name,
    viewBox: [0, 0, 24, 24],
    nodes: {
      [id]: {
        id,
        type: "path",
        d,
        fill: "none",
        stroke: options.stroke ?? { token: "color.text" },
        strokeWidth: options.strokeWidth ?? 2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
    },
    rootIds: [id],
    origin: "generated",
    credit: { author: "Lucide contributors", license: "ISC", sourceUrl: "https://lucide.dev" },
  };
}

/** One row of `icons.solid.data.ts`: name, keywords, solid, pale area and lines of the two-tone one. */
export type SolidIcon = readonly [string, string, string, string, string];

/** A filled icon, or one with a pale area behind its lines, as an asset on a 256×256 grid. */
export function solidIconAsset(
  [name, , solid, pale, lines]: SolidIcon,
  options: { ids?: IdFactory | undefined; fill?: IconOptions["stroke"]; twoTone?: boolean } = {},
): VectorAsset {
  const ids = options.ids ?? createId;
  const fill = options.fill ?? { token: "color.text" };
  const nodes: VectorAsset["nodes"] = {};
  const parts: [string, number | undefined][] = options.twoTone
    ? [
        [pale, 0.2],
        [lines, undefined],
      ]
    : [[solid, undefined]];
  for (const [d, opacity] of parts) {
    if (!d) continue;
    const id = ids("v");
    nodes[id] = { id, type: "path", d, fill, ...(opacity !== undefined && { opacity }) };
  }
  return {
    id: ids("a"),
    kind: "vector",
    name,
    viewBox: [0, 0, 256, 256],
    nodes,
    rootIds: Object.keys(nodes),
    origin: "generated",
    credit: { author: "Phosphor Icons", license: "MIT", sourceUrl: "https://phosphoricons.com" },
  };
}

/** Name matches first (exact, prefix, substring), then keyword matches. */
export function searchIcons(query: string, limit = 60): IconInfo[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, "-");
  if (!q) return ICONS.slice(0, limit);
  const score = (icon: IconInfo) => {
    if (icon.name === q) return 0;
    if (icon.name.startsWith(q)) return 1;
    if (icon.name.includes(q)) return 2;
    if (icon.keywords.some((k) => k.startsWith(q.replaceAll("-", " ")))) return 3;
    return icon.keywords.some((k) => k.includes(q.replaceAll("-", " "))) ? 4 : 5;
  };
  return ICONS.map((icon) => [score(icon), icon] as const)
    .filter(([s]) => s < 5)
    .sort((a, b) => a[0] - b[0])
    .slice(0, limit)
    .map(([, icon]) => icon);
}
