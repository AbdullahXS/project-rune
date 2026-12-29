import {
  applyOverride,
  backgroundLayersOf,
  checkIntegrity,
  dnaInModes,
  flowOf,
  isTokenRef,
  modesAt,
  type Operation,
  parseTokenPath,
  type RuneDocument,
  type RuneNode,
  STYLE_TARGETS,
  type StyleProps,
  type StyleTarget,
  slotContents,
} from "@rune/document";
import {
  blend,
  colorDistance,
  contrastRatio,
  mapPaintsToTokens,
  parseColor,
  type Rgba,
} from "@rune/graphics";
import { deadEnds, pageAt } from "./exits.ts";
import type { AnalyzeOptions, Finding, LayoutInput, Viewport } from "./types.ts";

interface Visit {
  node: RuneNode;
  pageId: string;
  /** Nearest first. */
  ancestors: RuneNode[];
  /** Part of a component: structural fixes would affect every use. */
  shared: boolean;
}

/** Every visible node of a page as it renders: instances expanded, overrides applied. */
function walk(doc: RuneDocument, pageId: string): Visit[] {
  const out: Visit[] = [];
  /** What an instance changes, and what it puts into the slots of its component. */
  interface Scope {
    overrides: NonNullable<Extract<RuneNode, { type: "instance" }>["props"]["overrides"]>;
    slots: ReadonlyMap<string, readonly string[]>;
    outer: Scope | null;
  }
  const visit = (id: string, ancestors: RuneNode[], scope: Scope | null, depth: number) => {
    const source = doc.nodes[id];
    if (!source || depth > 60) return;
    const node = scope ? applyOverride(source, scope.overrides[id]) : source;
    if (node.hidden) return;
    out.push({ node, pageId, ancestors, shared: scope !== null });
    const next = [node, ...ancestors];
    if (node.type === "instance") {
      const component = doc.components?.[node.props.componentId];
      const slots = slotContents(doc, node);
      const own = { overrides: node.props.overrides ?? {}, slots, outer: scope };
      if (component) visit(component.rootId, next, own, depth + 1);
      return;
    }
    const filled = scope?.slots.get(id);
    for (const child of filled ?? node.children) {
      visit(child, next, filled ? (scope?.outer ?? null) : scope, depth + 1);
    }
  };
  const root = doc.pages[pageId]?.rootId;
  if (root) visit(root, [], null, 0);
  return out;
}

/** Cascade of one node's own styles for a viewport, plus `:hover` when asked. */
function styleAt(node: RuneNode, viewport: Viewport, hover = false): StyleProps {
  const { base, tablet, mobile, hover: over } = node.style;
  return {
    ...base,
    ...(viewport !== "desktop" && tablet),
    ...(viewport === "mobile" && mobile),
    ...(hover && over),
  };
}

/** Which style target supplies `key`, so a fix lands where the problem is. */
function targetOf(
  node: RuneNode,
  key: keyof StyleProps,
  viewport: Viewport,
  hover: boolean,
): StyleTarget {
  if (hover && node.style.hover?.[key] !== undefined) return "hover";
  if (viewport === "mobile" && node.style.mobile?.[key] !== undefined) return "mobile";
  if (viewport !== "desktop" && node.style.tablet?.[key] !== undefined) return "tablet";
  return "base";
}

const HEADING_SIZES = [32, 24, 18.72, 16, 13.28, 10.72];

interface Typography {
  size: number;
  weight: number;
}

function typography(doc: RuneDocument, visit: Visit, viewport: Viewport): Typography {
  const chain = [visit.node, ...visit.ancestors];
  const seen = seenFrom(doc, chain);
  let size: number | undefined;
  let weight: number | undefined;
  for (const [i, node] of chain.entries()) {
    const { dna } = seen[i] ?? doc;
    const s = styleAt(node, viewport);
    const token = s.textStyle ? dna.text[parseTokenPath(s.textStyle.token)?.key ?? ""] : null;
    size ??= s.fontSize ?? token?.size;
    weight ??= s.fontWeight ?? token?.weight;
    // Headings have their own user-agent size and weight, which beats inheritance.
    if (node === visit.node && node.type === "heading") {
      size ??= HEADING_SIZES[node.props.level - 1];
      weight ??= 700;
    }
  }
  return { size: size ?? 16, weight: weight ?? 400 };
}

