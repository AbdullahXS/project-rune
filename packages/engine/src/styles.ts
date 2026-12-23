/**
 * Style profiles as data, and the pass that applies one to a design as ordinary operations. Words,
 * pictures, links, order, locked layers and brand marks are never touched.
 */
import {
  commit,
  createId,
  type Operation,
  type RuneDocument,
  type RuneNode,
  type StyleProps,
} from "@rune/document";
import { modeOf, rotateHue } from "@rune/patterns/theme";
import { contrastRatio, PALETTES, TYPE_PAIRINGS, typePairingOperations } from "@rune/presets";
import { colorOf, type Measured, measure, textMetrics } from "./measure.ts";
import { contrastFailures, overflowing } from "./score.ts";

export interface StyleProfile {
  id: string;
  name: string;
  tags: readonly string[];
  palettes: { light: readonly string[]; dark: readonly string[] };
  pairings: readonly string[];
  /** Multipliers on heading sizes and on gaps and padding. */
  type: number;
  space: number;
  /** Corner radius of cards, buttons and pictures, px. */
  radius: number;
  heading: { weight: number; upper?: boolean; tracking: number; leading: number };
  surface: {
    border: number;
    ink: "border" | "text" | "accent";
    shadow: "none" | "soft" | "lifted" | "hard";
  };
}

const profile = (
  id: string,
  name: string,
  tags: string,
  light: string,
  dark: string,
  pairings: string,
  [type, space, radius]: [number, number, number],
  heading: StyleProfile["heading"],
  surface: StyleProfile["surface"],
): StyleProfile => ({
  id,
  name,
  tags: tags.split(" "),
  palettes: { light: light.split(" "), dark: dark.split(" ") },
  pairings: pairings.split(" "),
  type,
  space,
  radius,
  heading,
  surface,
});

export const STYLES: readonly StyleProfile[] = [
  profile(
    "minimalist",
    "Minimalist",
    "minimal clean neutral quiet",
    "monochrome daylight",
    "graphite midnight",
    "inter-neutral outfit-clean",
    [0.96, 1.15, 4],
    { weight: 600, tracking: -0.02, leading: 1.1 },
    { border: 1, ink: "border", shadow: "none" },
  ),
  profile(
    "modern",
    "Modern",
    "modern tech startup clean",
    "daylight ocean-breeze",
    "slate-night midnight",
    "space-grotesk-dm jakarta-startup sora-manrope",
    [1.05, 1, 14],
    { weight: 700, tracking: -0.025, leading: 1.08 },
    { border: 0, ink: "border", shadow: "soft" },
  ),
  profile(
    "corporate",
    "Corporate",
    "corporate business trust saas",
    "nordic-frost daylight",
    "arctic-night slate-night",
    "plex-technical inter-neutral",
    [0.95, 1, 6],
    { weight: 600, tracking: -0.01, leading: 1.18 },
    { border: 1, ink: "border", shadow: "soft" },
  ),
  profile(
    "editorial",
    "Editorial",
    "editorial serif magazine classic",
    "editorial-cream paper-ink",
    "espresso midnight",
    "playfair-source fraunces-inter baskerville-karla",
    [1.12, 1.05, 0],
    { weight: 700, tracking: -0.01, leading: 1.08 },
    { border: 1, ink: "text", shadow: "none" },
  ),
  profile(
    "luxury",
    "Luxury",
    "luxury elegant refined serif",
    "desert-sand paper-ink",
    "noir-gold espresso",
    "cormorant-proza instrument-pair",
    [1.1, 1.2, 0],
    { weight: 600, tracking: 0.02, leading: 1.1 },
    { border: 1, ink: "accent", shadow: "none" },
  ),
  profile(
    "vintage",
    "Vintage",
    "vintage classic warm print",
    "editorial-cream terracotta",
    "espresso dusk-mauve",
    "baskerville-karla merriweather-pair",
    [1, 1, 3],
    { weight: 700, tracking: 0.01, leading: 1.15 },
    { border: 2, ink: "text", shadow: "none" },
  ),
  profile(
    "retro",
    "Retro",
    "retro playful bold poster",
    "coral-studio citrus-pop",
    "synthwave crimson-night",
    "bricolage-inter dm-serif-sans",
    [1.08, 1, 22],
    { weight: 800, tracking: -0.01, leading: 1.05 },
    { border: 2, ink: "text", shadow: "hard" },
  ),
  profile(
    "brutalist",
    "Brutalist",
    "brutalist raw bold poster",
    "monochrome citrus-pop",
    "terminal-green graphite",
    "archivo-poster space-grotesk-dm",
    [1.15, 0.9, 0],
    { weight: 800, upper: true, tracking: -0.01, leading: 1 },
    { border: 3, ink: "text", shadow: "hard" },
  ),
  profile(
    "scandinavian",
    "Scandinavian",
    "scandinavian calm natural soft",
    "sage-studio nordic-frost",
    "deep-forest abyss-teal",
    "outfit-clean sora-manrope",
    [0.98, 1.18, 12],
    { weight: 600, tracking: -0.015, leading: 1.15 },
    { border: 0, ink: "border", shadow: "soft" },
  ),
  profile(
    "contemporary",
    "Contemporary",
    "contemporary fresh modern",
    "lavender-mist fresh-mint rosewater",
    "aubergine abyss-teal",
    "jakarta-startup syne-work",
    [1.06, 1.05, 24],
    { weight: 700, tracking: -0.02, leading: 1.08 },
    { border: 0, ink: "border", shadow: "lifted" },
  ),
  profile(
    "creative",
    "Creative",
    "creative expressive colourful",
    "coral-studio lavender-mist",
    "synthwave aubergine",
    "syne-work unbounded-manrope",
    [1.1, 1, 28],
    { weight: 700, tracking: -0.02, leading: 1.02 },
    { border: 0, ink: "accent", shadow: "lifted" },
  ),
  profile(
    "experimental",
    "Experimental",
    "experimental art avant bold",
    "citrus-pop rosewater",
    "terminal-green crimson-night",
    "unbounded-manrope archivo-poster",
    [1.18, 0.92, 40],
    { weight: 800, upper: true, tracking: -0.03, leading: 0.98 },
    { border: 2, ink: "accent", shadow: "hard" },
  ),
];

