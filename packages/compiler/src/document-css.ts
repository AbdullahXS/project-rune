import {
  type RuneDocument,
  type RuneNode,
  STYLE_STATES,
  type StyleProps,
  type StyleState,
  type VisualDNA,
} from "@rune/document";
import { type Band, SCREEN_SIZES } from "./editorial/around.ts";
import { composeDocument } from "./editorial/compose.ts";
import { classOf, EDITORIAL_PRELUDE, madeOf, nodeClass } from "./editorial/made.ts";
import { fontFaceCss } from "./fonts.ts";
import { FORM_PRELUDE } from "./form.ts";
import {
  hasScreenMoves,
  isInteractive,
  LIVE_CSS,
  overlayCss,
  PAGE_MOVES_CSS,
} from "./interactive/live.ts";
import { staysCss } from "./interactive/stays.ts";
import { modeDeclarations, siteModesCss } from "./modes-css.ts";
import { compileMotion } from "./motion.ts";
import { pictureBox, pictureFit, pictureGeometry, pictureRules, pictureShape } from "./picture.ts";
import { compileStyleProps, type StyleContext } from "./style-css.ts";
import { bandCount, TEXT_PRELUDE } from "./text.ts";
import { compileTokens } from "./tokens-css.ts";

const isForm = (node: RuneNode | undefined) => node?.type === "frame" && Boolean(node.props.form);

export interface CompileOptions {
  assetUrl?: ((assetId: string) => string | undefined) | undefined;
  /**
   * Both modes share every rule. They differ only in motion: the canvas has no scripts, so it
   * gets hover effects only (see `compileMotion`).
   */
  mode: "canvas" | "export";
  /** Set to false to leave all motion out. */
  motion?: boolean | undefined;
}

export interface NodeCssContext extends StyleContext {
  breakpoints: { tablet: number; mobile: number };
}

export { nodeClass };

const PRELUDE = [
  "*,*::before,*::after{box-sizing:border-box}",
  "html{height:100%}",
  "body,h1,h2,h3,h4,h5,h6,p,figure,blockquote,ul,ol{margin:0}",
  "body{min-height:100%}",
  "img{max-width:100%;height:auto;display:block}",
  // Vector and icon wrappers. Single-class specificity, so node styles below win.
  ".rv{display:block;line-height:0}",
  ".rv>svg{display:block;width:100%;height:100%}",
  ".ri{width:24px;height:24px}",
  // Icon beside a button's label; it scales with the text and takes its colour.
  ".rb{display:inline-block;width:1.2em;height:1.2em;vertical-align:-.25em;line-height:0}",
  ".rb-start{margin-inline-end:.5em}",
  ".rb-end{margin-inline-start:.5em}",
  "button,a{font:inherit;color:inherit}",
  ...TEXT_PRELUDE,
  // Static transitions are decoration: switch them all off for users who ask for reduced motion.
  "@media (prefers-reduced-motion:reduce){*,*::before,*::after{transition:none !important}}",
].join("\n");

/** Like a picture; it fills its place also where its shape is not the picture's. */
const FILM_CSS = "video{max-width:100%;height:auto;display:block;object-fit:cover}";
const plays = (node: RuneNode | undefined) =>
  node?.type === "image" && node.props.film !== undefined;

const block = (selector: string, decls: string[]): string | null =>
  decls.length === 0 ? null : `${selector}{${decls.join(";")};}`;

function bodyDefaults(dna: VisualDNA): string | null {
  const colors = Object.entries(dna.color).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const byRole = (role: string) => colors.find(([, c]) => c.role === role)?.[0];
  const bg = byRole("bg") ?? colors[0]?.[0];
  const text = byRole("text");
  const decls: string[] = [];
  if (bg) decls.push(`background:var(--color-${bg})`);
  if (text) decls.push(`color:var(--color-${text})`);
  if (Object.hasOwn(dna.text, "body")) decls.push("font-family:var(--text-body-font)");
  return block("body", decls);
}