function textOf(node: RuneNode): string | null {
  switch (node.type) {
    case "heading":
    case "text":
    case "link":
      return node.props.text;
    case "button":
      return node.props.label;
    default:
      return null;
  }
}

function colorOf(doc: RuneDocument, value: unknown): Rgba | null {
  if (typeof value === "string") return parseColor(value);
  if (!isTokenRef(value)) return null;
  const token = doc.dna.color[parseTokenPath(value.token)?.key ?? ""];
  return token ? parseColor(token.value) : null;
}

/** The document as each element of a chain (nearest first) sees it: in the modes in force there. */
function seenFrom(doc: RuneDocument, chain: readonly RuneNode[]): RuneDocument[] {
  if (!doc.modeGroups || !chain.some((n) => n.modes)) return chain.map(() => doc);
  const out: RuneDocument[] = [];
  let seen = doc;
  for (let i = chain.length - 1; i >= 0; i--) {
    if (chain[i]?.modes) seen = { ...doc, dna: dnaInModes(doc, modesAt(chain.slice(i))) };
    out[i] = seen;
  }
  return out;
}

const byRole = (doc: RuneDocument, role: string) =>
  Object.keys(doc.dna.color)
    .sort()
    .find((key) => doc.dna.color[key]?.role === role);

function pageColor(doc: RuneDocument, role: "bg" | "text"): Rgba {
  const keys = Object.keys(doc.dna.color).sort();
  const key = byRole(doc, role) ?? (role === "bg" ? keys[0] : undefined);
  const color = key ? parseColor(doc.dna.color[key]?.value ?? "") : null;
  return color ?? parseColor(role === "bg" ? "#ffffff" : "#000000") ?? { r: 0, g: 0, b: 0, a: 1 };
}

/** The colours that can sit behind a node, or null when an image makes it unknowable. */
function backgrounds(
  doc: RuneDocument,
  visit: Visit,
  viewport: Viewport,
  hover: boolean,
): Rgba[] | null {
  const chain = [visit.node, ...visit.ancestors];
  const seen = seenFrom(doc, chain);
  const resolve = (index: number): Rgba[] | null => {
    const node = chain[index];
    if (!node) return [pageColor(seen.at(-1) ?? doc, "bg")];
    const s = styleAt(node, viewport, hover && index === 0);
    const here = seen[index] ?? doc;
    // From the lowest paint up: what covers completely hides what is below it.
    let layers: Rgba[] | null = null;
    const base = colorOf(here, s.backgroundColor);
    if (base && base.a > 0) layers = [base];
    for (const paint of [...backgroundLayersOf(s)].reverse()) {
      if (paint.hidden) continue;
      if (paint.type === "image") return null;
      const colors =
        paint.type === "gradient"
          ? paint.gradient.stops.flatMap((stop) => colorOf(here, stop.color) ?? [])
          : [colorOf(here, paint.color) ?? []].flat();
      const top = colors.map((c) => ({ ...c, a: c.a * (paint.opacity ?? 1) }));
      if (top.length === 0) continue;
      const under: Rgba[] | null = layers;
      if (top.every((c) => c.a >= 1) && paint.type !== "pattern") layers = top;
      else if (under?.every((c) => c.a >= 1)) {
        const mixed = top.flatMap((c) => under.map((u) => blend(c, u)));
        layers = paint.type === "pattern" ? [...under, ...mixed] : mixed;
      } else layers = [...(under ?? []), ...top];
    }
    if (!layers || layers.length === 0) return resolve(index + 1);
    if (layers.every((c) => c.a >= 1)) return layers;
    const under = resolve(index + 1);
    return under && layers.flatMap((top) => under.map((u) => blend(top, u)));
  };
  return resolve(0);
}

const worst = (text: Rgba, behind: Rgba[]) =>
  Math.min(...behind.map((bg) => contrastRatio(blend(text, bg), bg)));

