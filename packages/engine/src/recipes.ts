/** Artboard compositions: each arranges the same content in its own way. */
import type { ImageAsset, NodeSpec, StyleProps, VectorAsset } from "@rune/document";
import * as drawings from "@rune/patterns/art";
import type { Gfx } from "@rune/patterns/graphic-kit";
import { token } from "@rune/patterns/scene";
import type { Content } from "./content.ts";
import { textWidth } from "./measure.ts";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Context {
  g: Gfx;
  content: Content;
  pictures: readonly Artwork[];
  /** Words of the purpose, for choosing a drawing. */
  purpose: string;
  seed: number;
  /** Type size multiplier; the fit loop turns it down until everything has room. */
  k: number;
  /** How many items are shown. */
  shown: number;
  drop: { eyebrow: boolean; text: boolean; action: boolean };
}

export interface Recipe {
  id: string;
  name: string;
  /** Whether it makes sense for this canvas and content. */
  suits(width: number, height: number, content: Content): boolean;
  build(ctx: Context): NodeSpec[];
}

type Ink = drawings.Ink;

/** What the person's design shows: photographs and drawings. All of it has to appear. */
export type Artwork = ImageAsset | VectorAsset;

const r = Math.round;
const BREAK: StyleProps = { overflowWrap: "anywhere", maxWidth: "100%" };

const SUBJECTS: readonly [RegExp, () => drawings.Art][] = [
  [/coffee|cafe|\btea\b|bakery/, drawings.cup],
  [/burger|grill/, drawings.burger],
  [/pizza/, drawings.pizza],
  [/food|restaurant|menu|recipe|kitchen/, drawings.bowl],
  [/market|grocery|farm/, drawings.produce],
  [/music|jazz|concert|audio|podcast/, drawings.headphones],
  [/travel|outdoor|mountain|trip/, drawings.mountains],
  [/house|home|estate|property/, drawings.house],
  [/furniture|interior/, drawings.chair],
  [/app|mobile|launch/, drawings.phoneMock],
  [/report|finance|analytics|dashboard|banking/, drawings.dashboardMock],
  [/code|developer/, drawings.codeWindow],
  [/garden|plant|nature|eco/, drawings.plant],
  [/beauty|fashion|bottle|drink/, drawings.bottle],
  [/city|event|conference/, drawings.skyline],
  [/sale|offer|fitness|gym/, drawings.burst],
];

const MOTIFS: readonly ((seed: number) => drawings.Art)[] = [
  () => drawings.sunWaves(),
  (seed) => drawings.bauhaus(600, 600, seed + 1),
  () => drawings.arches(),
  () => drawings.concentric(),
  () => drawings.blobs(),
];

function drawing(ctx: Context): drawings.Art {
  const subject = SUBJECTS.find(([words]) => words.test(ctx.purpose));
  // Half the variations show the subject, the rest an abstract motif.
  return subject && ctx.seed % 2 === 0 ? subject[1]() : MOTIFS[ctx.seed % MOTIFS.length]!(ctx.seed);
}

/** Photographs only: they fill their room, where a drawing needs space and a ground. */
const photos = (ctx: Context) =>
  ctx.pictures.length > 0 && ctx.pictures.every((p) => p.kind === "image");

/** One of the person's pictures: a photograph fills `f`, a drawing fits inside it. */
function own(ctx: Context, asset: Artwork, f: Rect, radius: number, inset: number): NodeSpec {
  const { g } = ctx;
  if (asset.kind === "image") {
    return {
      type: "image",
      name: asset.name,
      a11y: { alt: asset.name },
      props: { assetId: asset.id },
      style: { base: { ...g.place(f), objectFit: "cover", borderRadius: r(radius) } },
    };
  }
  const at = fit(f, asset.viewBox[2], asset.viewBox[3], inset);
  return {
    type: "vector",
    name: asset.name,
    a11y: { decorative: true },
    props: { assetId: asset.id },
    style: { base: { ...g.place(at), flexShrink: 0 } },
  };
}

