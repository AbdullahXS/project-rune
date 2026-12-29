/**
 * Style profiles as data, and the pass that applies one to a design as ordinary operations. Words,
 * pictures, links, order, locked layers and brand marks are never touched.
 */
import {
  commit,
  createId,
  instanceComponents,
  type Operation,
  type RuneDocument,
  type RuneNode,
  type StyleProps,
} from "@rune/document";
import { contrastRatio, TYPE_PAIRINGS, typePairingOperations } from "@rune/presets";
import { crossings } from "./legibility.ts";
import { type Box, measure, textMetrics, textWidth } from "./measure.ts";
import { contrastFailures, overflowing } from "./score.ts";

export interface StyleColors {
  bg: string;
  surface: string;
  text: string;
  muted: string;
  accent: string;
  onAccent: string;
  border: string;
  /** The second colour drawings use. Always chosen with the accent, never just opposite it. */
  pop: string;
}

/** Marks a style adds to a fixed canvas. They never cover words or pictures. */
export type Ornament =
  "square" | "bar" | "band" | "rules" | "inset" | "double" | "stripes" | "border" | "edge";

export interface StyleProfile {
  id: string;
  name: string;
  tags: readonly string[];
  /** The ground that suits the style; the other one is offered as a variation. */
  ground: "light" | "dark";
  colors: { light: readonly StyleColors[]; dark: readonly StyleColors[] };
  /** Preferred first; later ones are used when the words do not fit. */
  pairings: readonly string[];
  /** Multipliers on heading sizes and on gaps and padding. */
  type: number;
  space: number;
  /** Corner radius of cards, buttons and pictures, px. */
  radius: number;
  heading: { weight: number; upper?: boolean; tracking: number; leading: number };
  /** Letter spacing of small capitals. */
  label: number;
  /** Thickness of divider lines. */
  rule: number;
  surface: {
    border: number;
    ink: "border" | "text" | "accent";
    shadow: "none" | "soft" | "lifted" | "hard";
  };
  ornament?: Ornament;
}

const c = (list: string): StyleColors => {
  const [bg, surface, text, muted, accent, onAccent, border, pop] = list
    .split(" ")
    .map((v) => `#${v}`) as [string, string, string, string, string, string, string, string];
  return { bg, surface, text, muted, accent, onAccent, border, pop };
};

