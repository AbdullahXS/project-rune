/**
 * The compiler's SVG of a frame as drawing instructions for a PDF: shapes and letters stay shapes
 * and letters. What a PDF cannot say, such as a blur, is drawn by the browser as a picture and
 * placed where it belongs; each such case is named.
 */
import { parseColor, parsePath, toCubicSubpaths } from "@rune/graphics";
import {
  type FontBook,
  type Item,
  type Matrix,
  type Paint,
  type PathOp,
  type Raster,
  type Rgba,
  rect,
  type Stop,
} from "@rune/print";

export interface VectorContext {
  book: FontBook;
  /** Picture pixels for each page pixel where something has to be drawn as a picture. */
  density: number;
  /** `@font-face` rules for text that is drawn as a picture. */
  fontCss: string;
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
  "letter-spacing",
  "text-anchor",
  "direction",
  "dominant-baseline",
  "text-decoration",
] as const;
type Look = Partial<Record<(typeof INHERITED)[number], string>>;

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
  return out;
}

function colourOf(value: string, look: Look, opacity: number): Rgba | null {
  const text = value === "currentColor" ? (look.color ?? "#000000") : value;
  const c = parseColor(text);
  return c && { r: c.r, g: c.g, b: c.b, a: c.a * opacity };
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

export async function vectorise(svgText: string, context: VectorContext): Promise<Vectorised> {
  const parsed = new DOMParser().parseFromString(svgText, "image/svg+xml");
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = "position:fixed;left:-100000px;top:0;visibility:hidden";
  const svg = document.importNode(parsed.documentElement, true) as unknown as SVGSVGElement;
  host.append(svg);
  document.body.append(host);
  const pictured = new Set<string>();
  const defs = [...svg.querySelectorAll(":scope > defs")].map((d) => d.outerHTML).join("");
  const byId = (id: string | undefined) =>
    id ? svg.querySelector(`[id="${CSS.escape(id)}"]`) : null;

  /** Draws one element by itself with the browser, covering its box in its parent's space. */
  const picture = async (el: SVGGraphicsElement, pad: number, look: Look, why: string) => {
    context.signal?.throwIfAborted();
    pictured.add(why);
    const box = el.getBBox();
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
    const k = Math.min(context.density, Math.sqrt(24_000_000 / (width * height)));
    const w = Math.ceil(width * k);
    const h = Math.ceil(height * k);
    // Blend modes belong to the file, not to the picture of one part.
    const copy = el.cloneNode(true) as SVGGraphicsElement;
    copy.style.removeProperty("mix-blend-mode");
    const inherited = Object.entries(look)
      .map(([name, value]) => `${name}="${value.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`)
      .join(" ");
    const css = context.fontCss.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const alone = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x0} ${y0} ${width} ${height}" preserveAspectRatio="none"><style>${css}</style>${defs}<g ${inherited}>${new XMLSerializer().serializeToString(copy)}</g></svg>`;
    const image = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(alone)}`);
    await image.decode().catch(() => undefined);
    return [
      {
        type: "image",
        image: { raster: rasterOf(image, w, h) },
        x: x0,
        y: y0,
        width,
        height,
      } satisfies Item,
    ];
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

  const shape = async (el: SVGGraphicsElement, look: Look): Promise<Item[]> => {
    const path = outlineOf(el);
    if (!path?.length) return [];
    const opacity = (name: "fill-opacity" | "stroke-opacity") => Number(look[name] ?? 1);
    let fill: Paint | undefined;
    const fillValue = look.fill ?? "#000000";
    const server = byId(ref(fillValue));
    if (server) {
      if (!/Gradient$/.test(server.localName)) {
        return picture(el, 0, look, "Repeating patterns");
      }
      fill = gradient(server, el, look, opacity("fill-opacity"));
    } else if (fillValue !== "none" && el.localName !== "line") {
      const colour = colourOf(fillValue, look, opacity("fill-opacity"));
      if (colour) fill = { type: "solid", colour };
    }
    const strokeValue = look.stroke ?? "none";
    if (ref(strokeValue)) return picture(el, num(el, "stroke-width", 1), look, "Gradient outlines");
    const ink =
      strokeValue === "none" ? null : colourOf(strokeValue, look, opacity("stroke-opacity"));
    const dash = (look["stroke-dasharray"] ?? "").split(/[\s,]+/).map(Number);
    return [
      {
        type: "path",
        path,
        ...(fill && { fill }),
        ...(ink && {
          stroke: {
            colour: ink,
            width: Number.parseFloat(look["stroke-width"] ?? "1"),
            cap:
              look["stroke-linecap"] === "round" ? 1 : look["stroke-linecap"] === "square" ? 2 : 0,
            join:
              look["stroke-linejoin"] === "round" ? 1 : look["stroke-linejoin"] === "bevel" ? 2 : 0,
            miter: Number(look["stroke-miterlimit"] ?? 4),
            ...(dash.length && dash.every((d) => d > 0) && { dash }),
            dashOffset: Number.parseFloat(look["stroke-dashoffset"] ?? "0"),
          },
        }),
        evenOdd: look["fill-rule"] === "evenodd",
      },
    ];
  };

  const text = async (el: SVGGraphicsElement, start: Look): Promise<Item[]> => {
    const plainText =
      !(start.stroke && start.stroke !== "none") &&
      !ref(start.fill ?? "") &&
      !el.querySelector("[stroke], [fill^='url']");
    if (!plainText) return picture(el, 8, start, "Text with a gradient or an outline");

    interface Piece {
      text: string;
      look: Look;
      x?: number | undefined;
      y?: number | undefined;
      shift: number;
    }
    const pieces: Piece[] = [];
    const collect = (node: Element, look: Look, shift: number, place: Partial<Piece>) => {
      let at = place;
      for (const child of node.childNodes) {
        if (child.nodeType === 3) {
          const value = (child.textContent ?? "").replace(/[\t\r\n]/g, " ");
          if (!value) continue;
          pieces.push({ text: value, look, shift, x: at.x, y: at.y });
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
            },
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
      return {
        families: (look["font-family"] ?? "").split(","),
        weight: Number(look["font-weight"] === "bold" ? 700 : (look["font-weight"] ?? 400)) || 400,
        italic: look["font-style"] === "italic",
        size,
        letterSpacing: Number.parseFloat(look["letter-spacing"] ?? "0") || 0,
        features,
        rtl: look.direction === "rtl",
      };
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
      const widths = chunk.map((p) => context.book.shape(p.text, 0, 0, styleOf(p.look))?.width);
      if (widths.some((w) => w === undefined)) {
        return picture(el, 8, start, "Text in a font that cannot be embedded");
      }
      const total = (widths as number[]).reduce((a, b) => a + b, 0);
      const anchor = chunk[0]!.look["text-anchor"];
      // Under right-to-left, "start" is the right end.
      const flipped = chunk[0]!.look.direction === "rtl";
      let x = penX - (anchor === "middle" ? total / 2 : (anchor === "end") !== flipped ? total : 0);
      for (const piece of chunk) {
        const style = styleOf(piece.look);
        const middle = piece.look["dominant-baseline"] === "middle" ? style.size * 0.3 : 0;
        const y = (piece.y ?? penY) + piece.shift + middle;
        const shaped = context.book.shape(piece.text, x, y, style)!;
        const colour = colourOf(
          piece.look.fill ?? "#000000",
          piece.look,
          Number(piece.look["fill-opacity"] ?? 1),
        );
        if (!colour) continue;
        for (const run of shaped.runs) {
          items.push({ type: "text", size: style.size, colour, ...run });
        }
        const line = (at: number) =>
          items.push({
            type: "path",
            path: rect(x, y + at, shaped.width, style.size * 0.06),
            fill: { type: "solid", colour },
          });
        const decoration = piece.look["text-decoration"] ?? "";
        if (decoration.includes("underline")) line(style.size * 0.1);
        if (decoration.includes("line-through")) line(-style.size * 0.3);
        x += shaped.width;
      }
      penX = x;
    }
    return items;
  };

  const walk = async (el: Element, parent: Look): Promise<Item[]> => {
    context.signal?.throwIfAborted();
    const tag = el.localName;
    if (["defs", "style", "title", "desc", "clipPath", "filter", "pattern"].includes(tag)) {
      return [];
    }
    const node = el as SVGGraphicsElement;
    if (attr(el, "display") === "none" || attr(el, "visibility") === "hidden") return [];
    const look = looks(el, parent);
    const filter = ref(attr(el, "filter"));
    const masked = ref(attr(el, "mask"));
    const blend = attr(el, "mix-blend-mode");
    let items: Item[];
    if (filter || masked) {
      items = await picture(node, reach(byId(filter)), parent, "Shadows, blur and colour filters");
      return blend ? [{ type: "group", blend, items }] : items;
    }
    if (tag === "text") items = await text(node, look);
    else if (tag === "image") {
      const href = el.getAttribute("href") ?? el.getAttribute("xlink:href") ?? "";
      if (!href.startsWith("data:")) return [];
      const source = await loadImage(href);
      if (href.startsWith("data:image/svg")) {
        items = await picture(node, 0, parent, "Drawings placed as pictures");
      } else {
        const jpeg = href.startsWith("data:image/jpeg")
          ? new Uint8Array(await (await fetch(href)).arrayBuffer())
          : undefined;
        items = [
          {
            type: "image",
            image: {
              raster: rasterOf(source, source.naturalWidth, source.naturalHeight),
              jpeg,
            },
            x: num(el, "x"),
            y: num(el, "y"),
            width: num(el, "width"),
            height: num(el, "height"),
          },
        ];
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
    if (!matrix && !clip && opacity >= 1 && !blend) return items;
    // The transform of an element holds for its clip path too.
    return [
      {
        type: "group",
        ...(matrix && { matrix }),
        ...(clip && { clip }),
        ...(opacity < 1 && { opacity }),
        ...(blend && { blend }),
        items,
      },
    ];
  };

  try {
    const items: Item[] = [];
    for (const child of svg.children) items.push(...(await walk(child, {})));
    return { items, pictured };
  } finally {
    host.remove();
  }
}
