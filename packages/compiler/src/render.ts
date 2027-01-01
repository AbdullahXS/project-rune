import {
  applyOverride,
  type Film,
  type InstanceOverride,
  type RuneDocument,
  type RuneNode,
  slotContents,
} from "@rune/document";
import {
  type Direction,
  type ElementNode,
  element,
  serializeElement,
  sizedShape,
  vectorToElement,
} from "@rune/graphics";
import {
  type Inherited,
  inheritedDirection,
  pageDirection,
  resolveDirection,
} from "./direction.ts";
import { nodeClass, pageNodeIds } from "./document-css.ts";
import { composeDocument } from "./editorial/compose.ts";
import { classOf, madeOf } from "./editorial/made.ts";
import { FORM_CLASS, formData, formPreview } from "./form.ts";
import {
  initialNode,
  makeLive,
  overlayElement,
  overlaysOf,
  pageDelay,
} from "./interactive/live.ts";
import { compileMotion } from "./motion.ts";
import { pictureGeometry } from "./picture.ts";
import { cssColor, tokenOf } from "./style-css.ts";
import { contentOfText, textChildren, textClass, textTag } from "./text.ts";

/** The semantic element tree of a page: the one description of its markup. */
export type RenderElement = ElementNode;

export interface RenderOptions {
  mode: "canvas" | "export";
  /** URL of an image asset. */
  assetUrl?: ((assetId: string) => string | undefined) | undefined;
  /** Add `data-rune-id` / `data-rune-part` for selection. Default: canvas mode only. */
  runeIds?: boolean | undefined;
  /** Draw a visible box for images and vectors with nothing to show. Default: canvas mode only. */
  placeholders?: boolean | undefined;
  /** Rewrite link targets (export turns site paths into file names). */
  href?: ((href: string) => string) | undefined;
  /** Extra classes by node id (motion). `renderPage` fills this in export mode. */
  classes?: ReadonlyMap<string, readonly string[]> | undefined;
  /**
   * Emit `id` from `node.anchor` (default true). Only page nodes ever get one: a component's inner
   * anchors would repeat with every instance. Turn off when rendering a component on its own.
   */
  anchors?: boolean | undefined;
  /** Add what the interaction runtime needs. Otherwise pages show their first state. */
  live?: boolean | undefined;
}

/** The footage of a picture, with the picture until it plays. Null: only the picture is there. */
function filmOf(
  doc: RuneDocument,
  film: Film | undefined,
  options: RenderOptions,
  poster: string,
  alt: string,
  size: Record<string, string>,
) {
  const asset = film && doc.assets[film.assetId];
  const src = asset?.kind === "video" ? options.assetUrl?.(asset.id) : undefined;
  if (!film || asset?.kind !== "video" || !src) return null;
  const on = (name: string, is: boolean | undefined) => (is ? { [name]: "" } : {});
  return {
    tag: "video",
    attrs: {
      poster,
      ...size,
      ...(alt ? { "aria-label": alt } : { "aria-hidden": "true" }),
      ...on("autoplay", film.autoplay),
      ...on("loop", film.loop),
      ...on("muted", film.autoplay || !film.sound),
      // Without them nothing could start it.
      ...on("controls", film.controls || !film.autoplay),
      playsinline: "",
      preload: "metadata",
    },
    children: [
      element("source", {
        src,
        type: asset.storage.mime,
        // Whoever asked for less motion keeps the still, without a script.
        ...(film.autoplay && { media: "(prefers-reduced-motion: no-preference)" }),
      }),
    ],
  };
}

/** Hooks for exporters that need to know which node produced which element. */
export interface RenderHooks {
  /** Replace a node's markup entirely (React export emits a component call). */
  replace?: (node: RuneNode) => RenderElement | undefined;
  onElement?: (node: RuneNode, el: RenderElement) => void;
  /** Render nodes that are hidden, so that a template can make them optional. */
  includeHidden?: boolean;
}

const PLACEHOLDER =
  "display:grid;place-items:center;min-height:96px;background:#e9ebef;color:#7a808c;font:12px system-ui, sans-serif;border:1px dashed #b7bcc6";

interface Instance {
  overrides: Readonly<Record<string, InstanceOverride>>;
  /** The instance ids leading here, which tells copies of the same component apart. */
  path?: string;
  /** What it puts into slots of the component, and the scope that belongs to. */
  slots: ReadonlyMap<string, readonly string[]>;
  outer: Instance | null;
}

const MAX_DEPTH = 40;