/** The brand colour closest to the current one that reads well enough on every background. */
function readableToken(
  doc: RuneDocument,
  current: Rgba,
  behind: Rgba[],
  needed: number,
): string | null {
  const hex = (c: Rgba) =>
    `#${[c.r, c.g, c.b].map((n) => Math.round(n).toString(16).padStart(2, "0")).join("")}`;
  let best: { key: string; distance: number } | null = null;
  for (const [key, token] of Object.entries(doc.dna.color)) {
    const color = parseColor(token.value);
    if (!color || color.a < 1 || worst(color, behind) < needed) continue;
    const distance = colorDistance(token.value, hex(current));
    if (!best || distance < best.distance) best = { key, distance };
  }
  return best ? `color.${best.key}` : null;
}

const styleOp = (nodeId: string, target: StyleTarget, set: StyleProps): Operation => ({
  type: "node.updateStyle",
  params: { nodeId, target, set },
});

const label = (node: RuneNode) => {
  const name = node.name ?? textOf(node)?.trim().slice(0, 40);
  const type = node.type === "vector" ? "drawing" : node.type;
  const kind = type.charAt(0).toUpperCase() + type.slice(1);
  return name ? `${kind} "${name}"` : kind;
};

type Report = (finding: Omit<Finding, "id"> & { key?: string }) => void;

/** An icon that carries a button on its own needs 3:1 against what is behind it (WCAG 1.4.11). */
function checkIconContrast(doc: RuneDocument, visit: Visit, report: Report) {
  const { node, pageId } = visit;
  if (node.type !== "button" || !node.props.icon || node.props.label.trim()) return;
  const asset = doc.assets[node.props.icon.assetId];
  const behind = backgrounds(doc, visit, "desktop", false);
  if (asset?.kind !== "vector" || !behind) return;
  const paints = Object.values(asset.nodes).flatMap((shape) =>
    shape.hidden
      ? []
      : [
          ...(shape.fillGradient ? shape.fillGradient.stops.map((s) => s.color) : [shape.fill]),
          shape.stroke,
        ],
  );
  const ratios = paints.flatMap((paint) => {
    const color = paint === "none" ? null : colorOf(doc, paint);
    return color && color.a > 0 ? [worst(color, behind)] : [];
  });
  // The strongest colour of the drawing is what makes the icon recognisable.
  if (ratios.length === 0 || Math.max(...ratios) >= 3) return;
  report({
    key: "icon",
    rule: "contrast",
    severity: "warning",
    nodeId: node.id,
    pageId,
    message: `${label(node)}: the icon contrast is ${Math.max(...ratios).toFixed(1)} to 1, below 3 to 1`,
  });
}

function checkContrast(doc: RuneDocument, visit: Visit, report: Report) {
  const { node, pageId } = visit;
  if (!textOf(node)?.trim()) return;
  const states: [Viewport, boolean][] = [
    ["desktop", false],
    ["tablet", false],
    ["mobile", false],
    ...(node.style.hover ? ([["desktop", true]] as [Viewport, boolean][]) : []),
  ];
  for (const [viewport, hover] of states) {
    const chain = [node, ...visit.ancestors];
    const seen = seenFrom(doc, chain);
    let color: Rgba | null = null;
    for (const [i, n] of chain.entries()) {
      const here = seen[i] ?? doc;
      color = colorOf(here, styleAt(n, viewport, hover && i === 0).color);
      // A mode with another colour for text gives it to everything inside.
      const outside = seen[i + 1] ?? doc;
      if (!color && n.modes && here !== outside) {
        const own = pageColor(here, "text");
        if (JSON.stringify(own) !== JSON.stringify(pageColor(outside, "text"))) color = own;
      }
      if (color) break;
    }
    color ??= pageColor(seen.at(-1) ?? doc, "text");
    const behind = backgrounds(doc, visit, viewport, hover);
    if (!behind) return;
    const { size, weight } = typography(doc, visit, viewport);
    const needed = size >= 24 || (size >= 18.66 && weight >= 700) ? 3 : 4.5;
    const ratio = worst(color, behind);
    if (ratio >= needed - 0.005) continue;
    const token = readableToken(seen[0] ?? doc, color, behind, needed);
    report({
      key: hover ? "hover" : "",
      rule: "contrast",
      severity: ratio < 3 ? "error" : "warning",
      nodeId: node.id,
      pageId,
      message: `${label(node)}: contrast is ${ratio.toFixed(2)}:1${hover ? " on hover" : viewport === "desktop" ? "" : ` on ${viewport}`}; at least ${needed}:1 is needed`,
      ...(token && {
        fix: [styleOp(node.id, targetOf(node, "color", viewport, hover), { color: { token } })],
      }),
    });
  }
}