/** An overlay's ground and text, until its page has its own. */
function overlayDefaults(dna: VisualDNA): string {
  const body = bodyDefaults(dna) ?? "";
  const own = (name: string) => new RegExp(`(?:\\{|;)${name}:([^;]+);`).exec(body)?.[1];
  return `.ov{--ov-bg:${own("background") ?? "#fff"};--ov-ink:${own("color") ?? "#000"};}`;
}

/** A preview looks the same on every device. */
const withoutSystemModes = (doc: RuneDocument): RuneDocument => ({
  ...doc,
  modeGroups: Object.fromEntries(
    Object.entries(doc.modeGroups ?? {}).map(([id, { whenDark: _, ...group }]) => [id, group]),
  ),
});

const OFF = ':disabled,[aria-disabled="true"]';

/** Rules for hover, keyboard focus, pressed and disabled, in the order they win. */
function stateRules(
  sel: string,
  set: RuneNode["style"] | undefined,
  overrides: (props: StyleProps | undefined) => string[],
): string | null {
  // With a look of its own, a disabled element no longer answers to the pointer.
  const live = set?.disabled ? `:not(${OFF})` : "";
  const selectors: Record<StyleState, string> = {
    hover: `${sel}:hover${live}`,
    focus: `${sel}:focus-visible${live}`,
    pressed: `${sel}:active${live}`,
    disabled: `${sel}:is(${OFF})`,
  };
  const rules = STYLE_STATES.flatMap((state) => {
    const props = set?.[state];
    const decls = overrides(props);
    // A drawn ring replaces the browser's, but must stay visible in high contrast modes.
    if (state === "focus" && Array.isArray(props?.boxShadow)) {
      decls.push("outline:2px solid transparent");
    }
    return block(selectors[state], decls) ?? [];
  });
  return rules.length > 0 ? rules.join("\n") : null;
}

export interface NodeCssParts {
  base: string | null;
  /** Every state, hover included. */
  hover: string | null;
  tablet: string | null;
  mobile: string | null;
}

/** Sizes and the space inside, which a drawing cannot take over from its box. */
const SIZING = /^(?:(?:min|max)?(?:width|height)$|padding|border(?:Top|Right|Bottom|Left)?Width$)/i;

/**
 * A shape of a set width that may get narrower with its place. In a group that is as wide as its
 * content, a browser lets only a picture do that: so the drawing gets the width, and the box
 * goes around it.
 */
function shrinks({ type, style }: RuneNode): boolean {
  if (type !== "vector" && type !== "icon") return false;
  const { base = {}, ...others } = style ?? {};
  const sizes = Object.entries(base).filter(([key, v]) => SIZING.test(key) && v !== undefined);
  return (
    typeof base.width === "number" &&
    base.maxWidth === "100%" &&
    sizes.length === 2 &&
    !Object.values(others).some((props) => Object.keys(props ?? {}).some((k) => SIZING.test(k)))
  );
}