export const getStyle = (id: string) => STYLES.find((s) => s.id === id);

export interface StyleRequest {
  styleId: string;
  /** Each seed is another variation of the same style. */
  seed?: number;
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
  paletteId: string;
  pairingId: string;
}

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
      const component = doc.components?.[node.props.componentId];
      if (component) walk(component.rootId);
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
}

function build(
  doc: RuneDocument,
  style: StyleProfile,
  pageIds: readonly string[],
  paletteId: string,
  pairingId: string,
  radius: number,
  strength: Strength,
): Operation[] {
  const ops: Operation[] = [];
  const palette = PALETTES.find((p) => p.id === paletteId)!;
  const pairing = TYPE_PAIRINGS.find((p) => p.id === pairingId)!;
  // A linked brand kit owns colour and type; the style then changes shape and rhythm only.
  const branded = Boolean(doc.dna.source);

  if (!branded) {
    for (const [key, token] of Object.entries(doc.dna.color)) {
      const role = token.role === "on-accent" ? "onAccent" : token.role;
      const value =
        key === "pop"
          ? rotateHue(palette.colors.accent, 150)
          : role && role in palette.colors
            ? palette.colors[role as keyof typeof palette.colors]
            : undefined;
      if (value && value !== token.value) {
        ops.push({
          type: "token.upsert",
          params: { group: "color", key, value: { ...token, value } },
        });
      }
    }
    ops.push(...typePairingOperations(doc.dna, pairing));
  }

  const display = branded ? (doc.dna.font.display?.weights ?? [700]) : pairing.display.weights;
  const weight = nearest(display, style.heading.weight);
  const upper = style.heading.upper && strength.upper;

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
          letterSpacing: style.heading.tracking,
          transform: upper ? "uppercase" : "none",
        },
      },
    });
  }

  const shadows = {
    soft: [{ x: 0, y: 2, blur: 12, spread: 0, color: "#0000001A" }],
    lifted: [{ x: 0, y: 16, blur: 40, spread: -8, color: "#00000038" }],
    hard: [{ x: 6, y: 6, blur: 0, spread: 0, color: "#000000E6" }],
  };
  if (style.surface.shadow !== "none") {
    ops.push({
      type: "token.upsert",
      params: { group: "shadow", key: "style", value: shadows[style.surface.shadow] },
    });
  }
  const shadow: StyleProps["boxShadow"] =
    style.surface.shadow === "none" ? "none" : { token: "shadow.style" };
  const inkKey = Object.entries(doc.dna.color).find(([, c]) => c.role === style.surface.ink)?.[0];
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
          letterSpacing: style.heading.tracking,
          lineHeight: fixed
            ? Math.min(textMetrics(doc, node, s).lineHeight, style.heading.leading)
            : style.heading.leading,
          textTransform: upper ? "uppercase" : "none",
        }),
      });
    } else if (node.type === "button") {
      const filled = s.backgroundColor !== undefined && s.backgroundColor !== "transparent";
      const outlined = typeof s.borderWidth === "number" && s.borderWidth > 0;
      set(node, {
        borderRadius: Math.min(radius, 999),
        ...((filled || outlined) && style.surface.border >= 2 && edge),
        ...(filled && style.surface.shadow === "hard" && { boxShadow: shadow }),
      });
    } else if (node.type === "image") {
      // A picture that fills the canvas keeps square corners.
      if (s.width !== "100%" || s.borderRadius) set(node, { borderRadius: Math.min(radius, 48) });
    } else if (node.type === "frame") {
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

const apply = (doc: RuneDocument, ops: Operation[]) =>
  commit(doc, ops, { actor: "user", ids: createId, maxOps: 10_000 });

/** Words lying partly across a drawing or picture that is not simply behind them. */
function acrossArt(m: Measured): number {
  const art = m.boxes.filter((b) => b.node.type === "vector" || b.node.type === "image");
  return m.boxes.filter(
    (t) =>
      t.text?.content.trim() &&
      art.some((a) => {
        const w = Math.min(a.x + a.width, t.x + t.width) - Math.max(a.x, t.x);
        const h = Math.min(a.y + a.height, t.y + t.height) - Math.max(a.y, t.y);
        const behind =
          a.x <= t.x &&
          a.y <= t.y &&
          a.x + a.width >= t.x + t.width &&
          a.y + a.height >= t.y + t.height;
        return !behind && w > t.text!.size && h > t.text!.size * 0.4;
      }),
  ).length;
}

export const collisions = (doc: RuneDocument, pageIds: readonly string[]) =>
  pageIds.reduce((n, id) => {
    const m = measure(doc, id);
    const fixed = Boolean(doc.pages[id]?.artboard);
    return n + overflowing(m, fixed).length + (fixed ? acrossArt(m) : 0);
  }, 0);

/** Recolours any text the new style left too faint, choosing the token that reads best. */
function readableText(doc: RuneDocument, pageIds: readonly string[]): Operation[] {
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
    const tokens = Object.entries(doc.dna.color)
      .map(([key, c]) => ({ value: { token: `color.${key}` }, hex: c.value.slice(0, 7) }))
      .concat([
        { value: "#FFFFFF" as never, hex: "#FFFFFF" },
        { value: "#000000" as never, hex: "#000000" },
      ]);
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

export function applyStyle(doc: RuneDocument, request: StyleRequest): StyleResult {
  const style = getStyle(request.styleId);
  if (!style) throw new Error(`Unknown style "${request.styleId}"`);
  const seed = Math.abs(Math.trunc(request.seed ?? 0));
  const pageIds = request.pageIds ?? doc.pageOrder;
  const bg = colorOf(doc, { token: "color.bg" }) ?? "#FFFFFF";
  const mode =
    request.mode ??
    modeOf({ bg, surface: bg, text: bg, muted: bg, accent: bg, onAccent: bg, border: bg });
  const pick = <T>(list: readonly T[], step: number) => list[step % list.length]!;
  const palettes = style.palettes[mode];
  const paletteId = pick(palettes, seed);
  const pairingId = pick(style.pairings, Math.floor(seed / palettes.length) + seed);
  const radius = Math.max(0, style.radius + [0, 4, -4, 8][Math.floor(seed / 4) % 4]!);

  const before = collisions(doc, pageIds);
  // Ease off size, spacing and capitals until nothing new collides.
  const steps: Strength[] = [
    { type: style.type, space: style.space, upper: true },
    { type: 1, space: Math.min(1, style.space), upper: true },
    { type: 0.92, space: Math.min(1, style.space), upper: false },
    { type: 0.82, space: 0.9, upper: false },
    { type: 0.7, space: 0.8, upper: false },
  ];
  let fallback: { operations: Operation[]; preview: RuneDocument; count: number } | undefined;
  for (const strength of steps) {
    const operations = build(doc, style, pageIds, paletteId, pairingId, radius, strength);
    const first = apply(doc, operations);
    if (!first.ok) throw new Error(first.error.message);
    const fixes = readableText(first.doc, pageIds);
    const second = apply(first.doc, fixes);
    if (!second.ok) throw new Error(second.error.message);
    const found = {
      operations: [...operations, ...fixes],
      preview: second.doc,
      count: collisions(second.doc, pageIds),
    };
    if (!fallback || found.count < fallback.count) fallback = found;
    if (found.count <= before) break;
  }
  const { operations, preview } = fallback!;
  return { styleId: style.id, operations, preview, paletteId, pairingId };
}