const COLOR_KEYS = ["color", "backgroundColor", "borderColor"] as const;
const SPACE_KEYS = [
  "gap",
  "rowGap",
  "columnGap",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "marginTop",
  "marginRight",
  "marginBottom",
  "marginLeft",
] as const;
/** OKLab distance below which two colours are the same to the eye. */
const SAME = 0.004;

function checkDrift(doc: RuneDocument, visit: Visit, report: Report) {
  const { node, pageId } = visit;
  const colorFix: Operation[] = [];
  const spaceFix: Operation[] = [];
  let colors = 0;
  let offBrand = 0;
  let spaces = 0;
  for (const target of STYLE_TARGETS) {
    const style = node.style[target];
    if (!style) continue;
    const colorSet: StyleProps = {};
    const spaceSet: StyleProps = {};
    for (const key of COLOR_KEYS) {
      const value = style[key];
      if (typeof value !== "string" || value === "transparent") continue;
      const match = Object.entries(doc.dna.color).find(
        ([, c]) => colorDistance(c.value, value) < SAME,
      );
      if (match) {
        colors++;
        colorSet[key] = { token: `color.${match[0]}` };
      } else offBrand++;
    }
    for (const key of SPACE_KEYS) {
      const value = style[key];
      if (typeof value !== "number" || value === 0) continue;
      const match = Object.entries(doc.dna.space).find(([, px]) => px === value);
      if (match) {
        spaces++;
        spaceSet[key] = { token: `space.${match[0]}` };
      }
    }
    if (Object.keys(colorSet).length) colorFix.push(styleOp(node.id, target, colorSet));
    if (Object.keys(spaceSet).length) spaceFix.push(styleOp(node.id, target, spaceSet));
  }
  if (colors > 0) {
    report({
      rule: "raw-color",
      severity: "info",
      nodeId: node.id,
      pageId,
      message: `${label(node)} repeats ${colors} brand colour(s) as fixed values`,
      fix: colorFix,
    });
  }
  if (offBrand > 0) {
    report({
      key: "off-brand",
      rule: "raw-color",
      severity: "info",
      nodeId: node.id,
      pageId,
      message: `${label(node)} uses ${offBrand} colour value(s) outside the brand palette`,
    });
  }
  if (spaces > 0) {
    report({
      rule: "raw-spacing",
      severity: "info",
      nodeId: node.id,
      pageId,
      message: `${label(node)} has ${spaces} spacing value(s) typed by hand that match the brand spacing`,
      fix: spaceFix,
    });
  }
}

const withoutScroll = ({ scroll: _scroll, ...rest }: NonNullable<RuneNode["motion"]>) => rest;

/** Anchors that exist in a page's markup: page nodes only, as the renderer emits them. */
const anchorsOf = (visits: readonly Visit[]) =>
  visits.flatMap((v) => (!v.shared && v.node.anchor ? [v.node.anchor] : []));

const slugOf = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** The one page node that the anchor obviously names, if exactly one does. */
function namedNode(visits: readonly Visit[], anchor: string): RuneNode | null {
  const wanted = slugOf(anchor);
  if (!wanted) return null;
  const hits = visits.filter(
    (v) =>
      !v.shared &&
      !v.node.anchor &&
      (slugOf(v.node.name ?? "") === wanted ||
        (v.node.type === "heading" && slugOf(v.node.props.text) === wanted)),
  );
  return hits.length === 1 ? (hits[0]?.node ?? null) : null;
}

