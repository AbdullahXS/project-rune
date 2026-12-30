/**
 * The compiler's SVG of a frame as drawing instructions for a PDF: shapes and letters stay shapes
 * and letters. What a PDF cannot say, such as a blur, is drawn by the browser as a picture and
 * placed where it belongs; each such case is named.
 */

import { parseColor, parsePath, toCubicSubpaths } from "@rune/graphics";
import {
  type FontBook,
  type Item,
  jpegFacts,
  type Matrix,
  type Paint,
  type PathOp,
  type Raster,
  type Rgba,
  rect,
  type Stop,
  type Stroke,
  type Word,
} from "@rune/print";
import { type DecoratedLine, decorate } from "./decorations.ts";

export interface VectorContext {
  book: FontBook;
  /** Picture pixels for each page pixel where something has to be drawn as a picture. */
  density: number;
  /** `@font-face` rules for text that is drawn as a picture. */
  fontCss: string;
  /** The words of elements that were put in as pictures, by the key of the element. */
  words?: ReadonlyMap<string, Word[]> | undefined;
  /** Colours that stand for an ink of their own, by `colourKey`. */
  spots?: ReadonlyMap<number, string> | undefined;
  signal?: AbortSignal | undefined;
}

export interface Vectorised {
  items: Item[];
  /** Why parts became pictures, in words for people. */
  pictured: Set<string>;
}

const INHERITED = [
  "color",
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "stroke-dasharray",
  "stroke-dashoffset",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "font-variant-caps",
  "font-feature-settings",
  "font-variation-settings",
  "letter-spacing",
  "text-anchor",
  "direction",
  "dominant-baseline",
  "text-decoration",
  "text-decoration-style",
  "text-decoration-color",
  "text-decoration-thickness",
  "text-underline-offset",
] as const;
/** `spot` is the ink that a drawing names for a whole group. */
type Look = Partial<Record<(typeof INHERITED)[number] | "spot", string>>;

const attr = (el: Element, name: string) =>
  (el as SVGElement).style?.getPropertyValue(name) || el.getAttribute(name) || "";
const num = (el: Element, name: string, fallback = 0) => {
  const v = Number.parseFloat(el.getAttribute(name) ?? "");
  return Number.isFinite(v) ? v : fallback;
};

function looks(el: Element, parent: Look): Look {
  const out = { ...parent };
  for (const name of INHERITED) {
    const value = attr(el, name);
    if (value) out[name] = value;
  }
  const spot = el.getAttribute("data-spot");
  if (spot) out.spot = spot;
  return out;
}

