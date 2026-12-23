import { isTokenRef, parseTokenPath, type VectorAsset, type VectorNode } from "@rune/document";
import { combinedPath, copyMatrices, copyOpacity } from "./geometry.ts";
import { gradientElement, localBox } from "./gradient.ts";
import type { Matrix } from "./matrix.ts";
import { formatNumber as f } from "./path.ts";
import { lineEndsPath, taperPath } from "./path-tools.ts";
import { type ElementNode, element, serializeElement } from "./tree.ts";

export interface VectorSvgOptions {
  /** Literal colour for a token path such as `color.accent`. */
  resolveColor?: ((tokenPath: string) => string | undefined) | undefined;
  /** Accessible name. Without one the drawing is hidden from assistive technology. */
  title?: string | undefined;
  /** Makes ids unique. Pass a different one for every copy of an asset on the same page. */
  idPrefix?: string | undefined;
  className?: string | undefined;
  /** A self-contained file: xmlns, width/height and literal colours instead of CSS variables. */
  standalone?: boolean | undefined;
  /** Lets an editor mark or wrap the element of a node. */
  annotate?: ((node: VectorNode, el: ElementNode) => ElementNode) | undefined;
}

const HEX = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

type Paint = NonNullable<VectorNode["fill"]>;

/** Returns the colour text and whether it must go into `style` (CSS variables). */
function paint(value: Paint, options: VectorSvgOptions): { value: string; css: boolean } {
  if (isTokenRef(value)) {
    const parsed = parseTokenPath(value.token);
    if (!parsed || parsed.group !== "color") return { value: "currentColor", css: false };
    const literal = options.resolveColor?.(value.token);
    if (literal !== undefined && HEX.test(literal)) return { value: literal, css: false };
    return options.standalone
      ? { value: "currentColor", css: false }
      : { value: `var(--color-${parsed.key})`, css: true };
  }
  const ok = value === "none" || value === "transparent" || HEX.test(value);
  return { value: ok ? value : "currentColor", css: false };
}

function attributesOf(node: VectorNode, options: VectorSvgOptions): Record<string, string> {
  const attrs: Record<string, string> = {};
  const style: string[] = [];
  for (const prop of ["fill", "stroke"] as const) {
    const value = node[prop];
    if (value === undefined) continue;
    const p = paint(value, options);
    if (p.css) style.push(`${prop}:${p.value}`);
    else attrs[prop] = p.value;
  }
  if (node.strokeWidth !== undefined) attrs["stroke-width"] = f(node.strokeWidth);
  if (node.strokeLinecap !== undefined) attrs["stroke-linecap"] = node.strokeLinecap;
  if (node.strokeLinejoin !== undefined) attrs["stroke-linejoin"] = node.strokeLinejoin;
  if (node.fillRule !== undefined) attrs["fill-rule"] = node.fillRule;
  if (node.strokeDash !== undefined) attrs["stroke-dasharray"] = node.strokeDash.map(f).join(" ");
  if (node.opacity !== undefined) attrs.opacity = f(node.opacity);
  const t = node.transform;
  if (t) {
    const parts: string[] = [];
    if (t.x !== 0 || t.y !== 0) parts.push(`translate(${f(t.x)} ${f(t.y)})`);
    if (t.rotate !== 0) parts.push(`rotate(${f(t.rotate)})`);
    if (t.scaleX !== 1 || t.scaleY !== 1) parts.push(`scale(${f(t.scaleX)} ${f(t.scaleY)})`);
    if (parts.length > 0) attrs.transform = parts.join(" ");
  }
  if (style.length > 0) attrs.style = style.join(";");
  return attrs;
}

const matrixText = (m: Matrix) => `matrix(${m.map(f).join(" ")})`;

/** Paint that belongs to the outline, as a fill: for line ends and tapered lines. */
function strokeAsFill(node: VectorNode, options: VectorSvgOptions): Record<string, string> {
  if (node.stroke === undefined) return { fill: "none" };
  const p = paint(node.stroke, options);
  return p.css ? { style: `fill:${p.value}` } : { fill: p.value };
}

/**
 * The element of one node. Tapered lines and line ends are drawn as filled outlines, because no
 * SVG attribute can say them everywhere; `fill` is the part that takes a gradient.
 */
function toElement(
  node: VectorNode,
  options: VectorSvgOptions,
  drawn: boolean,
): { el: ElementNode; fill: ElementNode } {
  const el = plainElement(node, options);
  if (node.type === "group") return { el, fill: el };
  // Drawn shapes are stretched to their box; their outline should not stretch with them.
  if (drawn) el.attrs["vector-effect"] = "non-scaling-stroke";
  const ends = lineEndsPath(node);
  const taper = taperPath(node);
  if (!ends && !taper) return { el, fill: el };
  const outer: Record<string, string> = {};
  for (const key of ["opacity", "transform"]) {
    if (el.attrs[key] !== undefined) outer[key] = el.attrs[key] as string;
    delete el.attrs[key];
  }
  const extra = (d: string) =>
    element("path", { d, "fill-rule": "nonzero", ...strokeAsFill(node, options), stroke: "none" });
  if (taper) {
    el.attrs.stroke = "none";
    const style = (el.attrs.style ?? "").split(";").filter((p) => p && !p.startsWith("stroke:"));
    if (style.length > 0) el.attrs.style = style.join(";");
    else delete el.attrs.style;
  }
  const parts = [el, ...(taper ? [extra(taper)] : []), ...(ends ? [extra(ends)] : [])];
  return { el: element("g", outer, parts), fill: el };
}