function checkLink(
  doc: RuneDocument,
  visit: Visit,
  href: string,
  pages: ReadonlyMap<string, Visit[]>,
  report: Report,
) {
  const { node, pageId, shared } = visit;
  const at = { nodeId: node.id, pageId };
  // An interaction does the leading then.
  if (href === "#" && visit.node.interactions) return;
  if (href === "#") {
    report({
      ...at,
      rule: "placeholder-link",
      severity: "warning",
      message: `${label(node)} does not lead anywhere yet`,
    });
    return;
  }
  const isPage = href.startsWith("/");
  if (!isPage && !href.startsWith("#")) return;
  const hash = href.indexOf("#");
  const anchor = hash < 0 ? "" : href.slice(hash + 1);
  let targetId = pageId;
  if (isPage) {
    const target = pageAt(doc, href);
    if (!target) {
      report({
        ...at,
        rule: "broken-link",
        severity: "error",
        message: `${label(node)} links to "${href}" but there is no such page`,
      });
      return;
    }
    targetId = target.id;
  }
  if (!anchor) return;
  const visits = pages.get(targetId) ?? [];
  const anchors = anchorsOf(visits);
  if (anchors.includes(anchor)) return;

  // Repairs, only when there is exactly one candidate. A component's link is left alone.
  const relink = (value: string): Operation[] => [
    { type: "node.updateProps", params: { nodeId: node.id, props: { href: value } } },
  ];
  const prefix = href.slice(0, hash);
  const sameSpelling = anchors.filter((a) => slugOf(a) === slugOf(anchor));
  const elsewhere = [...pages].filter(([, v]) => anchorsOf(v).includes(anchor));
  const named = namedNode(visits, anchor);
  let fix: Operation[] | undefined;
  if (sameSpelling.length === 1) {
    if (!shared) fix = relink(`${prefix}#${sameSpelling[0]}`);
  } else if (!isPage && elsewhere.length === 1) {
    const slug = doc.pages[elsewhere[0]?.[0] ?? ""]?.slug ?? "";
    if (!shared) fix = relink(`/${slug}#${anchor}`);
  } else if (named && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(anchor)) {
    fix = [{ type: "node.setAnchor", params: { nodeId: named.id, anchor } }];
  }
  report({
    ...at,
    rule: "broken-link",
    severity: "warning",
    message: `${label(node)} points to "#${anchor}", which nothing on the target page provides`,
    ...(fix && { fix }),
  });
}

