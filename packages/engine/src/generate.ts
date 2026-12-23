/**
 * Several ranked compositions from the same content. Deterministic: the same request and seed give
 * the same result, ids included.
 */
import {
  type Asset,
  commit,
  createDocument,
  type IdFactory,
  type ImageAsset,
  type NodeSpec,
  type Operation,
  type RuneDocument,
  type StyleProps,
  sequentialIds,
  type VisualDNA,
} from "@rune/document";
import { createAssetSink, getPattern, type SectionContent } from "@rune/patterns";
import * as drawings from "@rune/patterns/art";
import { catalogFor } from "@rune/patterns/catalog";
import { createGraphicKit } from "@rune/patterns/graphic-kit";
import { Scene } from "@rune/patterns/scene";
import { buildDNA, type Look, modeOf, resolveTheme, type Theme } from "@rune/patterns/theme";
import { PALETTES, paletteFromBrandColor } from "@rune/presets";
import type { Content } from "./content.ts";
import { measure } from "./measure.ts";
import { type Artwork, type Context, GRAPHIC_RECIPES, type Recipe, UI_RECIPES } from "./recipes.ts";
import { contrastFailures, type Score, scorePage } from "./score.ts";
import { collisions, readableText } from "./styles.ts";

export type { Content } from "./content.ts";

export type Target = "graphic" | "ui" | "website";

export interface GenerateRequest {
  target: Target;
  /** Canvas size in px; ignored for websites. */
  width: number;
  height: number;
  /** A category or a few words: "coffee shop menu", "event", "banking". */
  purpose?: string | undefined;
  content: Content;
  /** Picture assets the content refers to. */
  assets?: Readonly<Record<string, Asset>> | undefined;
  /** Keep these colours and fonts, as when working inside a project. */
  dna?: VisualDNA | undefined;
  brandColor?: string | undefined;
  paletteId?: string | undefined;
  pairingId?: string | undefined;
  mode?: "light" | "dark" | undefined;
  seed?: number | undefined;
  count?: number | undefined;
}

export interface Candidate {
  id: string;
  name: string;
  /** A one-page document holding the composition. */
  doc: RuneDocument;
  score: Score;
  /** Content that would not fit and was left out, in words for the person. */
  omitted: string[];
}

const NOW = "2026-01-01T00:00:00.000Z";
const STEPS = [1, 0.86, 0.74, 0.62, 0.52, 0.42, 0.34, 0.27, 0.2];

const tokens = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2);

/** Looks of our own templates, the ones matching the purpose first. */
function looks(target: Target, purpose: string): Look[] {
  const wanted = tokens(purpose);
  const fit = (text: string) => wanted.filter((w) => text.includes(w)).length;
  return catalogFor(target)
    .map((e, i) => ({
      look: e.look,
      i,
      fit: fit(`${e.name} ${e.category} ${e.keywords} ${e.description}`.toLowerCase()),
    }))
    .sort((a, b) => b.fit - a.fit || a.i - b.i)
    .map((e) => e.look);
}

const FALLBACK = PALETTES[0]!.colors;

/** A project's own colours and fonts as a theme. */
export function themeOf(dna: VisualDNA): Theme {
  const role = (name: string) => Object.values(dna.color).find((c) => c.role === name)?.value;
  const bg = role("bg") ?? FALLBACK.bg;
  const text = role("text") ?? FALLBACK.text;
  const accent = role("accent") ?? FALLBACK.accent;
  const colors = {
    bg,
    text,
    accent,
    surface: role("surface") ?? bg,
    muted: role("muted") ?? text,
    onAccent:
      role("on-accent") ?? paletteFromBrandColor(accent, modeOf({ ...FALLBACK, bg })).onAccent,
    border: role("border") ?? text,
    pop: dna.color.pop?.value ?? accent,
  };
  const font = (key: "display" | "body" | "mono") => {
    const f = dna.font[key] ?? dna.font.body;
    return {
      family: f?.family ?? "Inter",
      weights: f?.weights ?? [400, 700],
      fallback: f?.fallback && f.fallback !== "system-ui" ? f.fallback : ("sans-serif" as const),
    };
  };
  return {
    mode: modeOf(colors),
    colors,
    fonts: { display: font("display"), body: font("body"), mono: font("mono") },
    radius: typeof dna.radius.lg === "number" ? dna.radius.lg : 12,
  };
}