/** Rules for one node, split by target so a page can group media queries. */
export function compileNodeParts(node: RuneNode, ctx: StyleContext): NodeCssParts {
  const sel = `.${classOf(node)}`;
  const set = node.style;
  // node.motion is compiled separately (motion.ts).
  const base: string[] = node.modes ? (ctx.modes?.(node) ?? []) : [];
  if (node.type === "root") base.push("min-height:100%");
  // Buttons with an href render as <a>, which has neither the shape nor the centred label that
  // browsers give a <button>. It may become one in an instance (user styles still win).
  // The middle needs `align-content` on a plain block: Chrome 123, Firefox 125, Safari 17.4.
  // An older browser puts the label at the top.
  if (node.type === "button") {
    base.push(
      "text-decoration:none",
      "display:inline-block",
      "align-content:center",
      "text-align:center",
    );
  }
  const size = node.type === "image" && node.props.assetId && ctx.assetSize?.(node.props.assetId);
  const picture = node.type === "image" && size ? pictureGeometry(node.props, size) : null;
  if (picture) base.push(...pictureBox(picture));
  base.push(...compileStyleProps(set?.base ?? {}, ctx));
  if (picture) {
    // As with an `<img>`, a height on its own sets the width by the picture's shape.
    if (set?.base?.height !== undefined && set.base.width === undefined) base.push("width:auto");
    base.push(...pictureFit(set?.base, picture));
  }
  // A hidden node stays hidden at every size and state: drop `display` from the overrides
  // instead of relying on `!important`.
  const overrides = (props: StyleProps | undefined) => {
    const decls = compileStyleProps(props ?? {}, ctx);
    if (picture) decls.push(...pictureFit(props, picture));
    return node.hidden ? decls.filter((d) => !d.startsWith("display:")) : decls;
  };
  if (node.hidden) base.push("display:none");
  const drawing = shrinks(node)
    ? `${sel}>svg{${base.findLast((d) => d.startsWith("width:"))};min-width:100%;max-width:100%;height:auto;}`
    : null;
  if (drawing) base.push("width:fit-content");
  // A stroke outside the box is an outline, which must not take the place of the focus ring.
  const stroked = Object.values(set ?? {}).some((props) => props?.outlineWidth !== undefined);
  const ring = stroked ? `${sel}:focus-visible{outline:revert;outline-offset:revert;}` : null;
  const rules = [
    block(sel, base),
    picture && pictureRules(sel, picture, plays(node)),
    drawing,
    swappedShapes(node, ctx),
    ring,
  ];
  const around = aroundRules(sel, node);
  const at = (size: "tablet" | "mobile") => {
    const own = [block(sel, [...around.sizes[size], ...overrides(set?.[size])]), ...around[size]];
    return own.filter(Boolean).join("\n") || null;
  };
  return {
    base: [...rules, ...around.base].filter(Boolean).join("\n") || null,
    hover: stateRules(sel, set, overrides),
    tablet: at("tablet"),
    mobile: at("mobile"),
  };
}

/**
 * Text that runs around something (ADR-0053). Where a screen size has its own room, the lines set
 * for the large screen are let go, and pairs of floats hold the pictures' places free.
 */
function aroundRules(sel: string, node: RuneNode) {
  const made = madeOf(node);
  const around = made?.around;
  const out = {
    base: [] as string[],
    tablet: [] as string[],
    mobile: [] as string[],
    sizes: { tablet: [] as string[], mobile: [] as string[] },
  };
  if (!around) return out;
  const count = bandCount(around);
  const side = (k: number, width: number, height: number) =>
    `${sel} .rw:nth-child(${k}){width:${width}px;height:${height}px;}`;
  const held = (bands: readonly Band[]) =>
    Array.from({ length: count }, (_, i) => {
      const { left, right, height } = bands[i] ?? { left: 0, right: 0, height: 0 };
      const round = (v: number) => Math.round(v * 100) / 100;
      return [
        side(2 * i + 1, round(left), round(height)),
        side(2 * i + 2, round(right), round(height)),
      ];
    }).flat();
  if (count > 0) {
    out.base.push(
      `${sel} .rw{float:left;clear:left;}`,
      `${sel} .rw:nth-child(2n){float:right;clear:right;}`,
    );
  }
  for (const size of SCREEN_SIZES) {
    const bands = around[size];
    if (!bands) continue;
    if (size !== "base" && made.lines) {
      out[size].push(
        `${sel} .rln{display:inline;white-space:inherit;margin:0 !important;padding:0 !important;word-spacing:inherit !important;}`,
        `${sel} .rln-h::after{content:none;}`,
        `${sel} .rli{margin-left:0 !important;margin-right:0 !important;}`,
        `${sel} .rli[dir]{margin-inline-start:1.5em !important;}`,
      );
    }
    if (size !== "base") out.sizes[size].push(...(made.fixed ?? []).map((key) => `${key}:auto`));
    out[size].push(...held(bands));
  }
  return out;
}