// Each row: ground, surface, text, muted, accent, on accent, border, second colour.
export const STYLES: readonly StyleProfile[] = [
  {
    id: "minimalist",
    name: "Minimalist",
    tags: ["minimal", "clean", "neutral", "quiet"],
    ground: "light",
    colors: {
      light: [
        c("FFFFFF F5F5F4 161616 6B6B69 D9480F FFFFFF E7E7E4 C9C9C5"),
        c("FAFAF9 F0F0EE 1A1A1A 68686A 1F4FD1 FFFFFF E4E4E2 C4C4C6"),
      ],
      dark: [c("0E0E0E 191919 F4F4F2 9C9C99 FF6A33 141414 2A2A2A 4A4A48")],
    },
    pairings: ["inter-neutral", "outfit-clean"],
    type: 0.86,
    space: 1.25,
    radius: 0,
    heading: { weight: 500, tracking: -0.02, leading: 1.1 },
    label: 0.14,
    rule: 1,
    surface: { border: 0, ink: "border", shadow: "none" },
    ornament: "square",
  },
  {
    id: "modern",
    name: "Modern",
    tags: ["modern", "tech", "startup", "clean"],
    ground: "light",
    colors: {
      light: [
        c("F7F8FC FFFFFF 101426 596080 4F46E5 FFFFFF E3E6F0 A5B4FC"),
        c("F5FAFF FFFFFF 0B1B2E 516279 0369A1 FFFFFF DCE8F4 7DD3FC"),
      ],
      dark: [c("0C0F1D 161B30 EEF0FA 9AA3C2 8B93FF 0C0F1D 262D4A 4C51BF")],
    },
    pairings: ["space-grotesk-dm", "jakarta-startup", "inter-neutral"],
    type: 1.02,
    space: 1,
    radius: 16,
    heading: { weight: 700, tracking: -0.025, leading: 1.06 },
    label: 0.06,
    rule: 2,
    surface: { border: 0, ink: "border", shadow: "soft" },
    ornament: "bar",
  },
  {
    id: "corporate",
    name: "Corporate",
    tags: ["corporate", "business", "trust", "saas"],
    ground: "light",
    colors: {
      light: [
        c("FFFFFF F1F4F8 0F2440 4F6078 1D4E89 FFFFFF D5DEE9 7A9CC6"),
        c("FFFFFF F0F5F4 0E2B2E 4C6467 0F6466 FFFFFF D3E1E0 80B3B0"),
      ],
      dark: [c("0C1A2E 14263F EEF3FA 9FB0C8 7FB0E8 08152A 24395A 3E6A9E")],
    },
    pairings: ["plex-technical", "inter-neutral"],
    type: 0.93,
    space: 1,
    radius: 4,
    heading: { weight: 600, tracking: -0.005, leading: 1.15 },
    label: 0.05,
    rule: 1,
    surface: { border: 1, ink: "border", shadow: "none" },
    ornament: "band",
  },
  {
    id: "editorial",
    name: "Editorial",
    tags: ["editorial", "serif", "magazine", "classic"],
    ground: "light",
    colors: {
      light: [
        c("FBF9F4 F3F0E8 191713 5F5A50 A32E1F FFFFFF 2B2823 C9BFA9"),
        c("FCFBF8 F1EEE7 14171C 565C66 1F3A5F FFFFFF 23272E B9C0C9"),
      ],
      dark: [c("171512 211E19 F4EFE4 ABA391 E0735F 1A0E0A 4A453B 7A6F5C")],
    },
    pairings: ["playfair-source", "fraunces-inter", "baskerville-karla"],
    type: 1.14,
    space: 1.05,
    radius: 0,
    heading: { weight: 700, tracking: -0.01, leading: 1.04 },
    label: 0.18,
    rule: 1,
    surface: { border: 1, ink: "text", shadow: "none" },
    ornament: "rules",
  },
  {
    id: "luxury",
    name: "Luxury",
    tags: ["luxury", "elegant", "refined", "serif"],
    ground: "dark",
    colors: {
      light: [
        c("F7F3EC EFE9DE 201B14 6E6455 7A5F32 FFFFFF CDBFA4 B9A47C"),
        c("F4F2EF EAE7E2 1B1A18 65625C 5E5848 FFFFFF C9C4B8 A8A08C"),
      ],
      dark: [
        c("100E0B 1A1712 EDE6D6 A49B88 C2A35F 14100A 4A4030 8A7748"),
        c("0C1210 141C19 E8E6DA 98A096 BFA66A 12100A 33403A 6F6844"),
      ],
    },
    pairings: ["cormorant-proza", "instrument-pair"],
    type: 1.06,
    space: 1.22,
    radius: 0,
    heading: { weight: 500, upper: true, tracking: 0.08, leading: 1.14 },
    label: 0.3,
    rule: 1,
    surface: { border: 1, ink: "accent", shadow: "none" },
    ornament: "inset",
  },
  {
    id: "vintage",
    name: "Vintage",
    tags: ["vintage", "classic", "warm", "print"],
    ground: "light",
    colors: {
      light: [
        c("EFE3C8 E6D6B4 3B2A1A 6D5639 8E3B25 F6EBD2 8A6D47 4F6B5A"),
        c("EBDFC2 E0D0AB 2E2A1F 62583F 35574A F3E9CF 7F7250 A0522D"),
      ],
      dark: [c("2B2016 372A1D EFE3C8 BCA882 D2854F 24170C 6B5334 7E9A84")],
    },
    pairings: ["baskerville-karla", "merriweather-pair"],
    type: 1,
    space: 1,
    radius: 6,
    heading: { weight: 700, tracking: 0.02, leading: 1.1 },
    label: 0.22,
    rule: 3,
    surface: { border: 2, ink: "text", shadow: "none" },
    ornament: "double",
  },
  {
    id: "retro",
    name: "Retro",
    tags: ["retro", "playful", "sunset", "poster"],
    ground: "light",
    colors: {
      light: [
        c("FBEBCB F6DCA8 3D1F12 744A2F B8431A FFF6E3 3D1F12 E8952F"),
        c("FCE9D0 F7D5A9 2F2433 6B5266 9E2F45 FFF4E6 2F2433 E2763B"),
      ],
      dark: [c("2E1A24 3F2430 FCE9C8 C9A68C F08A3C 2A1108 FCE9C8 C4453B")],
    },
    pairings: ["bricolage-inter", "dm-serif-sans"],
    type: 1.06,
    space: 1,
    radius: 24,
    heading: { weight: 800, tracking: -0.015, leading: 1.02 },
    label: 0.1,
    rule: 6,
    surface: { border: 2, ink: "text", shadow: "hard" },
    ornament: "stripes",
  },
  {
    id: "brutalist",
    name: "Brutalist",
    tags: ["brutalist", "raw", "bold", "poster"],
    ground: "light",
    colors: {
      light: [
        c("FFFFFF FFFFFF 000000 333333 E10600 FFFFFF 000000 000000"),
        c("FFFFFF F2F2F2 000000 333333 0000E6 FFFFFF 000000 000000"),
      ],
      dark: [c("000000 000000 FFFFFF CCCCCC FFE500 000000 FFFFFF FFFFFF")],
    },
    pairings: ["archivo-poster", "space-grotesk-dm", "inter-neutral"],
    type: 1.14,
    space: 0.9,
    radius: 0,
    heading: { weight: 800, upper: true, tracking: -0.01, leading: 0.98 },
    label: 0.02,
    rule: 6,
    surface: { border: 3, ink: "text", shadow: "hard" },
    ornament: "border",
  },
  {
    id: "scandinavian",
    name: "Scandinavian",
    tags: ["scandinavian", "calm", "natural", "soft"],
    ground: "light",
    colors: {
      light: [
        c("F3F1EC E9E6DF 2E3330 656B66 5C6F62 FFFFFF DCD8CE B9C2B4"),
        c("F1F3F4 E6EAEC 2B333A 626C74 56707F FFFFFF D5DCE0 B7C6CD"),
      ],
      dark: [c("232826 2E3431 ECEDE8 AAB1AB A8BFAA 1C211E 434B46 6F8274")],
    },
    pairings: ["outfit-clean", "sora-manrope"],
    type: 0.92,
    space: 1.2,
    radius: 12,
    heading: { weight: 600, tracking: -0.015, leading: 1.15 },
    label: 0.1,
    rule: 1,
    surface: { border: 0, ink: "border", shadow: "none" },
  },
  {
    id: "contemporary",
    name: "Contemporary",
    tags: ["contemporary", "fresh", "soft", "modern"],
    ground: "light",
    colors: {
      light: [
        c("ECFAF4 FFFFFF 0C2F24 45665B 047857 FFFFFF CDEBDD 6EE7B7"),
        c("FFF4EF FFFFFF 3A1710 7A5248 B93A0B FFFFFF F8DCD0 FDBA8C"),
      ],
      dark: [c("1A1230 271B45 F3EEFF B4A6D6 B79CFF 1A1230 3A2A63 6D4FC2")],
    },
    pairings: ["jakarta-startup", "syne-work", "inter-neutral"],
    type: 1.04,
    space: 1.08,
    radius: 32,
    heading: { weight: 700, tracking: -0.025, leading: 1.04 },
    label: 0.04,
    rule: 3,
    surface: { border: 0, ink: "border", shadow: "lifted" },
  },
  {
    id: "creative",
    name: "Creative",
    tags: ["creative", "expressive", "colourful", "art"],
    ground: "dark",
    colors: {
      light: [c("FFF1EC FFFFFF 2A1033 684B72 C0267A FFFFFF F6D5CC FF9E7A")],
      dark: [
        c("2A1B6B 37258A FFF6EC CFC3F5 FF8A5C 2A0F05 4B37A8 FFC15E"),
        c("5A1140 70184F FFF1F6 F0BFD6 FFB454 2E1400 8A2862 FF7A8A"),
      ],
    },
    pairings: ["syne-work", "unbounded-manrope", "bricolage-inter"],
    type: 1.08,
    space: 1,
    radius: 40,
    heading: { weight: 700, tracking: -0.02, leading: 1.02 },
    label: 0.08,
    rule: 4,
    surface: { border: 0, ink: "accent", shadow: "lifted" },
    ornament: "bar",
  },
  {
    id: "experimental",
    name: "Experimental",
    tags: ["experimental", "art", "avant", "bold"],
    ground: "light",
    colors: {
      light: [
        c("E8FF3A F6FFA8 0A0A0A 34361A 2B16E0 FFFFFF 0A0A0A 0A0A0A"),
        c("FF5C2B FF8A64 0A0A0A 2A120A 0A0A0A FF5C2B 0A0A0A FFF4E0"),
      ],
      dark: [c("2B16E0 1B0B9C F4FF8A D0D4FF E8FF3A 0A0A0A F4FF8A FF7A45")],
    },
    pairings: ["unbounded-manrope", "archivo-poster", "space-grotesk-dm"],
    type: 1.22,
    space: 0.9,
    radius: 0,
    heading: { weight: 800, upper: true, tracking: -0.035, leading: 0.94 },
    label: 0.34,
    rule: 10,
    surface: { border: 2, ink: "text", shadow: "none" },
    ornament: "edge",
  },
];