function theme(request: GenerateRequest, pool: Look[], index: number): Theme {
  if (request.dna) return themeOf(request.dna);
  const look = pool[index % pool.length]!;
  if (request.brandColor) {
    const colors = paletteFromBrandColor(request.brandColor, request.mode ?? modeOf(look.colors));
    const { alt: _alt, ...own } = look;
    return resolveTheme({ ...own, colors }, { pairingId: request.pairingId });
  }
  return resolveTheme(look, {
    paletteId: request.paletteId,
    pairingId: request.pairingId,
    mode: request.mode,
  });
}

/** Text that runs out of the block holding it, which a fixed-height column can do unnoticed. */
function escapes(doc: RuneDocument): number {
  let n = 0;
  const m = measure(doc, doc.pageOrder[0]!);
  for (const box of m.boxes) {
    if (!box.text && box.node.type !== "button") continue;
    for (let at = box.parent; at >= 0; at = m.boxes[at]!.parent) {
      const p = m.boxes[at]!;
      if (typeof p.style.height !== "number") continue;
      if (box.y < p.y - 2 || box.y + box.height > p.y + p.height + 2) {
        n++;
        break;
      }
    }
  }
  return n;
}

/** Everything wrong with a one-page candidate: the fit loop runs until this is zero. */
export const problems = (doc: RuneDocument) => {
  const pageId = doc.pageOrder[0]!;
  return (
    collisions(doc, [pageId]) +
    escapes(doc) +
    contrastFailures(doc, measure(doc, pageId)).failures.length
  );
};

function fixContrast(doc: RuneDocument, ids: IdFactory): RuneDocument {
  const ops = readableText(doc, doc.pageOrder);
  if (!ops.length) return doc;
  const result = commit(doc, ops, { actor: "user", ids, maxOps: 10_000 });
  return result.ok ? result.doc : doc;
}

/**
 * The person's photographs and drawings. A drawing gets an id of its own here, so it can never
 * be taken for one the generator draws.
 */
const pictures = (request: GenerateRequest): Artwork[] =>
  (request.content.pictures ?? []).flatMap((id, i): Artwork[] => {
    const asset = request.assets?.[id];
    if (asset?.kind === "image") return [asset];
    return asset?.kind === "vector" ? [{ ...asset, id: `a_own${String(i).padStart(6, "0")}` }] : [];
  });

/** Colour names the new document does not have become the colours they stood for. */
function settle<T>(value: T, known: VisualDNA["color"], from: VisualDNA | undefined): T {
  if (Array.isArray(value)) return value.map((v) => settle(v, known, from)) as T;
  if (!value || typeof value !== "object") return value;
  const token = (value as { token?: unknown }).token;
  if (typeof token === "string" && token.startsWith("color.") && !known[token.slice(6)]) {
    return (from?.color[token.slice(6)]?.value ?? { token: "color.accent" }) as T;
  }
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, settle(v, known, from)]),
  ) as T;
}

/** Whether every one of the person's pictures is on the page. */
function showsAll(doc: RuneDocument, request: GenerateRequest): boolean {
  const used = new Set(
    Object.values(doc.nodes).map((n) => (n.props as { assetId?: string }).assetId),
  );
  return pictures(request).every((asset) => used.has(asset.id));
}

/**
 * Builds one artboard, shrinking type and then leaving content out until everything has room.
 * It yields after every attempt so no single step is long.
 */