export function renderNode(
  source: RuneDocument,
  id: string,
  options: RenderOptions,
  hooks: RenderHooks = {},
): RenderElement | null {
  const doc = composeDocument(source);
  const canvas = options.mode === "canvas";
  const runeIds = options.runeIds ?? canvas;
  const placeholders = options.placeholders ?? canvas;
  const href = options.href ?? ((value: string) => value);

  const visit = (
    nodeId: string,
    scope: Instance | null,
    /** Set on a component root: the instance node whose class it also carries. */
    host: RuneNode | null,
    depth: number,
    around: Inherited,
  ): RenderElement | null => {
    const stored = doc.nodes[nodeId];
    if (!stored || depth > MAX_DEPTH) return null;
    const own = scope ? applyOverride(stored, scope.overrides[nodeId]) : stored;
    const node = options.live ? own : initialNode(doc, own);
    if (node.hidden && !hooks.includeHidden) return null;
    const replaced = hooks.replace?.(node);
    if (replaced) {
      hooks.onElement?.(node, replaced);
      return replaced;
    }

    if (node.type === "instance") {
      const component = doc.components?.[node.props.componentId];
      if (!component) return null;
      const overrides = node.props.overrides ?? {};
      const path = `${scope?.path ?? ""}${node.id}-`;
      const el = visit(
        component.rootId,
        { overrides, path, slots: slotContents(doc, node), outer: scope },
        node,
        depth + 1,
        node.style.base.direction ?? around,
      );
      if (!el) return null;
      if (!scope && node.anchor && options.anchors !== false) el.attrs.id = node.anchor;
      // An instance inside an instance also carries the outer host's classes.
      if (host) el.attrs.class = `${el.attrs.class} ${nodeClass(host.id)}`;
      if (runeIds && scope === null) {
        el.attrs["data-rune-id"] = node.id;
        delete el.attrs["data-rune-part"];
      }
      if (options.live) makeLive(doc, node, el, href);
      hooks.onElement?.(node, el);
      return el;
    }

    const made = madeOf(node);
    const classes = [
      classOf(node),
      ...(made?.classes ?? []),
      ...(options.classes?.get(node.id) ?? []),
    ];
    const attrs: Record<string, string> = { ...made?.attrs };
    const flows = resolveDirection(node, around);
    if (flows.dir && !attrs.dir) attrs.dir = flows.dir;
    if (host) classes.push(nodeClass(host.id), ...(options.classes?.get(host.id) ?? []));
    const label = host?.a11y?.label ?? node.a11y?.label;
    const finish = (tag: string, children: (RenderElement | string)[] = []): RenderElement => {
      const merged: Record<string, string> = { class: classes.join(" "), ...attrs };
      if (!scope && !host && node.anchor && options.anchors !== false) merged.id = node.anchor;
      if (runeIds) merged[scope ? "data-rune-part" : "data-rune-id"] = node.id;
      const el = element(tag, merged, children);
      if (options.live) makeLive(doc, node, el, href);
      hooks.onElement?.(node, el);
      return el;
    };
    const aria = () => {
      if (label) attrs["aria-label"] = label;
    };
    const kids = () => {
      const filled = scope?.slots.get(node.id);
      return (filled ?? node.children).flatMap(
        (child) =>
          visit(child, filled ? (scope?.outer ?? null) : scope, null, depth + 1, flows.inherited) ??
          [],
      );
    };

    switch (node.type) {
      case "root":
        return null;
      case "section":
        aria();
        return finish(node.props.tag ?? "section", kids());
      case "frame":
        aria();
        if (node.props.form) {
          classes.push(FORM_CLASS);
          if (!canvas) attrs["data-form"] = formData(node.id, node.props.form);
          return finish("div", formPreview(node.props.form));
        }
        return finish(made?.tag ?? node.props.tag ?? "div", kids());
      case "heading":
      case "text": {
        aria();
        const extra = textClass(node);
        if (extra) classes.push(extra);
        return finish(
          made?.tag ?? textTag(node),
          textChildren(contentOfText(node), {
            color: cssColor,
            font: (value) => tokenOf(value, "font"),
            href,
            marks: runeIds,
            ...(flows.detected && { paragraphs: (attrs.dir ?? "ltr") as Direction }),
          }),
        );
      }
      case "button":
        aria();
        if (node.props.href && !node.props.disabled) {
          attrs.href = href(node.props.href);
          return finish("a", buttonContent(doc, node, scope?.path ?? ""));
        }
        attrs.type = "button";
        if (node.props.disabled) attrs["aria-disabled"] = "true";
        return finish("button", buttonContent(doc, node, scope?.path ?? ""));
      case "link":
        aria();
        attrs.href = href(node.props.href);
        attrs.rel = "noopener noreferrer";
        if (node.props.newTab) attrs.target = "_blank";
        return finish("a", [node.props.text]);
      case "image": {
        const asset = node.props.assetId ? doc.assets[node.props.assetId] : undefined;
        const alt = node.a11y?.decorative ? "" : (node.a11y?.alt ?? "");
        const url = asset?.kind === "image" ? options.assetUrl?.(asset.id) : undefined;
        if (asset?.kind === "image" && url !== undefined) {
          const size = {
            width: String(asset.storage.width),
            height: String(asset.storage.height),
          };
          const shown = (options.live && filmOf(doc, node.props.film, options, url, alt, size)) || {
            tag: "img",
            attrs: { src: url, alt, ...size, loading: "lazy", decoding: "async" },
            children: [],
          };
          if (!pictureGeometry(node.props, asset.storage)) {
            Object.assign(attrs, shown.attrs);
            return finish(shown.tag, shown.children);
          }
          // The class goes on a frame; the picture is placed inside it (see picture.ts).
          const inner = element(shown.tag, shown.attrs, shown.children);
          return finish("span", [
            element("span", { class: "rp-v" }, [element("span", { class: "rp-t" }, [inner])]),
          ]);
        }
        attrs.role = "img";
        attrs["aria-label"] = alt;
        if (placeholders) attrs.style = PLACEHOLDER;
        return finish("div", placeholders ? [node.props.assetId ? "Image" : "No image"] : []);
      }
      case "vector":
      case "icon": {
        const asset = node.props.assetId ? doc.assets[node.props.assetId] : undefined;
        classes.push("rv");
        if (node.type === "icon") classes.push("ri");
        if (label && !node.a11y?.decorative) {
          attrs.role = "img";
          attrs["aria-label"] = label;
        }
        if (asset?.kind === "vector") {
          return finish("div", [
            vectorToElement(sizedShape(asset, node.style.base.width, node.style.base.height), {
              idPrefix: `${scope?.path ?? ""}${node.id}-`,
            }),
          ]);
        }
        if (placeholders) attrs.style = `${PLACEHOLDER};min-height:48px;min-width:48px`;
        return finish("div", placeholders ? [node.type] : []);
      }
      case "divider":
        return finish("hr");
    }
    return null;
  };

  const start = doc.nodes[id];
  return visit(id, null, null, 0, start && inheritedDirection(doc, start));
}