/** Pictures an instance swaps into a cropped or turned frame bring their own shape. */
function swappedShapes(node: RuneNode, ctx: StyleContext): string {
  if (node.type !== "instance") return "";
  return Object.entries(node.props.overrides ?? {})
    .flatMap(([partId, override]) => {
      const part = override.assetId ? ctx.node?.(partId) : undefined;
      const size = override.assetId ? ctx.assetSize?.(override.assetId) : undefined;
      if (part?.type !== "image" || !size) return [];
      const picture = pictureGeometry(part.props, size);
      if (!picture) return [];
      const own = `.${nodeClass(node.id)}`;
      const sel = `.${nodeClass(partId)}`;
      // The part is inside the instance, or is the instance's own element.
      return [`${own} ${sel},${own}${sel}{${pictureShape(picture).join(";")};}`];
    })
    .join("\n");
}

const media = (px: number, rules: string[]): string[] =>
  rules.length === 0 ? [] : [`@media (max-width:${px}px){`, ...rules, "}"];

/** One node's rules, with its own media blocks (for incremental canvas recompiles). */
export function compileNodeCss(node: RuneNode, ctx: NodeCssContext): string {
  const p = compileNodeParts(node, ctx);
  const lines = [
    ...(p.base ? [p.base] : []),
    ...(p.hover ? [p.hover] : []),
    ...media(ctx.breakpoints.tablet, p.tablet ? [p.tablet] : []),
    ...media(ctx.breakpoints.mobile, p.mobile ? [p.mobile] : []),
  ];
  return lines.join("\n");
}

/** Ids of every node a page renders, in document order, component trees expanded once. */
export function pageNodeIds(
  source: RuneDocument,
  pageIds: readonly string[],
  /** Further tree roots, such as components that no page uses. */
  extraRoots: readonly string[] = [],
): string[] {
  const doc = composeDocument(source);
  const out: string[] = [];
  const seen = new Set<string>();
  // Components that instances put in place of a part, by the id of that part.
  const swaps = new Map<string, Set<string>>();
  for (const node of Object.values(doc.nodes)) {
    if (node.type !== "instance") continue;
    for (const [part, { componentId }] of Object.entries(node.props.overrides ?? {})) {
      if (componentId) swaps.set(part, (swaps.get(part) ?? new Set()).add(componentId));
    }
  }
  const componentRoots = (node: Extract<RuneNode, { type: "instance" }>) =>
    [node.props.componentId, ...(swaps.get(node.id) ?? [])].flatMap(
      (componentId) => doc.components?.[componentId]?.rootId ?? [],
    );
  const visit = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    const node = doc.nodes[id];
    if (!node) return;
    for (const child of node.children) visit(child);
    // The component comes before the instance, so the instance's placement styles win.
    if (node.type === "instance") componentRoots(node).forEach(visit);
    out.push(id);
  };
  for (const pageId of pageIds) {
    const page = doc.pages[pageId];
    if (!page) throw new Error(`Unknown page: ${pageId}`);
    visit(page.rootId);
  }
  for (const rootId of extraRoots) visit(rootId);
  // Parents before children, except that an instance follows the component it renders.
  const ordered: string[] = [];
  const emitted = new Set<string>();
  const emit = (id: string) => {
    const node = doc.nodes[id];
    if (!node || emitted.has(id) || !seen.has(id)) return;
    emitted.add(id);
    if (node.type === "instance") componentRoots(node).forEach(emit);
    ordered.push(id);
    for (const child of node.children) emit(child);
  };
  for (const pageId of pageIds) emit(doc.pages[pageId]?.rootId ?? "");
  for (const rootId of extraRoots) emit(rootId);
  return ordered.length === out.length ? ordered : out;
}

/** Component nodes that are hidden by default but shown by at least one instance. */
function unhiddenByOverride(doc: RuneDocument): Set<string> {
  const out = new Set<string>();
  for (const node of Object.values(doc.nodes)) {
    if (node.type !== "instance") continue;
    for (const [id, override] of Object.entries(node.props.overrides ?? {})) {
      if (override.hidden === false) out.add(id);
    }
  }
  return out;
}