function* artboard(
  request: GenerateRequest,
  recipe: Recipe,
  look: Theme,
  seed: number,
): Generator<number, { doc: RuneDocument; omitted: string[]; left: number }> {
  const { width, height, content } = request;
  const own = pictures(request);
  const items = (content.items ?? []).filter((i) => i.trim()).length;
  const kind = request.target === "ui" ? "ui" : "graphic";

  const attempt = (k: number, shown: number, drop: Context["drop"]) => {
    const ids = sequentialIds();
    const scene = new Scene(look, ids);
    const nodes = recipe.build({
      g: createGraphicKit(scene, width, height),
      content,
      pictures: own,
      purpose: (request.purpose ?? "").toLowerCase(),
      seed,
      k,
      shown,
      drop,
    });
    const section: NodeSpec = {
      type: "section",
      name: "Artboard",
      style: {
        base: {
          position: "relative",
          width,
          height,
          overflow: "hidden",
          backgroundColor: { token: "color.bg" },
        },
      },
      children: nodes,
    };
    const made = scene.document({ name: "Generated", kind, now: NOW }, [
      { name: recipe.name, slug: "", width, height, sections: own.length ? [] : [section] },
    ]);
    if (!own.length) return fixContrast(made, ids);
    // The person's pictures have to be in the document before anything can show them.
    const root = made.pages[made.pageOrder[0]!]!.rootId;
    const ops: Operation[] = own.map((asset) => ({
      type: "asset.add",
      params: { asset: settle(asset, made.dna.color, request.dna) },
    }));
    ops.push({ type: "node.insert", params: { parentId: root, node: section } });
    const result = commit(made, ops, { actor: "user", ids, maxOps: 10_000 });
    if (!result.ok) throw new Error(`${recipe.id}: ${result.error.code} ${result.error.message}`);
    return fixContrast(result.doc, ids);
  };

  const drop = { eyebrow: false, text: false, action: false };
  let shown = items;
  let best: { doc: RuneDocument; omitted: string[]; left: number } | undefined;
  const omitted = () => [
    ...(items - shown > 0 ? [`${items - shown} of ${items} items`] : []),
    ...(drop.eyebrow && content.eyebrow?.trim() ? ["eyebrow"] : []),
    ...(drop.text && content.text?.trim() ? ["text"] : []),
    ...(drop.action && content.action?.trim() ? ["button"] : []),
  ];
  function* tryAt(k: number) {
    const doc = attempt(k, shown, drop);
    yield 0;
    const left = problems(doc);
    if (!best || left < best.left) best = { doc, left, omitted: omitted() };
    yield 0;
    return left === 0;
  }
  // Very long lists cannot be kept at a readable size; do not spend the effort proving it.
  const most = Math.max(4, Math.round((height / Math.min(width, height)) * 16));
  shown = Math.min(shown, most);
  for (const k of STEPS) {
    // Small type stops helping before it stops being readable: shorten the list first.
    if (k < 0.6 && shown > 8) break;
    if (yield* tryAt(k)) return best!;
  }
  const reductions: (() => void)[] = [
    ...[12, 8, 6, 4, 3, 2, 1, 0].map((n) => () => {
      shown = Math.min(shown, n);
    }),
    () => {
      drop.eyebrow = true;
    },
    () => {
      drop.text = true;
    },
    () => {
      drop.action = true;
    },
  ];
  for (const reduce of reductions) {
    const before = JSON.stringify([shown, drop]);
    reduce();
    if (JSON.stringify([shown, drop]) === before) continue;
    for (const k of [0.62, 0.42, 0.27]) {
      if (yield* tryAt(k)) return best!;
    }
  }
  return best!;
}

// ── websites ──────────────────────────────────────────────────────────────────

const HEROES = ["hero-split", "hero-centered", "hero-visual", "hero-editorial", "hero-poster"];
const MIDDLES = ["features-grid", "icon-list", "timeline"];
const ENDS = ["footer-simple", "footer-statement"];
const ICONS = ["check", "star", "heart", "clock", "zap", "compass"];

/** "Title: detail" or "Title - detail" becomes two columns. */
const split = (item: string): [string, string] => {
  const at = item.search(/: | [-–—] /);
  return at < 0 ? [item, ""] : [item.slice(0, at), item.slice(at).replace(/^(: | [-–—] )/, "")];
};

/** One of the person's pictures in a web page, as wide as its place allows. */
function inFlow(asset: Artwork, base: StyleProps = {}): NodeSpec {
  const { aspectRatio, width, maxWidth } = base;
  const common = { name: asset.name, props: { assetId: asset.id } };
  const style = { width: width ?? "100%", ...(maxWidth !== undefined && { maxWidth }) };
  return asset.kind === "image"
    ? {
        type: "image",
        ...common,
        a11y: { alt: asset.name },
        style: { base: { ...style, aspectRatio: aspectRatio ?? "4/3", objectFit: "cover" } },
      }
    : {
        type: "vector",
        ...common,
        a11y: { decorative: true },
        style: { base: { ...style, aspectRatio: `${asset.viewBox[2]}/${asset.viewBox[3]}` } },
      };
}