function plainElement(node: VectorNode, options: VectorSvgOptions): ElementNode {
  const attrs = attributesOf(node, options);
  switch (node.type) {
    case "group":
      return element("g", attrs);
    case "path":
      return element("path", { d: node.d, ...attrs });
    case "rect":
      return element("rect", {
        x: f(node.x),
        y: f(node.y),
        width: f(node.width),
        height: f(node.height),
        ...(node.rx !== undefined && { rx: f(node.rx) }),
        ...attrs,
      });
    case "ellipse":
      return element("ellipse", {
        cx: f(node.cx),
        cy: f(node.cy),
        rx: f(node.rx),
        ry: f(node.ry),
        ...attrs,
      });
    case "line":
      return element("line", {
        x1: f(node.x1),
        y1: f(node.y1),
        x2: f(node.x2),
        y2: f(node.y2),
        ...attrs,
      });
  }
}

/**
 * The `<svg>` element tree for a vector asset. Caps, joins and fill rule are whatever the nodes
 * state. When no node states a cap (or join), Rune's own drawings default to round and imported
 * artwork keeps the SVG default.
 */
export function vectorToElement(asset: VectorAsset, options: VectorSvgOptions = {}): ElementNode {
  const [x, y, width, height] = asset.viewBox;
  const attrs: Record<string, string> = {
    ...(options.standalone && {
      xmlns: "http://www.w3.org/2000/svg",
      width: f(width),
      height: f(height),
    }),
    viewBox: `${f(x)} ${f(y)} ${f(width)} ${f(height)}`,
  };
  const drawn = asset.origin === "drawn";
  if (drawn) attrs.preserveAspectRatio = "none";
  // Arrowheads and copies may reach past the frame. Foreign artwork stays inside its own.
  if (asset.origin !== "imported") attrs.overflow = "visible";
  if (asset.origin !== "imported") {
    const all = Object.values(asset.nodes);
    if (all.every((n) => n.strokeLinecap === undefined)) attrs["stroke-linecap"] = "round";
    if (all.every((n) => n.strokeLinejoin === undefined)) attrs["stroke-linejoin"] = "round";
  }
  if (options.className) attrs.class = options.className;
  const root = element("svg", attrs);
  if (options.title) {
    const id = `${(options.idPrefix ?? `${asset.id}-`).replace(/[^A-Za-z0-9_-]/g, "")}title`;
    attrs.role = "img";
    attrs["aria-labelledby"] = id;
    root.children.push(element("title", { id }, [options.title]));
  } else {
    attrs["aria-hidden"] = "true";
    attrs.focusable = "false";
  }
  const prefix = (options.idPrefix ?? `${asset.id}-`).replace(/[^A-Za-z0-9_-]/g, "");
  const gradients: ElementNode[] = [];
  const seen = new Set<string>();
  const visit = (id: string, into: ElementNode) => {
    const stored = asset.nodes[id];
    if (!stored || stored.hidden || seen.has(id)) return;
    seen.add(id);
    const node = stored.type === "group" && stored.combine ? combinedPath(stored) : stored;
    const { el, fill } = toElement(node, options, drawn);
    if (node.fillGradient) {
      // `rg-` marks gradient ids; the React export makes them unique per component instance.
      const gradientId = `rg-${prefix}${gradients.length}`;
      gradients.push(
        gradientElement(node.fillGradient, localBox(node, asset), gradientId, (color) => {
          const p = paint(color, options);
          const attrs: Record<string, string> = {};
          if (p.css) attrs.style = `stop-color:${p.value}`;
          else attrs["stop-color"] = p.value;
          return attrs;
        }),
      );
      fill.attrs.fill = `url(#${gradientId})`;
      if (fill.attrs.style) {
        const rest = fill.attrs.style.split(";").filter((part) => !part.startsWith("fill:"));
        if (rest.length > 0) fill.attrs.style = rest.join(";");
        else delete fill.attrs.style;
      }
    }
    if (node.type === "group") {
      for (const child of node.children) visit(child, el);
      if (node.repeat) {
        const once = el.children;
        const copies = copyMatrices(node, asset);
        el.children = copies.map((matrix, i) => {
          const opacity = copyOpacity(node, i, copies.length);
          return element(
            "g",
            {
              ...(i > 0 && { transform: matrixText(matrix) }),
              ...(opacity < 1 && { opacity: f(opacity) }),
            },
            i === 0 ? once : structuredClone(once),
          );
        });
      }
    }
    into.children.push(options.annotate ? options.annotate(stored, el) : el);
  };
  for (const id of asset.rootIds) visit(id, root);
  if (gradients.length > 0) {
    root.children.splice(options.title ? 1 : 0, 0, element("defs", {}, gradients));
  }
  return root;
}

export const vectorToSvg = (asset: VectorAsset, options: VectorSvgOptions = {}): string =>
  serializeElement(vectorToElement(asset, options));