/** The largest `width` to `height` rectangle centred in `f`, `inset` away from its edges. */
function fit(f: Rect, width: number, height: number, inset: number): Rect {
  const room = { x: f.x + inset, y: f.y + inset, w: f.w - 2 * inset, h: f.h - 2 * inset };
  const scale = Math.min(room.w / width, room.h / height);
  const w = width * scale;
  const h = height * scale;
  return { x: room.x + (room.w - w) / 2, y: room.y + (room.h - h) / 2, w, h };
}

/** The person's pictures in `f`, or a drawing fitted inside it when there are none. */
function picture(ctx: Context, f: Rect, radius = 0, inset = 0): NodeSpec {
  const { g, pictures } = ctx;
  if (pictures.length === 1) return own(ctx, pictures[0]!, f, radius, inset);
  if (pictures.length > 1) {
    // Side by side or stacked, whichever follows the shape of the room.
    const across = Math.round(Math.sqrt((pictures.length * f.w) / f.h));
    const columns = Math.min(pictures.length, Math.max(1, across));
    const rows = Math.ceil(pictures.length / columns);
    const gap = g.u * 1.5;
    const w = (f.w - gap * (columns - 1)) / columns;
    const h = (f.h - gap * (rows - 1)) / rows;
    return {
      type: "frame",
      name: "Pictures",
      style: { base: g.place(f) },
      children: pictures.map((asset, i) => {
        const x = (i % columns) * (w + gap);
        const y = Math.floor(i / columns) * (h + gap);
        return own(ctx, asset, { x, y, w, h }, radius, 0);
      }),
    };
  }
  const art = drawing(ctx);
  return g.art(art, fit(f, art.width, art.height, inset));
}

interface Words {
  width: number;
  /** Colour of the ground the words sit on. */
  on?: Ink;
  align?: "left" | "center";
  /** Title size at k = 1, in hundredths of the short side. */
  title?: number;
  items?: boolean;
  eyebrow?: boolean;
}

/** Eyebrow, title, text, list and action, sized for a column `width` px wide. */
function words(ctx: Context, o: Words): NodeSpec[] {
  const { g, content, drop } = ctx;
  const { s, u } = g;
  const on = o.on ?? "bg";
  const align = o.align ?? "left";
  // The short side of a wide canvas is small next to what is read on it.
  const boost = g.W >= g.H * 1.5 && g.W < g.H * 3 ? 1.2 : 1;
  const size = (hundredths: number) => Math.max(6, r(u * hundredths * ctx.k * boost * 10) / 10);
  const ink = s.readable(on, "text");
  const soft = s.readable(on, "muted");
  const out: NodeSpec[] = [];
  if (content.eyebrow?.trim() && !drop.eyebrow && o.eyebrow !== false) {
    out.push(
      s.text(content.eyebrow, {
        size: size(2.8),
        weight: 700,
        ink: s.readable(on, "accent"),
        upper: true,
        ls: 0.08,
        align,
        style: BREAK,
      }),
    );
  }
  const title = content.title?.trim();
  if (title) {
    const ideal = size((o.title ?? 11) * (title.length > 48 ? 0.66 : title.length > 24 ? 0.82 : 1));
    // The longest word sets the ceiling; a word too long even for small type breaks instead.
    const face = { family: s.theme.fonts.display.family, weight: 700, tracking: -0.02 };
    const widthOf = (text: string) =>
      textWidth(text, {
        ...face,
        size: 100,
        lineHeight: 1,
        upper: false,
        nowrap: true,
        breaks: false,
      });
    const longest = Math.max(...title.split(/\s+/).map(widthOf));
    // A short title in a narrow column would otherwise stand one word to a line.
    const inThree = Math.max(size(6), Math.floor((o.width * 220) / widthOf(title)));
    const fitted = Math.max(
      Math.min(ideal, size(5)),
      Math.min(inThree, Math.floor((o.width * 96) / longest)),
    );
    const style = { size: Math.min(ideal, fitted), ink, align, lh: 1.05, style: BREAK };
    out.push(
      title.length <= 500 ? s.heading(title, 1, { ls: -0.02, ...style }) : s.text(title, style),
    );
  }
  if (content.text?.trim() && !drop.text) {
    out.push(s.text(content.text, { size: size(3.1), ink: soft, align, lh: 1.45, style: BREAK }));
  }
  const items = (content.items ?? []).filter((i) => i.trim()).slice(0, ctx.shown);
  if (o.items !== false && items.length) {
    const entries = items.map((item) =>
      s.text(item, { size: size(2.9), ink, align, lh: 1.35, style: BREAK }),
    );
    // A long list in a wide column reads better, and fits better, in two.
    out.push(
      items.length > 8 && o.width > u * 60
        ? s.grid("List", 2, r(u * 1.4 * ctx.k), entries, { width: "100%" })
        : s.col("List", r(u * 1.2 * ctx.k), entries, { width: "100%" }),
    );
  }
  if (content.action?.trim() && !drop.action) {
    const px = size(2.9);
    const fill: Ink = on === "accent" ? "bg" : "accent";
    out.push(
      content.action.length <= 32
        ? s.button(content.action, {
            fill,
            ink: s.readable(fill, on === "accent" ? "text" : "onAccent"),
            size: px,
            height: r(px * 2.6),
            padX: r(px * 1.4),
          })
        : s.text(content.action, { size: px, weight: 700, ink, align, style: BREAK }),
    );
  }
  return out;
}