export const getStyle = (id: string) => STYLES.find((s) => s.id === id);

export interface StyleRequest {
  styleId: string;
  /** Each seed is another variation of the same style. */
  seed?: number;
  /** Default: the ground that suits the style. */
  mode?: "light" | "dark" | undefined;
  /** Default: every page. */
  pageIds?: readonly string[] | undefined;
}

export interface StyleResult {
  styleId: string;
  /** One transaction. */
  operations: Operation[];
  /** The document after them, for previews. */
  preview: RuneDocument;
  mode: "light" | "dark";
  /** Empty when a brand kit keeps its own type. */
  pairingId: string;
}

const ORNAMENT = "Style ornament";

const PROTECTED = /\b(logo|wordmark|brand)\b/i;

/** Nodes a style may restyle: everything under the chosen pages, short of locked and brand ones. */
function editable(doc: RuneDocument, pageIds: readonly string[]): RuneNode[] {
  const found: RuneNode[] = [];
  const seen = new Set<string>();
  const walk = (id: string) => {
    const node = doc.nodes[id];
    if (!node || seen.has(id)) return;
    seen.add(id);
    if (node.locked || PROTECTED.test(node.name ?? "")) return;
    found.push(node);
    if (node.type === "instance") {
      for (const componentId of instanceComponents(node)) {
        const component = doc.components?.[componentId];
        if (component) walk(component.rootId);
      }
    }
    node.children.forEach(walk);
  };
  for (const pageId of pageIds) {
    const page = doc.pages[pageId];
    if (page) walk(page.rootId);
  }
  return found;
}