function buttonContent(
  doc: RuneDocument,
  { id, props }: Extract<RuneNode, { type: "button" }>,
  path: string,
): (RenderElement | string)[] {
  const asset = props.icon && doc.assets[props.icon.assetId];
  if (asset?.kind !== "vector") return [props.label];
  const side = props.icon?.side ?? "start";
  const icon = element("span", { class: buttonIconClass(props), "aria-hidden": "true" }, [
    vectorToElement(asset, { idPrefix: `${path}${id}-i-` }),
  ]);
  return side === "end" ? [props.label, icon] : [icon, props.label];
}

/** No gap next to an empty label, so icon-only buttons stay centred. */
export const buttonIconClass = (props: Extract<RuneNode, { type: "button" }>["props"]): string =>
  props.label ? `rb rb-${props.icon?.side ?? "start"}` : "rb";

export interface RenderedPage {
  /** The page root is not an element: its class belongs on `<body>`. */
  rootId: string;
  className: string;
  /** The direction of the page as a whole, when it has one: for `<html>` or `<body>`. */
  dir?: Direction;
  children: RenderElement[];
  /** Dialogs that can be opened from this page. Only when rendered `live`. */
  overlays: RenderElement[];
}

export function renderPage(
  source: RuneDocument,
  pageId: string,
  options: RenderOptions,
  hooks: RenderHooks = {},
): RenderedPage {
  const doc = composeDocument(source);
  const page = doc.pages[pageId];
  if (!page) throw new Error(`Unknown page: ${pageId}`);
  const classes =
    options.classes ??
    (options.mode === "export"
      ? compileMotion(
          doc,
          pageNodeIds(doc, [pageId, ...(options.live ? overlaysOf(doc, pageId) : [])]),
          { mode: "export" },
        ).classes
      : undefined);
  const dir = pageDirection(doc, page.rootId);
  const contents = (rootId: string, more: Partial<RenderOptions> = {}): RenderElement[] => [
    ...(doc.nodes[rootId]?.children ?? []).flatMap(
      (id) => renderNode(doc, id, { ...options, classes, ...more }, hooks) ?? [],
    ),
    ...(options.live ? pageDelay(doc.nodes[rootId], options.href ?? ((value) => value)) : []),
  ];
  return {
    rootId: page.rootId,
    className: nodeClass(page.rootId),
    ...(dir && { dir }),
    children: contents(page.rootId),
    overlays: (options.live ? overlaysOf(doc, pageId) : []).map((id) => {
      const { rootId } = doc.pages[id] as { rootId: string };
      // An anchor of the overlay could be one of the page's as well.
      return overlayElement(doc, id, nodeClass(rootId), contents(rootId, { anchors: false }));
    }),
  };
}

/** Escaped HTML with no added whitespace, so it lays out exactly like the canvas DOM. */
export const toHtml = (tree: RenderElement | readonly RenderElement[]): string =>
  (Array.isArray(tree) ? tree : [tree as RenderElement]).map(serializeElement).join("");