/** A colour as one number, to find it again exactly. Parts run from 0 to 1. */
export const colourKey = ({ r, g, b }: Pick<Rgba, "r" | "g" | "b">) =>
  (Math.round(r * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(b * 255);

function plainColour(value: string, look: Look, opacity: number): Rgba | null {
  const text = value === "currentColor" ? (look.color ?? "#000000") : value;
  const c = parseColor(text);
  // Colours are 0 to 255 there and 0 to 1 in a PDF.
  return c && { r: c.r / 255, g: c.g / 255, b: c.b / 255, a: c.a * opacity };
}

const K = 0.5523;
function roundedRect(x: number, y: number, w: number, h: number, rx: number, ry: number): PathOp[] {
  if (rx <= 0 || ry <= 0) return rect(x, y, w, h);
  const a = Math.min(rx, w / 2);
  const b = Math.min(ry, h / 2);
  const cx = a * (1 - K);
  const cy = b * (1 - K);
  return [
    ["M", x + a, y],
    ["L", x + w - a, y],
    ["C", x + w - cx, y, x + w, y + cy, x + w, y + b],
    ["L", x + w, y + h - b],
    ["C", x + w, y + h - cy, x + w - cx, y + h, x + w - a, y + h],
    ["L", x + a, y + h],
    ["C", x + cx, y + h, x, y + h - cy, x, y + h - b],
    ["L", x, y + b],
    ["C", x, y + cy, x + cx, y, x + a, y],
    ["Z"],
  ];
}

/** The outline of a basic shape, or null for anything else. */
export function outlineOf(el: Element): PathOp[] | null {
  switch (el.localName) {
    case "rect": {
      const rx = num(el, "rx", num(el, "ry"));
      return roundedRect(
        num(el, "x"),
        num(el, "y"),
        num(el, "width"),
        num(el, "height"),
        rx,
        num(el, "ry", rx),
      );
    }
    case "circle":
    case "ellipse": {
      const rx = num(el, "rx", num(el, "r"));
      const ry = num(el, "ry", num(el, "r"));
      return roundedRect(num(el, "cx") - rx, num(el, "cy") - ry, rx * 2, ry * 2, rx, ry);
    }
    case "line":
      return [
        ["M", num(el, "x1"), num(el, "y1")],
        ["L", num(el, "x2"), num(el, "y2")],
      ];
    case "polygon":
    case "polyline": {
      const v = (el.getAttribute("points") ?? "")
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      const out: PathOp[] = [];
      for (let i = 0; i + 1 < v.length; i += 2) out.push([i ? "L" : "M", v[i]!, v[i + 1]!]);
      if (el.localName === "polygon") out.push(["Z"]);
      return out;
    }
    case "path":
      return toCubicSubpaths(parsePath(el.getAttribute("d") ?? "")).flatMap(
        ({ closed, curves }): PathOp[] => [
          ["M", curves[0]![0].x, curves[0]![0].y],
          ...curves.map(([, a, b, c]): PathOp => ["C", a.x, a.y, b.x, b.y, c.x, c.y]),
          ...(closed ? [["Z"] as PathOp] : []),
        ],
      );
    default:
      return null;
  }
}

function matrixOf(el: Element, name = "transform"): Matrix | undefined {
  const list = (el as unknown as Record<string, SVGAnimatedTransformList | undefined>)[
    name === "transform" ? "transform" : "gradientTransform"
  ]?.baseVal;
  const m = list?.numberOfItems ? list.consolidate()?.matrix : undefined;
  return m && [m.a, m.b, m.c, m.d, m.e, m.f];
}

const ref = (value: string) => /url\(\s*["']?#([^"')]+)/.exec(value)?.[1];

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("A picture in the design could not be read."));
    image.src = src;
  });
}

export function rasterOf(
  source: CanvasImageSource,
  width: number,
  height: number,
  colorSpace: PredefinedColorSpace = "srgb",
): Raster {
  const canvas = new OffscreenCanvas(Math.max(1, width), Math.max(1, height));
  const context = canvas.getContext("2d", { willReadFrequently: true, colorSpace });
  if (!context) throw new Error("The browser could not create a drawing surface.");
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
  return { width: canvas.width, height: canvas.height, data };
}

/** How far a filter reaches beyond the shape it is applied to. */
function reach(filter: Element | null): number {
  let out = 0;
  for (const step of filter?.querySelectorAll("*") ?? []) {
    const blur = num(step, "stdDeviation") * 3;
    out = Math.max(out, blur + Math.max(Math.abs(num(step, "dx")), Math.abs(num(step, "dy"))));
  }
  return out;
}

/**
 * How far letters may reach beyond the box measured for them, which knows only how far the pen
 * moves: italics lean out of it, swashes and stacked marks too. The size of the type covers it.
 */
function overhang(el: SVGGraphicsElement): number {
  const from = el.getScreenCTM()?.inverse();
  let out = 0;
  for (const part of [el, ...el.querySelectorAll<SVGGraphicsElement>("text, tspan")]) {
    const text = part.closest<SVGGraphicsElement>("text");
    if (!text) continue;
    const to = text.getScreenCTM();
    const m = from && to ? from.multiply(to) : { a: 1, b: 0, c: 0, d: 1 };
    const scale = Math.max(Math.hypot(m.a, m.b), Math.hypot(m.c, m.d));
    out = Math.max(out, Number.parseFloat(getComputedStyle(part).fontSize) * scale || 0);
  }
  return out;
}