const nearest = (weights: readonly number[], wanted: number) =>
  weights.reduce(
    (a, b) => (Math.abs(b - wanted) < Math.abs(a - wanted) ? b : a),
    weights[0] ?? 400,
  );

interface Strength {
  type: number;
  space: number;
  upper: boolean;
  tracking: number;
}

function build(
  doc: RuneDocument,
  style: StyleProfile,
  pageIds: readonly string[],
  colors: StyleColors,
  pairingId: string,
  radius: number,
  strength: Strength,
): Operation[] {
  const ops: Operation[] = [];
  const pairing = TYPE_PAIRINGS.find((p) => p.id === pairingId);
  // A linked brand kit owns colour and type; the style then changes shape and rhythm only.
  const branded = Boolean(doc.dna.source);

  if (!branded) {
    for (const [key, token] of Object.entries(doc.dna.color)) {
      const role = token.role === "on-accent" ? "onAccent" : token.role;
      const value =
        key === "pop"
          ? colors.pop
          : role && role !== "other" && role in colors
            ? colors[role as keyof StyleColors]
            : undefined;
      if (value && value !== token.value) {
        ops.push({
          type: "token.upsert",
          params: { group: "color", key, value: { ...token, value } },
        });
      }
    }
    if (pairing) ops.push(...typePairingOperations(doc.dna, pairing));
  }

  const display =
    branded || !pairing ? (doc.dna.font.display?.weights ?? [700]) : pairing.display.weights;
  const weight = nearest(display, style.heading.weight);
  const upper = style.heading.upper && strength.upper;
  const tracking =
    style.heading.tracking > 0
      ? style.heading.tracking * strength.tracking
      : style.heading.tracking;
  const fixed = pageIds.some((id) => doc.pages[id]?.artboard);

  // Shared text styles, which responsive pages use.
  for (const [key, value] of Object.entries(doc.dna.text)) {
    if (!/^(display|h[1-6])$/.test(key)) continue;
    ops.push({
      type: "token.upsert",
      params: {
        group: "text",
        key,
        value: {
          ...value,
          size: Math.min(400, Math.max(6, Math.round(value.size * strength.type))),
          weight,
          lineHeight: fixed
            ? Math.min(value.lineHeight, style.heading.leading)
            : style.heading.leading,
          letterSpacing: tracking,
          transform: upper ? "uppercase" : "none",
        },
      },
    });
  }

  const shadows = {
    soft: [{ x: 0, y: 2, blur: 14, spread: 0, color: "#0000001F" }],
    lifted: [{ x: 0, y: 18, blur: 44, spread: -10, color: "#00000040" }],
    hard: [{ x: 7, y: 7, blur: 0, spread: 0, color: "#000000F2" }],
  };
  if (style.surface.shadow !== "none") {
    ops.push({
      type: "token.upsert",
      params: { group: "shadow", key: "style", value: shadows[style.surface.shadow] },
    });
  }
  const shadow: StyleProps["boxShadow"] =
    style.surface.shadow === "none" ? "none" : { token: "shadow.style" };
  const inkKey = Object.entries(doc.dna.color).find(([, v]) => v.role === style.surface.ink)?.[0];
  const edge: StyleProps =
    style.surface.border && inkKey
      ? {
          borderWidth: style.surface.border,
          borderStyle: "solid",
          borderColor: { token: `color.${inkKey}` },
        }
      : { borderWidth: 0 };

  const set = (node: RuneNode, props: StyleProps) => {
    const base = node.style.base as Record<string, unknown>;
    const changed = Object.fromEntries(
      Object.entries(props).filter(([k, v]) => JSON.stringify(base[k]) !== JSON.stringify(v)),
    );
    if (Object.keys(changed).length) {
      ops.push({
        type: "node.updateStyle",
        params: { nodeId: node.id, target: "base", set: changed },
      });
    }
  };

  const scaled = (value: unknown) =>
    typeof value === "number" ? Math.round(value * strength.space) : undefined;

  for (const node of editable(doc, pageIds)) {
    const s = node.style.base;
    if (node.type === "heading") {
      set(node, {
        ...(s.fontSize !== undefined && {
          fontSize: Math.min(400, Math.max(6, Math.round(s.fontSize * strength.type))),
        }),
        ...(!s.textStyle && {
          fontWeight: weight,
          letterSpacing: tracking,
          // Leading never opens up on a fixed canvas, where nothing below can move out of the way.
          lineHeight: fixed
            ? Math.min(textMetrics(doc, node, s).lineHeight, style.heading.leading)
            : style.heading.leading,
          textTransform: upper ? "uppercase" : "none",
        }),
      });
    } else if (node.type === "text" && s.textTransform === "uppercase") {
      set(node, { letterSpacing: style.label * strength.tracking });
    } else if (node.type === "divider") {
      if (s.borderTopWidth !== undefined) set(node, { borderTopWidth: style.rule });
    } else if (node.type === "button") {
      const filled = s.backgroundColor !== undefined && s.backgroundColor !== "transparent";
      const outlined = typeof s.borderWidth === "number" && s.borderWidth > 0;
      set(node, {
        borderRadius: Math.min(radius, 999),
        ...((filled || outlined) && style.surface.border >= 2 && edge),
        ...(filled && { boxShadow: style.surface.shadow === "hard" ? shadow : "none" }),
      });
    } else if (node.type === "image") {
      // A picture that fills the canvas keeps square corners.
      if (s.width !== "100%" || s.borderRadius) set(node, { borderRadius: Math.min(radius, 48) });
    } else if (node.type === "frame" && node.name !== ORNAMENT) {
      const card = node.children.length > 0 && s.backgroundColor !== undefined;
      const pill = s.borderRadius === 9999 || (s.width !== undefined && s.width === s.height);
      if (card && !pill) {
        set(node, { borderRadius: Math.min(radius, 48), boxShadow: shadow, ...edge });
      }
      const gap = scaled(s.gap);
      if (strength.space !== 1 && s.display !== undefined) {
        set(node, {
          ...(gap !== undefined && { gap }),
          ...(card &&
            Object.fromEntries(
              (["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"] as const).flatMap(
                (k) => (scaled(s[k]) === undefined ? [] : [[k, scaled(s[k])]]),
              ),
            )),
        });
      }
    }
  }
  return ops;
}