const gap = (ctx: Context, hundredths = 2.4) => r(ctx.g.u * hundredths * Math.max(0.6, ctx.k));
const landscape = (w: number, h: number) => w / h > 1.15;
const strip = (w: number, h: number) => w / h > 2.6 || h / w > 2.6;
const regular = (w: number, h: number) => !strip(w, h);
const listed = (c: Content) => (c.items ?? []).filter((i) => i.trim()).length;
/** Compositions that give the picture the room a long list would need. */
const short = (c: Content) => listed(c) <= 8;
const only = (ctx: Context, content: Content): Context => ({ ...ctx, content });

const recipe = (
  id: string,
  name: string,
  suits: Recipe["suits"],
  build: Recipe["build"],
): Recipe => ({ id, name, suits, build });

export const GRAPHIC_RECIPES: readonly Recipe[] = [
  recipe("centred", "Centred", regular, (ctx) => {
    const { W, H, u, stack } = ctx.g;
    const m = u * 8;
    const art = Math.min(W, H) * 0.24;
    const top = listed(ctx.content) > 4 && !ctx.pictures.length ? m : m + art;
    return [
      ...(top > m ? [picture(ctx, { x: W * 0.2, y: m, w: W * 0.6, h: art }, u * 2)] : []),
      stack(
        { x: m, y: top, w: W - 2 * m, h: H - top - m },
        words(ctx, { width: W - 2 * m, align: "center" }),
        { justify: "center", align: "center", gap: gap(ctx) },
      ),
    ];
  }),
  recipe(
    "picture-top",
    "Picture on top",
    (w, h, c) => regular(w, h) && short(c),
    (ctx) => {
      const { W, H, u, stack, block } = ctx.g;
      const m = u * 7;
      const split = H * (landscape(W, H) ? 0.42 : 0.5);
      return [
        block("surface", { x: 0, y: 0, w: W, h: split }),
        picture(ctx, { x: 0, y: 0, w: W, h: split }, 0, u * 4),
        stack(
          { x: m, y: split + u * 4, w: W - 2 * m, h: H - split - u * 4 - m },
          words(ctx, { width: W - 2 * m, title: 9 }),
          { gap: gap(ctx), justify: "center" },
        ),
      ];
    },
  ),
  recipe(
    "words-top",
    "Words on top",
    (w, h, c) => regular(w, h) && h >= w * 0.9 && short(c),
    (ctx) => {
      const { W, H, u, stack } = ctx.g;
      const m = u * 7;
      const split = H * 0.62;
      return [
        stack({ x: m, y: m, w: W - 2 * m, h: split - m }, words(ctx, { width: W - 2 * m }), {
          gap: gap(ctx),
        }),
        picture(ctx, { x: m, y: split + u * 3, w: W - 2 * m, h: H - split - u * 3 - m }, u * 2),
      ];
    },
  ),
  recipe(
    "split",
    "Side by side",
    (w, h) => w / h >= 0.9 && regular(w, h),
    (ctx) => {
      const { W, H, u, stack, block } = ctx.g;
      const m = u * 7;
      const half = W * 0.5;
      return [
        block("surface", { x: half, y: 0, w: W - half, h: H }),
        picture(ctx, { x: half, y: 0, w: W - half, h: H }, 0, u * 6),
        stack(
          { x: m, y: m, w: half - 2 * m, h: H - 2 * m },
          words(ctx, { width: half - 2 * m, title: 9 }),
          { justify: "center", gap: gap(ctx) },
        ),
      ];
    },
  ),
  recipe(
    "card",
    "Card over colour",
    (w, h, c) => regular(w, h) && short(c),
    (ctx) => {
      const { W, H, u, stack, block } = ctx.g;
      const m = u * 5;
      const inner = u * 5;
      const wide = landscape(W, H);
      const w = wide ? W * 0.52 : W - 2 * m;
      const h = wide ? H - 2 * m : H * 0.6;
      const y = H - m - h;
      const top: Rect = wide ? { x: m + w, y: 0, w: W - m - w, h: H } : { x: 0, y: 0, w: W, h: y };
      return [
        block("accent", { x: 0, y: 0, w: W, h: H }),
        // A drawing needs its own light ground on the accent; a photograph brings its own.
        ...(photos(ctx)
          ? []
          : [
              block(
                "bg",
                {
                  x: top.x + (top.w - Math.min(top.w, top.h) * 0.82) / 2,
                  y: top.y + (top.h - Math.min(top.w, top.h) * 0.82) / 2,
                  w: Math.min(top.w, top.h) * 0.82,
                  h: Math.min(top.w, top.h) * 0.82,
                },
                Math.min(top.w, top.h) / 2,
              ),
            ]),
        picture(ctx, top, 0, Math.min(top.w, top.h) * 0.2),
        block("surface", { x: m, y, w, h }, u * 2.5),
        stack(
          { x: m + inner, y: y + inner, w: w - 2 * inner, h: h - 2 * inner },
          words(ctx, { width: w - 2 * inner, on: "surface", title: 8 }),
          { justify: "center", gap: gap(ctx, 2) },
        ),
      ];
    },
  ),
  recipe("poster", "Big type", regular, (ctx) => {
    const { W, H, u, stack, rule, s } = ctx.g;
    const m = u * 7;
    const head = words(only(ctx, { title: ctx.content.title }), { width: W - 2 * m, title: 17 });
    const rest = words(only(ctx, { ...ctx.content, title: "" }), { width: W - 2 * m });
    return [
      stack(
        { x: m, y: m, w: W - 2 * m, h: H - 2 * m },
        [
          ...head,
          rule(u * 14, u * 1.2),
          s.col("Details", gap(ctx, 2), rest, { width: "100%", alignItems: "flex-start" }),
        ],
        { justify: "space-between" },
      ),
    ];
  }),
  recipe("rail", "Colour rail", regular, (ctx) => {
    const { W, H, u, stack, block } = ctx.g;
    const rail = W * (landscape(W, H) ? 0.28 : 0.18);
    const m = u * 7;
    const art = rail * 0.76;
    const at: Rect = { x: (rail - art) / 2, y: H - art - (rail - art) / 2, w: art, h: art };
    return [
      block("accent", { x: 0, y: 0, w: rail, h: H }),
      // A narrow rail is stronger left plain.
      ...(landscape(W, H) || ctx.pictures.length
        ? [block("bg", at, art / 2), picture(ctx, at, art / 2, art * 0.16)]
        : []),
      stack(
        { x: rail + m, y: m, w: W - rail - 2 * m, h: H - 2 * m },
        words(ctx, { width: W - rail - 2 * m, title: 10 }),
        { justify: "center", gap: gap(ctx) },
      ),
    ];
  }),
  recipe("colour", "Solid colour", regular, (ctx) => {
    const { W, H, u, stack, block } = ctx.g;
    const m = u * 8;
    const art = Math.min(W, H) * 0.34;
    return [
      block("accent", { x: 0, y: 0, w: W, h: H }),
      block("bg", { x: W - art * 0.72, y: -art * 0.28, w: art, h: art }, art / 2),
      stack(
        { x: m, y: art * 0.72 + u * 3, w: W - 2 * m, h: H - art * 0.72 - u * 3 - m },
        words(ctx, { width: W - 2 * m, on: "accent", title: 13 }),
        { justify: "flex-end", gap: gap(ctx) },
      ),
    ];
  }),
  recipe("frame", "Framed", regular, (ctx) => {
    const { W, H, u, stack, s, place } = ctx.g;
    const m = u * 4;
    const inner = u * 10;
    return [
      s.box("Border", {
        ...place({ x: m, y: m, w: W - 2 * m, h: H - 2 * m }),
        borderWidth: Math.max(1, r(u * 0.4)),
        borderStyle: "solid",
        borderColor: token("text"),
      }),
      stack(
        { x: inner, y: inner, w: W - 2 * inner, h: H - 2 * inner },
        words(ctx, { width: W - 2 * inner, align: "center", title: 11 }),
        { justify: "center", align: "center", gap: gap(ctx, 3) },
      ),
    ];
  }),
  recipe(
    "columns",
    "Two columns",
    (w, h, c) => regular(w, h) && w / h >= 0.8 && Boolean(c.text || listed(c)),
    (ctx) => {
      const { W, H, u, stack, block } = ctx.g;
      const m = u * 6;
      const col = (W - 3 * m) / 2;
      const { eyebrow, title, text, items, action } = ctx.content;
      return [
        block("accent", { x: m, y: m, w: W - 2 * m, h: Math.max(2, u * 0.7) }),
        stack(
          { x: m, y: m + u * 5, w: col, h: H - 2 * m - u * 5 },
          words(only(ctx, { eyebrow, title }), { width: col, title: 12 }),
          { gap: gap(ctx) },
        ),
        stack(
          { x: 2 * m + col, y: m + u * 5, w: col, h: H - 2 * m - u * 5 },
          words(only(ctx, { text, items, action }), { width: col }),
          { justify: "flex-end", gap: gap(ctx) },
        ),
      ];
    },
  ),
  recipe(
    "cards",
    "Card grid",
    (w, h, c) => regular(w, h) && listed(c) >= 2 && listed(c) <= 9,
    (ctx) => {
      const { W, H, u, stack, s } = ctx.g;
      const m = u * 6;
      const columns = landscape(W, H) ? 3 : 2;
      const items = (ctx.content.items ?? []).filter((i) => i.trim()).slice(0, ctx.shown);
      const size = Math.max(6, u * 2.7 * ctx.k);
      const { eyebrow, title, text, action } = ctx.content;
      const pad = r(u * 2.2);
      return [
        stack(
          { x: m, y: m, w: W - 2 * m, h: H - 2 * m },
          [
            ...words(only(ctx, { eyebrow, title, text }), { width: W - 2 * m, title: 8 }),
            s.grid(
              "Cards",
              Math.min(columns, items.length || 1),
              gap(ctx, 2),
              items.map((item, i) =>
                s.card(
                  `Card ${i + 1}`,
                  [
                    s.text(String(i + 1).padStart(2, "0"), {
                      size,
                      weight: 700,
                      ink: s.readable("surface", "accent"),
                    }),
                    s.text(item, { size, ink: s.readable("surface", "text"), style: BREAK }),
                  ],
                  { paddingTop: pad, paddingBottom: pad, paddingLeft: pad, paddingRight: pad },
                  r(u),
                ),
              ),
              { width: "100%" },
            ),
            ...words(only(ctx, { action }), { width: W - 2 * m }),
          ],
          { justify: "center", gap: gap(ctx) },
        ),
      ];
    },
  ),
  recipe(
    "banner",
    "Banner",
    (w, h) => w / h > 1.6,
    (ctx) => {
      const { W, H, u, stack, block } = ctx.g;
      const m = u * 8;
      const art = Math.min(H * 1.1, W * 0.3);
      const content = strip(W, H)
        ? { title: ctx.content.title, action: ctx.content.action }
        : ctx.content;
      return [
        block("surface", { x: W - art, y: 0, w: art, h: H }),
        picture(ctx, { x: W - art, y: 0, w: art, h: H }, 0, u * 8),
        stack(
          { x: m, y: m, w: W - art - 2 * m, h: H - 2 * m },
          words(only(ctx, content), { width: W - art - 2 * m, title: strip(W, H) ? 30 : 14 }),
          { justify: "center", gap: gap(ctx, 3) },
        ),
      ];
    },
  ),
  recipe(
    "tower",
    "Tower",
    (w, h) => h / w > 1.6,
    (ctx) => {
      const { W, H, u, stack } = ctx.g;
      const m = u * 8;
      const art = H * 0.3;
      return [
        picture(ctx, { x: 0, y: 0, w: W, h: art }, 0, u * 8),
        stack(
          { x: m, y: art + m, w: W - 2 * m, h: H - art - 2 * m },
          words(ctx, { width: W - 2 * m, align: "center", title: 16 }),
          { justify: "center", align: "center", gap: gap(ctx, 4) },
        ),
      ];
    },
  ),
  recipe("strip-type", "Type only", strip, (ctx) => {
    const { W, H, u, stack, block, strip: across } = ctx.g;
    const m = u * 8;
    const { title, action } = ctx.content;
    const wide = W > H;
    const parts = words(only(ctx, { title, action }), {
      width: wide ? (W - 3 * m) * 0.68 : W - 2 * m,
      on: "accent",
      title: 34,
      align: wide ? "left" : "center",
    });
    const f = { x: m, y: m, w: W - 2 * m, h: H - 2 * m };
    return [
      block("accent", { x: 0, y: 0, w: W, h: H }),
      // Across a wide strip the words and the button stand side by side.
      wide
        ? across(f, parts, { justify: "space-between", gap: m })
        : stack(f, parts, { justify: "center", align: "center", gap: gap(ctx, 4) }),
    ];
  }),
];