function checkNode(
  doc: RuneDocument,
  visit: Visit,
  layouts: readonly LayoutInput[],
  pages: ReadonlyMap<string, Visit[]>,
  report: Report,
) {
  const { node, pageId, shared } = visit;
  const at = { nodeId: node.id, pageId };

  if (node.type === "image") {
    const asset = node.props.assetId ? doc.assets[node.props.assetId] : undefined;
    if (!node.props.assetId) {
      report({
        ...at,
        rule: "empty-image",
        severity: "warning",
        message: `${label(node)} has no picture`,
      });
    } else if (!node.a11y?.decorative && !node.a11y?.alt?.trim()) {
      report({
        ...at,
        rule: "image-alt",
        severity: "error",
        message: `${label(node)} needs a text alternative, or mark it as decorative`,
      });
    }
    if (asset?.kind === "image") {
      const { bytes } = asset.storage;
      // The pixels that are actually on screen, after cropping and turning.
      const { crop, turn } = node.props;
      const width =
        turn === 90 || turn === 270
          ? asset.storage.height * (crop?.height ?? 1)
          : asset.storage.width * (crop?.width ?? 1);
      if (bytes > 500 * 1024) {
        report({
          ...at,
          rule: "image-weight",
          severity: bytes > 2 * 1024 * 1024 ? "error" : "warning",
          message: `"${asset.name}" is ${(bytes / 1024 / 1024).toFixed(1)} MB; compress it to load faster`,
        });
      }
      const shown = Math.max(0, ...layouts.map((l) => l.boxes?.[node.id]?.width ?? 0));
      if (shown > 0 && width > 800 && width > shown * 2.5) {
        report({
          ...at,
          rule: "image-dimensions",
          severity: "warning",
          message: `"${asset.name}" is ${Math.round(width)}px wide but shown at most ${Math.round(shown)}px wide`,
        });
      }
    }
  }

  const text = textOf(node);
  if (node.type === "button" && node.props.icon && !node.props.label.trim()) {
    if (!node.a11y?.label?.trim()) {
      report({
        ...at,
        rule: "icon-button-name",
        severity: "error",
        message: `${label(node)} shows only an icon. Add an accessible label that says what it does`,
      });
    }
  } else if (
    text !== null &&
    !text.trim() &&
    !node.a11y?.label?.trim() &&
    // A later box of linked text gets its words from the first.
    !flowOf(doc, node.id)
  ) {
    const interactive = node.type === "button" || node.type === "link";
    report({
      ...at,
      rule: "empty-content",
      severity: interactive ? "error" : "warning",
      message: interactive ? `${label(node)} has no accessible name` : `${label(node)} has no text`,
    });
  }

  if (node.type === "link" || (node.type === "button" && node.props.href !== undefined)) {
    checkLink(doc, visit, node.props.href as string, pages, report);
  }

  // An entrance and a scroll "reveal" are both a one-time appearance; only the entrance plays.
  if (node.motion?.entrance && node.motion.scroll?.preset === "reveal") {
    report({
      ...at,
      rule: "motion-conflict",
      severity: "info",
      message: `${label(node)} has an entrance and a scroll reveal; only the entrance plays`,
      ...(!shared && {
        fix: [
          {
            type: "node.updateMotion",
            params: { nodeId: node.id, motion: withoutScroll(node.motion) },
          },
        ],
      }),
    });
  }

  if (text?.trim()) {
    const { size } = typography(doc, visit, "mobile");
    if (size < 12) {
      report({
        ...at,
        rule: "small-text",
        severity: "warning",
        message: `${label(node)} is ${size}px on mobile; 12px is the smallest readable size`,
        fix: [styleOp(node.id, "mobile", { fontSize: 14 })],
      });
    }
  }

  if (node.type === "link" || node.type === "button") {
    const boxes = layouts.flatMap((l) => l.boxes?.[node.id] ?? []);
    const declared = styleAt(node, "mobile");
    const small =
      boxes.find((b) => b.width < 24 || b.height < 24) ??
      (boxes.length === 0 &&
        [declared.height, declared.width].some((v) => typeof v === "number" && v < 24));
    if (small) {
      report({
        ...at,
        rule: "tap-target",
        severity: "warning",
        message: `${label(node)} is smaller than the 24×24px touch target`,
        ...(declared.height === undefined &&
          declared.width === undefined &&
          !shared && {
            fix: [
              styleOp(node.id, "base", {
                minHeight: 24,
                minWidth: 24,
                ...(declared.display === undefined && { display: "inline-block" as const }),
              }),
            ],
          }),
      });
    }
  }
}

function checkHeadings(doc: RuneDocument, pageId: string, visits: Visit[], report: Report) {
  const page = doc.pages[pageId];
  if (!page || page.artboard || doc.meta.kind === "graphic") return;
  const headings = visits.filter((v) => v.node.type === "heading");
  const level = (v: Visit) => (v.node.type === "heading" ? v.node.props.level : 0);
  const setLevel = (v: Visit, value: number) =>
    !v.shared && {
      fix: [{ type: "node.updateProps", params: { nodeId: v.node.id, props: { level: value } } }],
    };
  const first = headings.findIndex((v) => level(v) === 1);
  if (first < 0) {
    report({
      rule: "missing-h1",
      severity: "warning",
      pageId,
      message: `Page "${page.name}" has no main heading`,
    });
  }
  let previous = 0;
  headings.forEach((v, i) => {
    let current = level(v);
    if (current === 1 && i !== first) {
      report({
        rule: "multiple-h1",
        severity: "warning",
        nodeId: v.node.id,
        pageId,
        message: `Page "${page.name}" has more than one main heading`,
        ...setLevel(v, 2),
      });
      current = 2;
    } else if (previous > 0 && current > previous + 1) {
      report({
        rule: "heading-order",
        severity: "warning",
        nodeId: v.node.id,
        pageId,
        message: `${label(v.node)} jumps from heading level ${previous} to ${current}`,
        ...setLevel(v, previous + 1),
      });
      current = previous + 1;
    }
    previous = current;
  });
}