const apply = (doc: RuneDocument, ops: Operation[]) => {
  const result = commit(doc, ops, { actor: "user", ids: createId, maxOps: 20_000 });
  if (!result.ok) throw new Error(`${result.error.opType}: ${result.error.message}`);
  return result.doc;
};

/** Words lying partly across a drawing or picture, plus words that collide or spill. */
export const collisions = (doc: RuneDocument, pageIds: readonly string[]) =>
  pageIds.reduce((n, id) => {
    const m = measure(doc, id);
    const fixed = Boolean(doc.pages[id]?.artboard);
    return n + overflowing(m, fixed).length + (fixed ? crossings(doc, m).length : 0);
  }, 0);

const widest = (doc: RuneDocument, box: Box) => {
  const metrics = textMetrics(doc, box.node, box.style);
  return Math.max(...box.text!.content.split("\n").map((line) => textWidth(line, metrics)));
};

/** What every text of a page had before the style: the same for each pairing that is tried. */
interface Room {
  id: string;
  fixed: boolean;
  boxes: ReadonlyMap<string, Box>;
  /** Texts that collided, spilled or crossed artwork already. */
  troubled: ReadonlySet<string>;
}

const roomOf = (doc: RuneDocument, id: string): Room => {
  const m = measure(doc, id);
  return {
    id,
    fixed: Boolean(doc.pages[id]?.artboard),
    boxes: new Map(m.boxes.map((b) => [b.id, b])),
    troubled: new Set([
      ...crossings(doc, m).map((c) => c.box.id),
      ...overflowing(m, true).map((b) => b.id),
    ]),
  };
};