/** One stylesheet for one or more pages: tokens, fonts, reset, then node rules (mobile last). */
export function compileStylesheet(
  source: RuneDocument,
  pageIds: readonly string[],
  options: CompileOptions & {
    bodySelector?: (rootId: string) => string;
    /** Hidden nodes that markup may still show, so their class must not hide them. */
    shown?: ReadonlySet<string>;
    /** Component roots to style even when no page uses them. */
    extraRoots?: readonly string[];
    /** Those of the pages that are shown as overlays on the others, not as pages. */
    overlays?: readonly string[];
    /** The pages will answer clicks and the visitor's own settings: a site or a preview. */
    live?: "site" | "preview";
  },
): string {
  const doc = composeDocument(source);
  const ids = pageNodeIds(doc, pageIds, options.extraRoots);
  const ctx: StyleContext = {
    node: (id) => doc.nodes[id],
    modes: (node) => modeDeclarations(doc, node),
    assetUrl: options.assetUrl,
    assetSize: (id) => {
      const asset = doc.assets[id];
      return asset?.kind === "image" ? asset.storage : undefined;
    },
  };
  const unhidden = unhiddenByOverride(doc);
  const base: string[] = [];
  const hover: string[] = [];
  const tablet: string[] = [];
  const mobile: string[] = [];
  const looks = new Set<string>();
  for (const id of ids) {
    let node = doc.nodes[id] as RuneNode;
    const look = classOf(node);
    if (looks.has(look)) continue;
    looks.add(look);
    // The renderer leaves hidden elements out, so this class must not hide the shown ones.
    if (node.hidden && (unhidden.has(id) || options.shown?.has(id)))
      node = { ...node, hidden: false };
    const p = compileNodeParts(node, ctx);
    if (p.base) base.push(p.base);
    if (p.hover) hover.push(p.hover);
    if (p.tablet) tablet.push(p.tablet);
    if (p.mobile) mobile.push(p.mobile);
  }

  const artboards = pageIds.flatMap((pageId) => {
    const page = doc.pages[pageId];
    if (!page?.artboard || options.overlays?.includes(pageId)) return [];
    const { width, height } = page.artboard;
    const selector = options.bodySelector?.(page.rootId) ?? "body";
    return [
      `${selector}{width:${width}px;height:${height}px;min-height:0;overflow:${options.live ? "clip" : "hidden"};position:relative;margin:0 auto;}`,
    ];
  });
  // What the body hides, the window would hide too, and then a tall page could not be scrolled.
  if (options.live && artboards.length > 0) artboards.push("html{overflow:auto;}");

  const motion =
    options.motion === false ? "" : compileMotion(doc, ids, { mode: options.mode }).css;
  const live = options.live !== undefined && isInteractive(doc, pageIds);
  const { tablet: tabletPx, mobile: mobilePx } = doc.settings.breakpoints;
  const sections = [
    compileTokens(doc.dna),
    fontFaceCss(doc, options.assetUrl),
    PRELUDE,
    ...(ids.some((id) => madeOf(doc.nodes[id] as RuneNode)) ? EDITORIAL_PRELUDE : []),
    ...(ids.some((id) => isForm(doc.nodes[id])) ? FORM_PRELUDE : []),
    ids.some((id) => plays(doc.nodes[id])) ? FILM_CSS : "",
    bodyDefaults(doc.dna),
    options.live === undefined
      ? ""
      : siteModesCss(options.live === "site" ? doc : withoutSystemModes(doc)),
    live ? LIVE_CSS : "",
    live ? overlayDefaults(doc.dna) : "",
    options.live === "site" && hasScreenMoves(doc) ? PAGE_MOVES_CSS : "",
    ...base,
    ...artboards,
    ...(live ? overlayCss(doc, options.overlays ?? [], nodeClass) : []),
    ...hover,
    ...media(tabletPx, tablet),
    ...media(mobilePx, mobile),
    ...(options.live ? staysCss(doc, ids, options.overlays ?? [], nodeClass) : []),
    motion,
  ];
  return `${sections.filter((s): s is string => s !== null && s !== "").join("\n")}\n`;
}

/** Full stylesheet for one page, as injected into the canvas. */
export const compilePageCss = (
  doc: RuneDocument,
  pageId: string,
  options: CompileOptions,
): string => compileStylesheet(doc, [pageId], options);