function checkPageMeta(doc: RuneDocument, pageIds: readonly string[], report: Report) {
  if (doc.meta.kind !== "website") return;
  const titles = new Map<string, string>();
  for (const pageId of pageIds) {
    const page = doc.pages[pageId];
    if (!page) continue;
    const title = page.seo?.title?.trim() || doc.meta.seo?.title?.trim();
    if (!title) {
      const suggestion = (
        page.slug === "" ? doc.meta.name : `${page.name} | ${doc.meta.name}`
      ).slice(0, 120);
      report({
        rule: "page-title",
        severity: "warning",
        pageId,
        message: `Page "${page.name}" has no title for search results and browser tabs`,
        fix: [
          {
            type: "page.update",
            params: { pageId, seo: { ...page.seo, title: suggestion } },
          },
        ],
      });
    } else if (titles.has(title)) {
      report({
        rule: "duplicate-title",
        severity: "warning",
        pageId,
        message: `Pages "${titles.get(title)}" and "${page.name}" share the title "${title}"`,
      });
    } else titles.set(title, page.name);
    if (!page.seo?.description?.trim() && !doc.meta.seo?.description?.trim()) {
      report({
        rule: "page-description",
        severity: "info",
        pageId,
        message: `Page "${page.name}" has no description for search results`,
      });
    }
  }
}

const SEVERITY_ORDER = { error: 0, warning: 1, info: 2 } as const;

/** What one page's findings were worked out from; the same things mean the same findings. */
interface PageEntry {
  deps: readonly unknown[];
  /** The measured layout used, kept while later runs bring none for this page. */
  layout: AnalyzeOptions["layout"];
  findings: Finding[];
}

interface NodeEntry {
  deps: readonly unknown[];
  findings: Parameters<Report>[0][];
}

const same = (a: readonly unknown[], b: readonly unknown[]) =>
  a.length === b.length && a.every((value, i) => value === b[i]);

/** Pages between two pauses, so a newer edit can cancel a long check. */
const SLICE = 200;

export interface AnalyzerStats {
  /** Pages walked through the checks in the last run, and nodes whose colours were recomputed. */
  pages: number;
  nodes: number;
}

/**
 * Checks that remember their answers. A page whose nodes, styles and layout are the same objects as
 * last time is not checked again, and within a changed page neither is the colour work of an
 * unchanged node. `run` pauses now and then; dropping the generator cancels the check.
 */