/**
 * Makes every text fit the room it had before: no more lines, no taller, no wider, and nothing
 * newly lying across artwork. Size gives way first, then tracking.
 */
function fitText(
  original: RuneDocument,
  styled: RuneDocument,
  before: readonly Room[],
): { doc: RuneDocument; operations: Operation[] } {
  let doc = styled;
  const operations: Operation[] = [];
  for (let round = 0; round < 24; round++) {
    const shrink = new Map<string, StyleProps>();
    for (const page of before) {
      if (!page.fixed) continue;
      const m = measure(doc, page.id);
      const fresh = new Set(
        [
          ...crossings(doc, m).map((c) => c.box.id),
          ...overflowing(m, true).map((b) => b.id),
        ].filter((id) => !page.troubled.has(id)),
      );
      for (const box of m.boxes) {
        const old = page.boxes.get(box.id);
        if (!box.text || !old?.text) continue;
        const nodeId = box.id.split("/").at(-1)!;
        const node = doc.nodes[nodeId];
        if (!node || node.locked || PROTECTED.test(node.name ?? "")) continue;
        const grew =
          box.text.lines > old.text.lines ||
          box.text.needed > old.text.needed + 2 ||
          (box.text.lines === 1 &&
            widest(doc, box) > Math.max(widest(original, old) * 1.06, old.width)) ||
          (box.text.spills && !old.text.spills);
        if (!grew && !fresh.has(box.id)) continue;
        const metrics = textMetrics(doc, box.node, box.style);
        // Never below two thirds of what it was: past that the next pairing is the better answer.
        // One line that would run out of its box goes further, as no pairing may be narrow enough.
        const floor = old.text.size * (box.text.spills && !old.text.spills ? 0.5 : 0.66);
        const size = Math.max(floor, Math.round(metrics.size * 0.94 * 10) / 10);
        const next: StyleProps =
          size < metrics.size
            ? { fontSize: Math.max(6, size) }
            : metrics.tracking > -0.03
              ? {
                  letterSpacing: Math.max(
                    -0.03,
                    Math.round((metrics.tracking - 0.02) * 1000) / 1000,
                  ),
                }
              : {};
        if (Object.keys(next).length) shrink.set(nodeId, next);
      }
    }
    if (!shrink.size) break;
    const ops: Operation[] = [...shrink].map(([nodeId, set]) => ({
      type: "node.updateStyle",
      params: { nodeId, target: "base", set },
    }));
    operations.push(...ops);
    doc = apply(doc, ops);
  }
  return { doc, operations };
}