// ── app screens ───────────────────────────────────────────────────────────────

/** Screens read in one column on a phone and keep that column centred on wider devices. */
function column(ctx: Context): { x: number; w: number } {
  const { W } = ctx.g;
  const w = Math.min(W - 2 * Math.min(W * 0.06, 32), 640);
  return { x: (W - w) / 2, w };
}

/** Type on screens follows the device, not the canvas: a phone body is 15 px at any size. */
const screen = (ctx: Context): Context => ({
  ...ctx,
  g: { ...ctx.g, u: Math.min(ctx.g.W, ctx.g.H, 420) / 100 },
});

const rows = (ctx: Context, width: number, icon: string, card: boolean): NodeSpec[] => {
  const { s, u } = ctx.g;
  const items = (ctx.content.items ?? []).filter((i) => i.trim()).slice(0, ctx.shown);
  const size = Math.max(11, u * 3.8 * ctx.k);
  const badge = r(size * 2.4);
  return items.map((item, i) =>
    s.row(
      `Row ${i + 1}`,
      12,
      [
        s.badge(icon, badge, card ? "bg" : "surface"),
        s.text(item, {
          size,
          ink: s.readable(card ? "surface" : "bg", "text"),
          style: { ...BREAK, width: r(width - badge - (card ? 36 : 12)) },
        }),
      ],
      card
        ? {
            width: "100%",
            backgroundColor: token("surface"),
            borderRadius: s.theme.radius,
            paddingTop: 12,
            paddingBottom: 12,
            paddingLeft: 12,
            paddingRight: 12,
          }
        : { width: "100%" },
    ),
  );
};