export function createAnalyzer() {
  const pageCache = new Map<string, PageEntry>();
  const nodeCache = new WeakMap<RuneNode, NodeEntry>();
  const stats: AnalyzerStats = { pages: 0, nodes: 0 };

  function* run(doc: RuneDocument, options: AnalyzeOptions = {}): Generator<void, Finding[]> {
    stats.pages = 0;
    stats.nodes = 0;
    const pageIds = (options.pageIds ?? doc.pageOrder).filter((id) => doc.pages[id]);
    const found = new Map<string, Finding>();
    const collect =
      (into: Map<string, Finding>): Report =>
      ({ key, ...finding }) => {
        const id = [finding.rule, finding.nodeId ?? finding.pageId ?? "document", key]
          .filter(Boolean)
          .join(":");
        if (!into.has(id)) into.set(id, { id, ...finding });
      };
    const report = collect(found);

    checkIntegrity(doc).forEach((issue) => {
      if (
        !["unresolved-token", "missing-asset", "asset-kind", "missing-component"].includes(
          issue.code,
        )
      ) {
        return;
      }
      const nodeId = /^nodes\.(n_[A-Za-z0-9]+)/.exec(issue.path ?? "")?.[1];
      report({
        key: issue.message,
        rule: "broken-reference",
        severity: "error",
        nodeId,
        message: issue.message,
      });
    });

    checkPageMeta(doc, pageIds, report);
    yield;
    const usedVectors = new Set<string>();
    // Links may point at pages outside the requested set, so every page is walked.
    const pages = new Map(doc.pageOrder.map((id) => [id, walk(doc, id)]));
    for (const { pageId, kind } of deadEnds(doc, (id) =>
      (pages.get(id) ?? []).map((v) => v.node),
    )) {
      if (!pageIds.includes(pageId)) continue;
      const name = doc.pages[pageId]?.name;
      report({
        rule: "dead-end",
        // A website is left with the browser's own button.
        severity: doc.meta.kind === "website" && kind === "screen" ? "info" : "warning",
        pageId,
        message:
          kind === "screen"
            ? `Nothing on "${name}" leads on or back`
            : `"${name}" cannot be closed`,
      });
    }
    // What a link on one page needs from the others.
    const targets = JSON.stringify(
      [...pages].map(([id, visits]) => [doc.pages[id]?.slug, anchorsOf(visits)]),
    );
    let since = 0;
    for (const pageId of pageIds) {
      const visits = pages.get(pageId) ?? [];
      for (const { node } of visits) {
        if ((node.type === "vector" || node.type === "icon") && node.props.assetId) {
          usedVectors.add(node.props.assetId);
        }
        if (node.type === "button" && node.props.icon) usedVectors.add(node.props.icon.assetId);
      }
      const layout = options.layout
        ? [options.layout].flat().filter((l) => !l.pageId || l.pageId === pageId)
        : [];
      const deps = [
        doc.pages[pageId],
        doc.dna,
        doc.assets,
        doc.meta,
        targets,
        visits.some((v) => v.node.modes) ? doc.modeGroups : undefined,
        // Component nodes with overrides are new objects each walk, so compare their source.
        ...visits.map((v) => doc.nodes[v.node.id]),
      ];
      const cached = pageCache.get(pageId);
      if (cached && same(cached.deps, deps)) {
        if (layout.length === 0 || cached.layout === options.layout) {
          for (const finding of cached.findings) found.set(finding.id, finding);
          continue;
        }
      }
      stats.pages++;
      const mine = new Map<string, Finding>();
      const local = collect(mine);
      checkHeadings(doc, pageId, visits, local);
      const drifted = new Set<string>();
      for (const visit of visits) {
        checkNode(doc, visit, layout, pages, local);
        const first = !drifted.has(visit.node.id);
        drifted.add(visit.node.id);
        const varies = visit.node.modes || visit.ancestors.some((n) => n.modes);
        const colorDeps = [
          ...visit.ancestors,
          doc.dna,
          varies ? doc.modeGroups : undefined,
          doc.assets,
          pageId,
          visit.shared,
          first,
        ];
        let entry = nodeCache.get(visit.node);
        if (!entry || !same(entry.deps, colorDeps)) {
          stats.nodes++;
          const findings: NodeEntry["findings"] = [];
          const keep: Report = (finding) => findings.push(finding);
          checkContrast(doc, visit, keep);
          checkIconContrast(doc, visit, keep);
          if (first) checkDrift(doc, visit, keep);
          entry = { deps: colorDeps, findings };
          nodeCache.set(visit.node, entry);
        }
        for (const finding of entry.findings) local(finding);
        if (++since >= SLICE) {
          since = 0;
          yield;
        }
      }
      for (const measured of layout) {
        const shown = new Set(visits.map((v) => v.node.id));
        for (const nodeId of measured.overflow ?? []) {
          if (!shown.has(nodeId)) continue;
          local({
            key: measured.viewport,
            rule: "overflow",
            severity: "error",
            nodeId,
            pageId,
            message: `Content is wider than the page on ${measured.viewport}`,
          });
        }
      }
      const findings = [...mine.values()];
      pageCache.set(pageId, {
        deps,
        layout: layout.length ? options.layout : undefined,
        findings,
      });
      for (const finding of findings) found.set(finding.id, finding);
    }
    for (const id of pageCache.keys()) if (!doc.pages[id]) pageCache.delete(id);

    for (const assetId of usedVectors) {
      const asset = doc.assets[assetId];
      if (asset?.kind !== "vector") continue;
      const linked = mapPaintsToTokens(asset, doc.dna.color, SAME);
      if (JSON.stringify(linked) === JSON.stringify(asset)) continue;
      report({
        key: assetId,
        rule: "raw-color",
        severity: "info",
        message: `Drawing "${asset.name}" repeats brand colours as fixed values`,
        fix: [{ type: "asset.replace", params: { asset: linked } }],
      });
    }

    return [...found.values()].sort(
      (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity],
    );
  }

  return { run, stats };
}

/** Run every deterministic check. Pure and serialisable, so it can run in a Web Worker. */
export function analyze(doc: RuneDocument, options: AnalyzeOptions = {}): Finding[] {
  const steps = createAnalyzer().run(doc, options);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}