/** Recolours any text the new style left too faint, choosing the token that reads best. */
export function readableText(doc: RuneDocument, pageIds: readonly string[]): Operation[] {
  const needs = new Map<string, string[]>();
  for (const pageId of pageIds) {
    for (const f of contrastFailures(doc, measure(doc, pageId)).failures) {
      const nodeId = f.box.id.split("/").at(-1)!;
      needs.set(nodeId, [...(needs.get(nodeId) ?? []), f.background]);
    }
  }
  const ops: Operation[] = [];
  for (const [nodeId, backgrounds] of needs) {
    const node = doc.nodes[nodeId];
    if (!node || node.locked) continue;
    const worst = (hex: string) => Math.min(...backgrounds.map((bg) => contrastRatio(hex, bg)));
    const tokens: { value: StyleProps["color"]; hex: string }[] = Object.entries(doc.dna.color).map(
      ([key, v]) => ({ value: { token: `color.${key}` }, hex: v.value.slice(0, 7) }),
    );
    tokens.push({ value: "#FFFFFF", hex: "#FFFFFF" }, { value: "#000000", hex: "#000000" });
    // The first token that reads, preferring the project's own inks over plain black or white.
    const best =
      tokens.find((t) => worst(t.hex) >= 4.5) ??
      tokens.reduce((a, b) => (worst(b.hex) > worst(a.hex) ? b : a));
    ops.push({
      type: "node.updateStyle",
      params: { nodeId, target: "base", set: { color: best.value } },
    });
  }
  return ops;
}

/** The blocks of one ornament, as fractions of the canvas turned into px. */
function marks(kind: Ornament, W: number, H: number, rule: number): StyleProps[] {
  const u = Math.min(W, H) / 100;
  const r = (v: number) => Math.max(1, Math.round(v));
  const at = (x: number, y: number, w: number, h: number, extra: StyleProps): StyleProps => ({
    position: "absolute",
    left: Math.round(x),
    top: Math.round(y),
    width: r(w),
    height: r(h),
    ...extra,
  });
  const fill = (token: string): StyleProps => ({ backgroundColor: { token: `color.${token}` } });
  const frame = (inset: number, width: number, token: string) =>
    at(inset, inset, W - 2 * inset, H - 2 * inset, {
      borderWidth: r(width),
      borderStyle: "solid",
      borderColor: { token: `color.${token}` },
    });
  switch (kind) {
    case "square":
      return [at(W - u * 6.5, u * 3.5, u * 3, u * 3, fill("accent"))];
    case "bar":
      return [at(0, 0, W * 0.3, u * 1.6, fill("accent"))];
    case "band":
      return [at(0, H - u * 2.4, W, u * 2.4, fill("accent"))];
    case "rules":
      return [
        at(u * 4, u * 3, W - u * 8, Math.max(1, rule), fill("text")),
        at(u * 4, H - u * 3, W - u * 8, Math.max(1, rule), fill("text")),
      ];
    case "inset":
      return [frame(u * 3, Math.max(1, u * 0.14), "accent")];
    case "double":
      return [frame(u * 2.2, u * 0.45, "text"), frame(u * 3.5, u * 0.14, "text")];
    case "stripes":
      return [
        at(0, H - u * 5.4, W, u * 1.8, fill("pop")),
        at(0, H - u * 3.6, W, u * 1.8, fill("accent")),
        at(0, H - u * 1.8, W, u * 1.8, fill("text")),
      ];
    case "border":
      return [frame(0, u * 2.2, "text")];
    case "edge":
      return [at(0, 0, u * 3.4, H, fill("accent"))];
  }
}