export async function vectorise(svgText: string, context: VectorContext): Promise<Vectorised> {
  const parsed = new DOMParser().parseFromString(svgText, "image/svg+xml");
  // A page of its own, where letters have the size they have in the design's fonts.
  const host = document.createElement("iframe");
  host.setAttribute("sandbox", "allow-same-origin");
  host.setAttribute("aria-hidden", "true");
  host.tabIndex = -1;
  host.style.cssText = "position:fixed;left:-100000px;top:0;border:0;visibility:hidden";
  document.body.append(host);
  const inner = host.contentDocument;
  if (!inner) {
    host.remove();
    throw new Error("This browser cannot lay the page out for export.");
  }
  const fonts = inner.createElement("style");
  fonts.textContent = context.fontCss;
  inner.head.append(fonts);
  const svg = inner.importNode(parsed.documentElement, true) as unknown as SVGSVGElement;
  inner.body.append(svg);
  const pictured = new Set<string>();
  /** A colour, and the ink of its own that prints it when it stands for one. */
  const colourOf = (value: string, look: Look, opacity: number): Rgba | null => {
    const colour = plainColour(value, look, opacity);
    const spot = colour && (look.spot ?? context.spots?.get(colourKey(colour)));
    return spot ? { ...colour, spot } : colour;
  };
  /** Colours of inks of their own that ended up in a picture. */
  const inPicture = ({ data }: Raster) => {
    if (!context.spots?.size) return;
    const seen = new Uint32Array(data.buffer, data.byteOffset, data.length >> 2);
    const wanted = new Map(
      [...context.spots].map(([key, name]) => [
        ((0xff << 24) | ((key & 0xff) << 16) | (key & 0xff00) | (key >> 16)) >>> 0,
        name,
      ]),
    );
    for (const pixel of seen) {
      const name = wanted.get(pixel);
      if (!name) continue;
      wanted.delete(pixel);
      pictured.add(`${name} in a picture, printed with the four inks`);
      if (!wanted.size) return;
    }
  };
  const defs = [...svg.querySelectorAll(":scope > defs")].map((d) => d.outerHTML).join("");
  const byId = (id: string | undefined) =>
    id ? svg.querySelector(`[id="${CSS.escape(id)}"]`) : null;

  /** Draws one element by itself with the browser, covering its box in its parent's space. */
  const picture = async (
    el: SVGGraphicsElement,
    room: number,
    look: Look,
    why: string,
    density = context.density,
  ): Promise<Item[]> => {
    context.signal?.throwIfAborted();
    pictured.add(why);
    const box = el.getBBox();
    const pad = room + overhang(el);
    const m = matrixOf(el) ?? [1, 0, 0, 1, 0, 0];
    const corners = [
      [box.x - pad, box.y - pad],
      [box.x + box.width + pad, box.y - pad],
      [box.x - pad, box.y + box.height + pad],
      [box.x + box.width + pad, box.y + box.height + pad],
    ].map(([x, y]) => [m[0] * x! + m[2] * y! + m[4], m[1] * x! + m[3] * y! + m[5]]);
    const x0 = Math.min(...corners.map((c) => c[0]!));
    const y0 = Math.min(...corners.map((c) => c[1]!));
    const width = Math.max(...corners.map((c) => c[0]!)) - x0;
    const height = Math.max(...corners.map((c) => c[1]!)) - y0;
    if (!(width > 0.5 && height > 0.5)) return [];
    const k = Math.min(density, Math.sqrt(24_000_000 / (width * height)));
    const w = Math.ceil(width * k);
    const h = Math.ceil(height * k);
    // Blend modes belong to the file, not to the picture of one part.
    const copy = el.cloneNode(true) as SVGGraphicsElement;
    copy.style.removeProperty("mix-blend-mode");
    const inherited = Object.entries(look)
      .filter(([name]) => name !== "spot")
      .map(([name, value]) => `${name}="${value.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`)
      .join(" ");
    const css = context.fontCss.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const alone = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x0} ${y0} ${width} ${height}" preserveAspectRatio="none"><style>${css}</style>${defs}<g ${inherited}>${new XMLSerializer().serializeToString(copy)}</g></svg>`;
    const image = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(alone)}`);
    await image.decode().catch(() => undefined);
    const raster = rasterOf(image, w, h);
    inPicture(raster);
    return [
      {
        type: "image",
        image: { raster },
        x: x0,
        y: y0,
        width,
        height,
      } satisfies Item,
      ...unseen(el, m),
    ];
  };

  /** The words of a part that became a picture, where they are seen. */
  const unseen = (el: SVGGraphicsElement, [a, b, c, d, e, f]: Matrix): Item[] => {
    const words: Word[] = [];
    const leaves = [
      ...(el.localName === "text" ? [el] : []),
      ...el.querySelectorAll("text, tspan"),
    ];
    for (const leaf of leaves as SVGTextContentElement[]) {
      const own = [...leaf.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim());
      if (!own || !leaf.getNumberOfChars()) continue;
      const from = leaf.getStartPositionOfChar(0);
      const size = Number.parseFloat(getComputedStyle(leaf).fontSize) || 16;
      const rtl = getComputedStyle(leaf).direction === "rtl";
      const width = leaf.getComputedTextLength();
      const text = (leaf.textContent ?? "").trim();
      words.push({
        // Letters lie in the file as they are seen; readers turn right-to-left ones round again.
        text: rtl ? [...text].reverse().join("") : text,
        x: rtl ? from.x - width : from.x,
        y: from.y - size * 0.8,
        width,
        height: size,
      });
    }
    return words.length
      ? [{ type: "group", matrix: [a, b, c, d, e, f], items: [{ type: "words", words }] }]
      : [];
  };

  const gradient = (el: Element, target: SVGGraphicsElement, look: Look, opacity: number) => {
    const boxed = el.getAttribute("gradientUnits") !== "userSpaceOnUse";
    const at = (name: string, fallback: number) => {
      const raw = el.getAttribute(name);
      if (raw === null) return fallback;
      const v = Number.parseFloat(raw);
      return raw.trim().endsWith("%") ? v / 100 : v;
    };
    let matrix = matrixOf(el, "gradientTransform");
    if (boxed) {
      const box = target.getBBox();
      const [a, b, c, d, e, f] = matrix ?? [1, 0, 0, 1, 0, 0];
      matrix = [
        box.width * a,
        box.height * b,
        box.width * c,
        box.height * d,
        box.width * e + box.x,
        box.height * f + box.y,
      ];
    }
    const stops: Stop[] = [...el.querySelectorAll("stop")].map((stop) => {
      const offset = stop.getAttribute("offset") ?? "0";
      const own = Number.parseFloat(attr(stop, "stop-opacity") || "1");
      return {
        at: offset.endsWith("%") ? Number.parseFloat(offset) / 100 : Number(offset),
        colour: colourOf(attr(stop, "stop-color") || "#000000", look, own * opacity) ?? {
          r: 0,
          g: 0,
          b: 0,
          a: 0,
        },
      };
    });
    const inks = new Set(stops.map((s) => s.colour.spot));
    if (inks.size > 1) {
      const names = [...inks].flatMap((name) => name ?? []).join(", ");
      pictured.add(`${names} in a gradient with other colours, printed with the four inks`);
    }
    const extra = matrix ? { matrix } : {};
    if (el.localName === "linearGradient") {
      return {
        type: "linear",
        from: [at("x1", 0), at("y1", 0)],
        to: [at("x2", boxed ? 1 : 0), at("y2", 0)],
        stops,
        ...extra,
      } satisfies Paint;
    }
    const centre: [number, number] = [at("cx", 0.5), at("cy", 0.5)];
    return {
      type: "radial",
      centre,
      focus: [at("fx", centre[0]), at("fy", centre[1])],
      radius: at("r", 0.5),
      stops,
      ...extra,
    } satisfies Paint;
  };

  /** A pattern laid out tile by tile, or as a picture where there would be too many. */
  const repeated = async (el: SVGGraphicsElement, server: Element, path: PathOp[], look: Look) => {
    const width = num(server, "width");
    const height = num(server, "height");
    const box = el.getBBox();
    const plain =
      server.localName === "pattern" &&
      server.getAttribute("patternUnits") === "userSpaceOnUse" &&
      !server.hasAttribute("viewBox") &&
      !server.hasAttribute("patternTransform") &&
      !(look.stroke && look.stroke !== "none") &&
      width > 0 &&
      height > 0;
    const first = (from: number, start: number, step: number) =>
      from + Math.floor((start - from) / step) * step;
    const [x0, y0] = [
      first(num(server, "x"), box.x, width),
      first(num(server, "y"), box.y, height),
    ];
    const across = Math.ceil((box.x + box.width - x0) / width);
    const down = Math.ceil((box.y + box.height - y0) / height);
    if (!plain || across * down > 1500) return picture(el, 0, look, "Fine repeating patterns");
    const tile: Item[] = [];
    for (const child of server.children) tile.push(...(await walk(child, {})));
    const items: Item[] = [];
    for (let row = 0; row < down; row++) {
      for (let col = 0; col < across; col++) {
        items.push({
          type: "group",
          matrix: [1, 0, 0, 1, x0 + col * width, y0 + row * height],
          clip: { path: rect(0, 0, width, height) },
          items: tile,
        });
      }
    }
    return [{ type: "group", clip: { path }, items } satisfies Item];
  };

  const shape = async (el: SVGGraphicsElement, look: Look): Promise<Item[]> => {
    const path = outlineOf(el);
    if (!path?.length) return [];
    const opacity = (name: "fill-opacity" | "stroke-opacity") => Number(look[name] ?? 1);
    let fill: Paint | undefined;
    const fillValue = look.fill ?? "#000000";
    const server = byId(ref(fillValue));
    if (server) {
      if (!/Gradient$/.test(server.localName)) return repeated(el, server, path, look);
      fill = gradient(server, el, look, opacity("fill-opacity"));
    } else if (fillValue !== "none" && el.localName !== "line") {
      const colour = colourOf(fillValue, look, opacity("fill-opacity"));
      if (colour) fill = { type: "solid", colour };
    }
    const server2 = byId(ref(look.stroke ?? "none"));
    let stroke: Stroke | undefined = strokeOf(look);
    if (server2) {
      const paint = /Gradient$/.test(server2.localName)
        ? gradient(server2, el, look, opacity("stroke-opacity"))
        : null;
      // A line can carry a gradient, but not one that lets something through unevenly.
      if (!paint || paint.stops.some((s) => s.colour.a < 1)) {
        return picture(el, num(el, "stroke-width", 1), look, "Outlines with a pattern");
      }
      const plain = strokeOf({ ...look, stroke: "#000000" });
      stroke = plain && { ...plain, paint };
    }
    return [
      {
        type: "path",
        path,
        ...(fill && { fill }),
        ...(stroke && { stroke }),
        evenOdd: look["fill-rule"] === "evenodd",
      },
    ];
  };

  const text = async (el: SVGGraphicsElement, start: Look): Promise<Item[]> => {
    interface Piece {
      text: string;
      look: Look;
      x?: number | undefined;
      y?: number | undefined;
      shift: number;
      /** How wide the browser set it. */
      width?: number | undefined;
      /** The paragraph or list item it is in. */
      block?: string | undefined;
    }
    const pieces: Piece[] = [];
    const collect = (
      node: Element,
      look: Look,
      shift: number,
      place: Partial<Piece>,
      block?: string | undefined,
    ) => {
      let at = place;
      for (const child of node.childNodes) {
        if (child.nodeType === 3) {
          const value = (child.textContent ?? "").replace(/[\t\r\n]/g, " ");
          if (!value) continue;
          pieces.push({ text: value, look, shift, block, ...at });
          at = {};
        } else if (child.nodeType === 1) {
          const inner = child as Element;
          const own = looks(inner, look);
          const size = Number.parseFloat(own["font-size"] ?? "16");
          const move = inner.getAttribute("baseline-shift");
          collect(
            inner,
            own,
            shift + (move === "super" ? -size / 2 : move === "sub" ? size / 4 : 0),
            {
              x: inner.hasAttribute("x") ? num(inner, "x") : at.x,
              y: inner.hasAttribute("y") ? num(inner, "y") : at.y,
              width: inner.hasAttribute("data-w") ? num(inner, "data-w") : at.width,
            },
            inner.getAttribute("data-b") ?? block,
          );
          at = {};
        }
      }
    };
    collect(el, start, 0, {
      x: el.hasAttribute("x") ? num(el, "x") : undefined,
      y: el.hasAttribute("y") ? num(el, "y") : undefined,
    });

    const styleOf = (look: Look) => {
      const size = Number.parseFloat(look["font-size"] ?? "16");
      const features: Record<string, boolean> = {};
      for (const [, tag, on] of (look["font-feature-settings"] ?? "").matchAll(
        /["'](\w{4})["']\s*(\w*)/g,
      )) {
        features[tag!] = on !== "0" && on !== "off";
      }
      if (look["font-variant-caps"]?.includes("small-caps")) features.smcp = true;
      const axes: Record<string, number> = {};
      for (const [, tag, at] of (look["font-variation-settings"] ?? "").matchAll(
        /["'](\w{4})["']\s*(-?[\d.]+)/g,
      )) {
        axes[tag!] = Number(at);
      }
      return {
        families: (look["font-family"] ?? "").split(","),
        weight: Number(look["font-weight"] === "bold" ? 700 : (look["font-weight"] ?? 400)) || 400,
        italic: look["font-style"] === "italic",
        size,
        letterSpacing: Number.parseFloat(look["letter-spacing"] ?? "0") || 0,
        features,
        axes,
        rtl: look.direction === "rtl",
      };
    };
    /**
     * The letters as wide as the browser set them. Its rounding differs a little from the numbers
     * in the font; a large difference means that it used another font.
     */
    const fitted = (piece: Piece) => {
      const style = styleOf(piece.look);
      if (piece.width === undefined) return style;
      const words = piece.text.trimEnd();
      const own = context.book.shape(words, 0, 0, style);
      const count = [...words].length;
      if (!own || !count) return own && style;
      const off = piece.width - own.width;
      if (Math.abs(off) > Math.max(2, piece.width * 0.04)) return null;
      // Joined letters must stay joined, and a hair's breadth is not worth the numbers.
      if (style.rtl || Math.abs(off) < 0.05) return style;
      return { ...style, tracking: off / count };
    };

    const items: Item[] = [];
    let penX = 0;
    let penY = 0;
    // Pieces that follow one another without a place of their own are aligned together.
    for (let i = 0; i < pieces.length; ) {
      let end = i + 1;
      while (end < pieces.length && pieces[end]!.x === undefined) end++;
      const chunk = pieces.slice(i, end);
      i = end;
      penX = chunk[0]!.x ?? penX;
      penY = chunk[0]!.y ?? penY;
      const styles = chunk.map(fitted);
      const widths = chunk.map((p, k) => {
        const style = styles[k];
        return style ? context.book.shape(p.text, 0, 0, style)?.width : undefined;
      });
      if (widths.some((w) => w === undefined)) {
        const { families } = styleOf(chunk[0]!.look);
        const name = families[0]?.trim().replace(/^["']|["']$/g, "");
        const refused = context.book.refuses(families);
        return picture(
          el,
          8,
          start,
          refused === "forbidden"
            ? `Text in ${name}, because its maker does not allow this font inside a file`
            : refused
              ? `Text in ${name}, because its font file cannot be read`
              : "Text in a font that cannot be embedded",
        );
      }
      const total = (widths as number[]).reduce((a, b) => a + b, 0);
      const anchor = chunk[0]!.look["text-anchor"];
      // Under right-to-left, "start" is the right end.
      const flipped = chunk[0]!.look.direction === "rtl";
      let x = penX - (anchor === "middle" ? total / 2 : (anchor === "end") !== flipped ? total : 0);
      for (const [k, piece] of chunk.entries()) {
        const style = styles[k]!;
        const middle = piece.look["dominant-baseline"] === "middle" ? style.size * 0.3 : 0;
        const y = (piece.y ?? penY) + piece.shift + middle;
        const shaped = context.book.shape(piece.text, x, y, style)!;
        const fill = piece.look.fill ?? "#000000";
        const opacity = Number(piece.look["fill-opacity"] ?? 1);
        const server = byId(ref(fill));
        if (server && !/Gradient$/.test(server.localName)) {
          return picture(el, 8, start, "Text filled with a pattern");
        }
        const paint = server ? gradient(server, el, piece.look, opacity) : undefined;
        const colour =
          (server ? null : colourOf(fill, piece.look, opacity)) ??
          ({ r: 0, g: 0, b: 0, a: paint ? 1 : 0 } satisfies Rgba);
        const edge = strokeOf(piece.look);
        const from = items.length;
        for (const { bolder, ...run } of shaped.runs) {
          const wider: Stroke | undefined = bolder
            ? {
                colour,
                width: bolder,
                cap: 0,
                join: 0,
                miter: 4,
                ...(paint && { paint }),
              }
            : undefined;
          items.push({
            type: "text",
            size: style.size,
            colour,
            ...run,
            ...(paint && { paint }),
            ...((edge ?? wider) && { stroke: edge ?? wider }),
          });
        }
        const words = piece.text.trimEnd();
        const reach = context.book.shape(words, 0, 0, style)?.width ?? shaped.width;
        items.push(
          ...underlines(piece.look, {
            x,
            y,
            // The line of a piece in the middle of a sentence runs on under its last space.
            width:
              piece === pieces.at(-1) || pieces[pieces.indexOf(piece) + 1]?.y
                ? reach
                : shaped.width,
            size: style.size,
            ascent: context.book.ascent(style),
            colour,
            paint,
            letters: shaped.runs.flatMap((run) => context.book.outlines(run, style.size)),
          }),
        );
        // From the right, letters are joined, so the whole piece is drawn a hair wider or narrower
        // instead of moving them apart. It keeps its right end.
        const off = style.rtl && chunk.length === 1 && piece.width ? piece.width - reach : 0;
        if (Math.abs(off) > 0.25) {
          const k = piece.width! / reach;
          const end = x + shaped.width;
          const matrix: Matrix = [k, 0, 0, 1, end * (1 - k), 0];
          items.push({ type: "group", matrix, items: items.splice(from) });
        }
        x += shaped.width;
        if (piece.block !== undefined) {
          items.push({ type: "group", tag: `#${piece.block}`, items: items.splice(from) });
        }
      }
      penX = x;
    }
    return items;
  };

  /** The outline of a shape or of letters, when it is one plain colour. */
  const strokeOf = (look: Look) => {
    const value = look.stroke ?? "none";
    if (value === "none" || ref(value)) return undefined;
    const colour = colourOf(value, look, Number(look["stroke-opacity"] ?? 1));
    if (!colour) return undefined;
    const dash = (look["stroke-dasharray"] ?? "").split(/[\s,]+/).map(Number);
    return {
      colour,
      width: Number.parseFloat(look["stroke-width"] ?? "1"),
      cap: look["stroke-linecap"] === "round" ? 1 : look["stroke-linecap"] === "square" ? 2 : 0,
      join: look["stroke-linejoin"] === "round" ? 1 : look["stroke-linejoin"] === "bevel" ? 2 : 0,
      miter: Number(look["stroke-miterlimit"] ?? 4),
      ...(dash.length && dash.every((d) => d >= 0) && dash.some((d) => d > 0) && { dash }),
      dashOffset: Number.parseFloat(look["stroke-dashoffset"] ?? "0"),
    } satisfies Stroke;
  };

  const underlines = (look: Look, line: Omit<DecoratedLine, "kinds" | "own" | "style">) => {
    const kinds = look["text-decoration"] ?? "";
    if (!kinds || kinds === "none") return [];
    const own = look["text-decoration-color"];
    return decorate({
      ...line,
      kinds,
      style: look["text-decoration-style"] ?? "solid",
      thickness: Number.parseFloat(look["text-decoration-thickness"] ?? "") || undefined,
      offset: Number.parseFloat(look["text-underline-offset"] ?? "") || undefined,
      own: own ? colourOf(own, look, 1) : null,
    });
  };

  const walk = async (el: Element, parent: Look): Promise<Item[]> => {
    context.signal?.throwIfAborted();
    const tag = el.localName;
    /** The element of the page that this is drawn for. */
    const part = el.getAttribute("data-id") ?? undefined;
    if (["defs", "style", "title", "desc", "clipPath", "filter", "pattern"].includes(tag)) {
      return [];
    }
    const node = el as SVGGraphicsElement;
    if (attr(el, "display") === "none" || attr(el, "visibility") === "hidden") return [];
    const look = looks(el, parent);
    const filter = ref(attr(el, "filter"));
    const masked = ref(attr(el, "mask"));
    const blend = attr(el, "mix-blend-mode");
    const isolate = attr(el, "isolation") === "isolate";
    let items: Item[];
    if (filter || masked) {
      const effect = byId(filter);
      const step = effect?.children.length === 1 ? effect.firstElementChild : null;
      const soft = step?.localName === "feGaussianBlur" ? num(step, "stdDeviation") : 0;
      // What is blurred has no fine detail, so fewer pixels show the same.
      const density = soft ? Math.min(context.density, Math.max(0.75, 6 / soft)) : context.density;
      items = await picture(
        node,
        reach(effect),
        parent,
        masked ? "Faded and masked parts" : soft ? "Soft shadows" : "Blur and colour filters",
        density,
      );
      if (!blend && part === undefined) return items;
      return [
        { type: "group", ...(blend && { blend }), ...(part !== undefined && { tag: part }), items },
      ];
    }
    if (tag === "text") items = await text(node, look);
    else if (tag === "image") {
      const href = el.getAttribute("href") ?? el.getAttribute("xlink:href") ?? "";
      if (!href.startsWith("data:")) return [];
      const source = await loadImage(href);
      if (href.startsWith("data:image/svg")) {
        items = await picture(node, 0, parent, "Drawings placed as pictures");
      } else {
        const photo = href.startsWith("data:image/jpeg");
        const jpeg = photo ? new Uint8Array(await (await fetch(href)).arrayBuffer()) : undefined;
        // Turned photos and those with colours of their own are written as they look.
        const facts = jpeg && jpegFacts(jpeg);
        const plain = facts?.parts === 3 && facts.turn === 1 && !facts.profile;
        items = [
          {
            type: "image",
            image: {
              raster: rasterOf(source, source.naturalWidth, source.naturalHeight),
              ...(plain && { jpeg }),
              photo,
            },
            x: num(el, "x"),
            y: num(el, "y"),
            width: num(el, "width"),
            height: num(el, "height"),
          },
        ];
        const words = context.words?.get(el.getAttribute("data-shot") ?? "");
        if (words?.length) items.push({ type: "words", words });
      }
    } else if (tag === "g" || tag === "a" || tag === "svg") {
      items = [];
      for (const child of el.children) items.push(...(await walk(child, look)));
    } else items = await shape(node, look);
    if (!items.length) return [];

    let matrix = matrixOf(el);
    if (tag === "svg" && el !== svg) {
      // A drawing inside the page fits its own view box into its place.
      const view = (el.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
      const width = num(el, "width");
      const height = num(el, "height");
      if (view.length === 4 && view[2]! > 0 && view[3]! > 0) {
        const stretch = el.getAttribute("preserveAspectRatio") === "none";
        const kx = width / view[2]!;
        const ky = height / view[3]!;
        const k = Math.min(kx, ky);
        const [sx, sy] = stretch ? [kx, ky] : [k, k];
        matrix = [
          sx,
          0,
          0,
          sy,
          num(el, "x") + (width - view[2]! * sx) / 2 - view[0]! * sx,
          num(el, "y") + (height - view[3]! * sy) / 2 - view[1]! * sy,
        ];
      }
    }
    const clipper = byId(ref(attr(el, "clip-path")));
    const clipShapes = clipper ? [...clipper.children] : [];
    const clip = clipper
      ? {
          path: clipShapes.flatMap((c) => outlineOf(c) ?? []),
          evenOdd: clipShapes.some((c) => attr(c, "clip-rule") === "evenodd"),
        }
      : undefined;
    const opacity = Number.parseFloat(attr(el, "opacity") || "1");
    if (!matrix && !clip && opacity >= 1 && !blend && !isolate && part === undefined) return items;
    // The transform of an element holds for its clip path too.
    return [
      {
        type: "group",
        ...(matrix && { matrix }),
        ...(clip && { clip }),
        ...(opacity < 1 && { opacity }),
        ...(blend && { blend }),
        ...(isolate && { isolate }),
        ...(part !== undefined && { tag: part }),
        items,
      },
    ];
  };

  try {
    // Fonts load when first used: force layout, then wait for them.
    void inner.body.offsetHeight;
    await inner.fonts?.ready;
    const items: Item[] = [];
    for (const child of svg.children) items.push(...(await walk(child, {})));
    return { items, pictured };
  } finally {
    host.remove();
  }
}