/** Replaces the first drawing or empty picture with the person's own. */
function withPicture(node: NodeSpec, asset: Artwork): { node: NodeSpec; used: boolean } {
  let used = false;
  const walk = (n: NodeSpec): NodeSpec => {
    if (!used && (n.type === "vector" || n.type === "image")) {
      used = true;
      return inFlow(asset, n.style?.base);
    }
    return n.children ? { ...n, children: n.children.map(walk) } : n;
  };
  return { node: walk(node), used };
}

/** What the opening section had no room for. */
const pictureRow = (assets: readonly Artwork[]): NodeSpec => ({
  type: "section",
  name: "Pictures",
  style: {
    base: {
      display: "flex",
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "center",
      gap: 24,
      paddingTop: 48,
      paddingBottom: 48,
      paddingLeft: 24,
      paddingRight: 24,
    },
  },
  children: assets.map((asset) => inFlow(asset, { width: 320, maxWidth: "100%" })),
});

function website(
  request: GenerateRequest,
  look: Theme,
  index: number,
): { doc: RuneDocument; name: string } {
  const ids = sequentialIds();
  const { content } = request;
  const title = content.title?.trim() || "Untitled";
  const base = createDocument({
    name: "Generated",
    kind: "website",
    ids,
    now: NOW,
    dna: request.dna ?? buildDNA(look),
  });
  const sink = createAssetSink(base.dna, ids);
  const own = pictures(request);
  const items = (content.items ?? []).filter((i) => i.trim());
  const hero = HEROES[index % HEROES.length]!;
  const middle = MIDDLES[index % MIDDLES.length]!;
  const action: readonly [string, string] = [
    content.action?.trim().slice(0, 200) || "Get in touch",
    "#",
  ];
  const motifs = [drawings.sunWaves, drawings.arches, drawings.concentric, drawings.mountains];
  const art = () => motifs[index % motifs.length]!();
  const common: SectionContent = { brand: title.slice(0, 40), links: [], primary: action };
  const sections: [string, SectionContent][] = [
    ["nav-header", common],
    [
      hero,
      {
        ...common,
        title: title.slice(0, 500),
        eyebrow: content.eyebrow?.trim() || (request.purpose?.trim() || title).slice(0, 40),
        body: content.text?.trim() || items[0] || title,
        secondary: ["Learn more", "#"],
        art,
      },
    ],
    ...(items.length
      ? ([
          [
            middle,
            {
              ...common,
              title: content.eyebrow?.trim() || "Highlights",
              eyebrow: title.slice(0, 40),
              body: "",
              items: items.map((item, i) => {
                const [head, detail] = split(item);
                const icon = ICONS[i % ICONS.length]!;
                return middle === "timeline"
                  ? [String(i + 1).padStart(2, "0"), head.slice(0, 500), detail]
                  : [head.slice(0, 500), detail, icon];
              }),
            },
          ],
        ] as [string, SectionContent][])
      : []),
    [
      "cta-band",
      {
        ...common,
        title: title.slice(0, 500),
        body: content.text?.trim() ?? "",
        secondary: ["Learn more", "#"],
      },
    ],
    [ENDS[index % ENDS.length]!, { ...common, title: title.slice(0, 500), body: "" }],
  ];
  const root = base.pages[base.pageOrder[0]!]!.rootId;
  const ops: Operation[] = own.map((asset) => ({
    type: "asset.add",
    params: { asset: settle(asset, base.dna.color, request.dna) },
  }));
  let rest = own;
  for (const [id, data] of sections) {
    let node = getPattern(id)!.build({ dna: base.dna, content: data, assets: sink });
    if (own.length && id === hero) {
      const placed = withPicture(node, own[0]!);
      node = placed.node;
      if (placed.used) rest = own.slice(1);
    }
    ops.push({ type: "node.insert", params: { parentId: root, node } });
  }
  if (rest.length) {
    // After the navigation and the opening, ahead of everything else.
    ops.push({
      type: "node.insert",
      params: { parentId: root, index: 2, node: pictureRow(rest) },
    });
  }
  ops.unshift(...sink.operations());
  const result = commit(base, ops, { actor: "user", ids, maxOps: 10_000 });
  if (!result.ok) throw new Error(`website: ${result.error.code} ${result.error.message}`);
  return {
    doc: fixContrast(result.doc, ids),
    name: `${getPattern(hero)!.name.replace("Hero, ", "")} and ${getPattern(middle)!.name.replace("Features, ", "")}`,
  };
}