/** Takes away the marks of an earlier style and adds this one's where nothing is in the way. */
function ornaments(
  doc: RuneDocument,
  style: StyleProfile,
  pageIds: readonly string[],
): Operation[] {
  const ops: Operation[] = [];
  if (doc.meta.kind !== "graphic") return ops;
  for (const pageId of pageIds) {
    const page = doc.pages[pageId];
    const root = page && doc.nodes[page.rootId];
    const section = root && doc.nodes[root.children[0] ?? ""];
    if (!page?.artboard || !section || section.locked) continue;
    for (const id of section.children) {
      const node = doc.nodes[id];
      if (node?.name === ORNAMENT && !node.locked)
        ops.push({ type: "node.delete", params: { nodeId: id } });
    }
    if (!style.ornament) continue;
    const { width: W, height: H } = page.artboard;
    const m = measure(doc, pageId);
    const content = m.boxes.filter(
      (b) =>
        b.node.name !== ORNAMENT &&
        (b.text?.content.trim() ||
          b.node.type === "button" ||
          ((b.node.type === "vector" || b.node.type === "image") &&
            b.width < W * 0.5 &&
            b.height < H * 0.5)),
    );
    const hits = (a: { x: number; y: number; width: number; height: number }) =>
      content.some(
        (b) =>
          a.x < b.x + b.width &&
          b.x < a.x + a.width &&
          a.y < b.y + b.height &&
          b.y < a.y + a.height,
      );
    const wanted = marks(style.ornament, W, H, style.rule);
    // A border is painted only along its sides; a filled mark everywhere.
    const clear = wanted.every((mark) => {
      const x = mark.left as number;
      const y = mark.top as number;
      const w = mark.width as number;
      const h = mark.height as number;
      const t = mark.borderWidth as number | undefined;
      const parts = t
        ? [
            { x, y, width: w, height: t },
            { x, y: y + h - t, width: w, height: t },
            { x, y, width: t, height: h },
            { x: x + w - t, y, width: t, height: h },
          ]
        : [{ x, y, width: w, height: h }];
      return !parts.some(hits);
    });
    if (!clear) continue;
    for (const mark of wanted) {
      ops.push({
        type: "node.insert",
        params: {
          parentId: section.id,
          node: { type: "frame", name: ORNAMENT, style: { base: mark } },
        },
      });
    }
  }
  return ops;
}

export function applyStyle(doc: RuneDocument, request: StyleRequest): StyleResult {
  const style = getStyle(request.styleId);
  if (!style) throw new Error(`Unknown style "${request.styleId}"`);
  const seed = Math.abs(Math.trunc(request.seed ?? 0));
  const pageIds = request.pageIds ?? doc.pageOrder;
  const branded = Boolean(doc.dna.source);
  const mode = request.mode ?? style.ground;
  const palettes = style.colors[mode];
  const colors = palettes[seed % palettes.length]!;
  const first = Math.floor(seed / palettes.length) % style.pairings.length;
  // The preferred pairing first, then the others, then a plain one that always runs narrow.
  const pairings = branded
    ? [""]
    : [
        ...new Set([
          ...style.pairings.slice(first),
          ...style.pairings.slice(0, first),
          "inter-neutral",
        ]),
      ];
  const radius = Math.max(
    0,
    style.radius && style.radius + [0, 4, -4, 8][Math.floor(seed / 4) % 4]!,
  );

  const before = collisions(doc, pageIds);
  const rooms = pageIds.map((id) => roomOf(doc, id));
  // Ease off size, spacing, tracking and capitals until nothing new collides.
  const steps: Strength[] = [
    { type: style.type, space: style.space, upper: true, tracking: 1 },
    { type: 1, space: Math.min(1, style.space), upper: true, tracking: 0.5 },
    { type: 0.9, space: 1, upper: false, tracking: 0 },
  ];
  let best:
    | (Pick<StyleResult, "operations" | "preview" | "pairingId"> & { count: number })
    | undefined;
  search: for (const [s, strength] of steps.entries()) {
    for (const pairingId of pairings) {
      const operations = build(doc, style, pageIds, colors, pairingId, radius, strength);
      const styled = apply(doc, operations);
      const fitted = fitText(doc, styled, rooms);
      const fixes = readableText(fitted.doc, pageIds);
      const readable = apply(fitted.doc, fixes);
      const extra = ornaments(readable, style, pageIds);
      const preview = apply(readable, extra);
      const count = collisions(preview, pageIds);
      if (!best || count < best.count) {
        best = {
          operations: [...operations, ...fitted.operations, ...fixes, ...extra],
          preview,
          pairingId,
          count,
        };
      }
      if (count <= before) break search;
      // Another pairing is worth trying once; the gentler steps matter more.
      if (s > 0 && pairingId === "inter-neutral") break;
    }
  }
  const { operations, preview, pairingId } = best!;
  return { styleId: style.id, operations, preview, mode, pairingId };
}