/** The words of a screen without its list and button. */
const plain = (ctx: Context, width: number, o: Partial<Words> = {}) => {
  const { eyebrow, title, text } = ctx.content;
  return words(only(ctx, { eyebrow, title, text }), { width, title: 7.5, ...o });
};

const action = (ctx: Context, width: number): NodeSpec[] => {
  const label = ctx.content.action?.trim();
  if (!label || ctx.drop.action) return [];
  if (label.length > 32) return words(only(ctx, { action: label }), { width });
  return [ctx.g.s.button(label, { style: { width: "100%" } })];
};

const appScreen = (
  id: string,
  name: string,
  build: (ctx: Context, col: { x: number; w: number }) => NodeSpec[],
  suits: Recipe["suits"] = () => true,
): Recipe => recipe(id, name, suits, (ctx) => build(screen(ctx), column(ctx)));

export const UI_RECIPES: readonly Recipe[] = [
  appScreen("feature", "Picture and details", (ctx, { x, w }) => {
    const { H, stack, block } = ctx.g;
    const art = H * 0.32;
    return [
      block("surface", { x, y: 56, w, h: art }, 20),
      picture(ctx, { x, y: 56, w, h: art }, 20, 20),
      stack(
        { x, y: 56 + art + 24, w, h: H - art - 56 - 48 },
        [...plain(ctx, w), ...rows(ctx, w, "check", false), ...action(ctx, w)],
        { gap: 14 },
      ),
    ];
  }),
  appScreen("list", "List", (ctx, { x, w }) => {
    const { H, stack } = ctx.g;
    return [
      stack(
        { x, y: 64, w, h: H - 64 - 96 },
        [...plain(ctx, w), ...rows(ctx, w, "chevron-right", true)],
        { gap: 10 },
      ),
      stack({ x, y: H - 76, w, h: 56 }, action(ctx, w), { gap: 0 }),
    ];
  }),
  appScreen("welcome", "Welcome", (ctx, { x, w }) => {
    const { H, stack } = ctx.g;
    const art = Math.min(w * 0.8, H * 0.3);
    return [
      picture(ctx, { x: x + (w - art) / 2, y: H * 0.1, w: art, h: art }, 24),
      stack(
        { x, y: H * 0.1 + art + 24, w, h: H * 0.9 - art - 48 },
        [...plain(ctx, w, { align: "center" }), ...rows(ctx, w, "check", false), ...action(ctx, w)],
        { justify: "flex-end", align: "center", gap: 14 },
      ),
    ];
  }),
  appScreen("header", "Colour header", (ctx, { x, w }) => {
    const { W, H, stack, block } = ctx.g;
    const head = H * 0.3;
    const { eyebrow, title, text } = ctx.content;
    return [
      block("accent", { x: 0, y: 0, w: W, h: head }),
      stack(
        { x, y: 48, w, h: head - 68 },
        words(only(ctx, { eyebrow, title }), { width: w, on: "accent", title: 7.5 }),
        { justify: "flex-end", gap: 8 },
      ),
      stack(
        { x, y: head + 20, w, h: H - head - 116 },
        [...words(only(ctx, { text }), { width: w }), ...rows(ctx, w, "arrow-right", true)],
        { gap: 10 },
      ),
      stack({ x, y: H - 76, w, h: 56 }, action(ctx, w), { gap: 0 }),
    ];
  }),
  appScreen(
    "tiles",
    "Tiles",
    (ctx, { x, w }) => {
      const { H, stack, s } = ctx.g;
      const items = (ctx.content.items ?? []).filter((i) => i.trim()).slice(0, ctx.shown);
      const size = Math.max(11, ctx.g.u * 3.6 * ctx.k);
      const icons = ["star", "zap", "heart", "compass"];
      return [
        stack(
          { x, y: 64, w, h: H - 64 - 96 },
          [
            ...plain(ctx, w),
            s.grid(
              "Tiles",
              2,
              12,
              items.map((item, i) =>
                s.card(
                  `Tile ${i + 1}`,
                  [
                    s.icon(icons[i % icons.length]!, 22, s.readable("surface", "accent")),
                    s.text(item, { size, ink: s.readable("surface", "text"), style: BREAK }),
                  ],
                  // An odd one out takes the whole row.
                  i === items.length - 1 && items.length % 2 ? { gridColumnSpan: 2 } : {},
                ),
              ),
              { width: "100%" },
            ),
          ],
          { gap: 16 },
        ),
        stack({ x, y: H - 76, w, h: 56 }, action(ctx, w), { gap: 0 }),
      ];
    },
    (_w, _h, c) => listed(c) >= 2,
  ),
  appScreen("focus", "Action at the foot", (ctx, { x, w }) => {
    const { H, stack, block } = ctx.g;
    const art = H * 0.28;
    return [
      block("surface", { x, y: 56, w, h: H - 56 - 96 }, 24),
      picture(ctx, { x: x + 20, y: 76, w: w - 40, h: art }, 16),
      stack(
        { x: x + 20, y: 76 + art + 16, w: w - 40, h: H - art - 76 - 16 - 116 },
        [...plain(ctx, w - 40, { on: "surface" }), ...rows(ctx, w - 40, "check", false)],
        { justify: "center", gap: 12 },
      ),
      stack({ x, y: H - 76, w, h: 56 }, action(ctx, w), { gap: 0 }),
    ];
  }),
];