// ── ranking ───────────────────────────────────────────────────────────────────

/** Where things are, coarsely, so that look-alikes can be told apart from new ideas. */
export function signature(doc: RuneDocument): Set<string> {
  const m = measure(doc, doc.pageOrder[0]!);
  const height = m.height || 1;
  return new Set(
    m.boxes
      .filter((b) => b.node.type !== "section")
      .map((b) =>
        [
          b.node.type,
          ...[b.x / m.width, b.y / height, b.width / m.width, b.height / height].map((v) =>
            Math.round(v * 10),
          ),
          b.style.backgroundColor ? JSON.stringify(b.style.backgroundColor) : "",
        ].join(":"),
      ),
  );
}

export function alike(a: Set<string>, b: Set<string>): number {
  let shared = 0;
  for (const item of a) if (b.has(item)) shared++;
  return shared / Math.max(1, a.size + b.size - shared);
}

/** Finished results by request, newest last, so the same question is not worked out twice. */
const cache = new Map<string, Candidate[]>();
const CACHE_LIMIT = 6;

/** Builds one candidate per step, so a caller can yield to the screen or stop between them. */
export function* generateSteps(request: GenerateRequest): Generator<number, Candidate[]> {
  const key = JSON.stringify(request);
  const known = cache.get(key);
  if (known) return known;

  const count = Math.max(1, Math.min(24, request.count ?? 8));
  const seed = Math.abs(Math.trunc(request.seed ?? 0));
  const pool = looks(request.target, request.purpose ?? "");
  // The best matching looks come round first; the seed moves through them.
  const lookAt = (i: number) => theme(request, pool, seed + i);
  const found: (Candidate & { left: number; signature: Set<string> })[] = [];
  // Arrangements that lose a picture or drawing are offered only if nothing else exists.
  const lacking: typeof found = [];
  const add = (id: string, name: string, doc: RuneDocument, omitted: string[], left: number) => {
    const made = {
      id,
      name,
      doc,
      omitted,
      left,
      score: scorePage(doc, doc.pageOrder[0]!),
      signature: signature(doc),
    };
    // A second result in the same arrangement has to be really different to earn its place.
    const list = showsAll(doc, request) ? found : lacking;
    if (list.every((other) => alike(other.signature, made.signature) < 0.75)) list.push(made);
  };

  if (request.target === "website") {
    for (let i = 0; i < count; i++) {
      const at = seed + i;
      const { doc, name } = website(request, lookAt(i), at);
      yield found.length;
      add(
        `website:${at}`,
        name,
        doc,
        [],
        contrastFailures(doc, measure(doc, doc.pageOrder[0]!)).failures.length,
      );
      yield found.length;
    }
  } else {
    const recipes = (request.target === "ui" ? UI_RECIPES : GRAPHIC_RECIPES).filter((r) =>
      r.suits(request.width, request.height, request.content),
    );
    // Extreme shapes have few recipes; further rounds vary their drawing and colour.
    for (let i = 0; i < recipes.length * 2; i++) {
      // Enough sound ones: a second round only fills gaps.
      if (i >= recipes.length && found.filter((c) => c.left === 0).length >= count) break;
      const recipe = recipes[(seed + i) % recipes.length]!;
      const { doc, omitted, left } = yield* artboard(request, recipe, lookAt(i), seed + i);
      yield found.length;
      add(`${recipe.id}:${seed + i}`, recipe.name, doc, omitted, left);
      yield found.length;
    }
  }
  const rank = (c: (typeof found)[number]) =>
    c.score.overall - c.left * 0.2 - c.omitted.length * 0.08;
  // Weak ones are dropped whenever enough sound ones exist.
  const offered = found.length ? found : lacking;
  const sound = offered.filter((c) => c.left === 0);
  const result = (sound.length >= Math.min(3, offered.length) ? sound : offered)
    .sort((a, b) => rank(b) - rank(a))
    // One that scores far below the best is not worth showing once there are enough others.
    .filter((c, i, all) => i < 4 || rank(c) >= rank(all[0]!) - 0.15)
    .slice(0, count)
    .map(({ left: _left, signature: _signature, ...candidate }) => candidate);
  cache.set(key, result);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  return result;
}

export function generate(request: GenerateRequest): Candidate[] {
  const steps = generateSteps(request);
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
  }
}
