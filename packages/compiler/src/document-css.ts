import type { RuneDocument, RuneNode, StyleProps, VisualDNA } from "@rune/document";
import { compileStyleProps, type StyleContext } from "./style-css.ts";
import { compileTokens } from "./tokens-css.ts";

export interface CompileOptions {
  assetUrl?: ((assetId: string) => string | undefined) | undefined;
  /**
   * Reserved for future canvas/export differences. v0 output is byte-identical in both modes.
   */
  mode: "canvas" | "export";
}

export interface NodeCssContext extends StyleContext {
  breakpoints: { tablet: number; mobile: number };
}

export const nodeClass = (id: string): string => `r-${id}`;

const PRELUDE = [
  "*,*::before,*::after{box-sizing:border-box}",
  "html{height:100%}",
  "body,h1,h2,h3,h4,h5,h6,p,figure,blockquote,ul,ol{margin:0}",
  "body{min-height:100%}",
  "img{max-width:100%;display:block}",
  "button,a{font:inherit;color:inherit}",
  // Static transitions are decoration: switch them all off for users who ask for reduced motion.
  "@media (prefers-reduced-motion:reduce){*,*::before,*::after{transition:none !important}}",
].join("\n");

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

export interface NodeCssParts {
  base: string | null;
  hover: string | null;
  tablet: string | null;
  mobile: string | null;
}

/** Rules for one node, split by target so a page can group media queries. */
export function compileNodeParts(node: RuneNode, ctx: StyleContext): NodeCssParts {
  const sel = `.${nodeClass(node.id)}`;
  const set = node.style;
  // NOTE: node.motion is intentionally NOT compiled in v0 (Phase 6).
  const base: string[] = [];
  if (node.type === "root") base.push("min-height:100%");
  // Buttons with an href render as <a>; never inherit link underlines (user styles still win).
  if (node.type === "button") base.push("text-decoration:none");
  base.push(...compileStyleProps(set?.base ?? {}, ctx));
  // A hidden node stays hidden at every size and state: drop `display` from the overrides
  // instead of relying on `!important`.
  const overrides = (props: StyleProps | undefined) => {
    const decls = compileStyleProps(props ?? {}, ctx);
    return node.hidden ? decls.filter((d) => !d.startsWith("display:")) : decls;
  };
  if (node.hidden) base.push("display:none");
  return {
    base: block(sel, base),
    hover: block(`${sel}:hover`, overrides(set?.hover)),
    tablet: block(sel, overrides(set?.tablet)),
    mobile: block(sel, overrides(set?.mobile)),
  };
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

/** Full stylesheet for one page: tokens, reset, then node rules (mobile last so it wins). */
export function compilePageCss(doc: RuneDocument, pageId: string, options: CompileOptions): string {
  const page = doc.pages[pageId];
  if (!page) throw new Error(`Unknown page: ${pageId}`);
  const ctx: StyleContext = { assetUrl: options.assetUrl };
  const base: string[] = [];
  const hover: string[] = [];
  const tablet: string[] = [];
  const mobile: string[] = [];
  const seen = new Set<string>();
  const visit = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    const node = doc.nodes[id];
    if (!node) return;
    const p = compileNodeParts(node, ctx);
    if (p.base) base.push(p.base);
    if (p.hover) hover.push(p.hover);
    if (p.tablet) tablet.push(p.tablet);
    if (p.mobile) mobile.push(p.mobile);
    for (const child of node.children) visit(child);
    // All instances of a component share its rules, so they are emitted once per page.
    if (node.type === "instance") {
      const component = doc.components?.[node.props.componentId];
      if (component) visit(component.rootId);
    }
  };
  visit(page.rootId);

  const { tablet: tabletPx, mobile: mobilePx } = doc.settings.breakpoints;
  const sections = [
    compileTokens(doc.dna),
    PRELUDE,
    bodyDefaults(doc.dna),
    ...base,
    ...hover,
    ...media(tabletPx, tablet),
    ...media(mobilePx, mobile),
  ];
  return `${sections.filter((s): s is string => s !== null && s !== "").join("\n")}\n`;
}
