import {
  type Composition,
  createEffect,
  createLayer,
  type Gradient,
  type Layer,
  type RuneDocument,
} from "@rune/document";

/**
 * A page frame as layers that can be animated: boxes become shapes, text becomes text layers,
 * pictures and drawings become their own layers, all where the page's layout put them.
 */

/** One element of the laid-out page, in page pixels. */
export interface Measured {
  name: string;
  box: { x: number; y: number; width: number; height: number };
  opacity: number;
  background?: string;
  backgroundImage?: string;
  /** Top, right, bottom, left. */
  borders?: { width: number; color: string; style: string }[];
  /** Corner radii, clockwise from top left. */
  radii?: number[];
  shadow?: string;
  textShadow?: string;
  /** Per background, comma separated as computed styles give them. */
  backgroundSize?: string;
  backgroundPosition?: string;
  backgroundRepeat?: string;
  /** The picture asset of a `url()` background. */
  backgroundAsset?: string;
  /** What this element has that no layer can carry. */
  notes?: string[];
  /** Set when the element is a picture or drawing. */
  asset?: {
    id: string;
    kind: "image" | "vector";
    fit: "cover" | "contain" | "fill";
    /** Of a flipped or turned picture: mirrored first, then turned clockwise, seen through `frame`. */
    placed?: { turn: 0 | 90 | 180 | 270; mirrored: boolean; frame: Measured["box"] };
  };
  text?: {
    lines: { x: number; baseline: number; text: string }[];
    family: string;
    size: number;
    weight: number;
    italic: boolean;
    /** Pixels. */
    lineHeight: number;
    tracking: number;
    color: string;
    align: "left" | "center" | "right";
    uppercase: boolean;
    /** Left and right edges of the content box. */
    left: number;
    right: number;
  };
}

/** `rgb()` or `rgba()` as computed styles give them, to hex; nothing when fully clear. */
export function cssColor(value: string | undefined): string | null {
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?/.exec(
    value ?? "",
  );
  if (!m) return null;
  const alpha = m[4]?.endsWith("%") ? Number.parseFloat(m[4]) / 100 : Number(m[4] ?? 1);
  if (alpha <= 0) return null;
  const hex = (n: number) =>
    Math.round(Math.min(255, Math.max(0, n)))
      .toString(16)
      .padStart(2, "0");
  const solid = `#${hex(Number(m[1]))}${hex(Number(m[2]))}${hex(Number(m[3]))}`;
  return alpha >= 1 ? solid : `${solid}${hex(alpha * 255)}`;
}

/** A design colour stays a reference to it, so a later palette change reaches the layers. */
export function tokenOr(doc: RuneDocument, hex: string): string | { token: string } {
  const found = Object.entries(doc.dna.color).find(([, c]) => c.value.toLowerCase() === hex);
  return found ? { token: `color.${found[0]}` } : hex;
}

export function cssGradient(doc: RuneDocument, value: string | undefined): Gradient | null {
  const m = /^(linear|radial)-gradient\((.*)\)$/.exec(value ?? "");
  if (!m) return null;
  const angle = /(-?[\d.]+)deg/.exec(m[2] as string)?.[1];
  const found = [...(m[2] as string).matchAll(/(rgba?\([^)]*\))(?:\s+([\d.]+)%)?/g)];
  if (found.length < 2) return null;
  const stops = found.slice(0, 8).map((s, i) => ({
    color: tokenOr(doc, cssColor(s[1]) ?? "#00000000"),
    at: s[2] !== undefined ? Number(s[2]) : (i / (Math.min(found.length, 8) - 1)) * 100,
  }));
  return {
    type: m[1] as "linear" | "radial",
    ...(m[1] === "linear" && { angle: ((Number(angle ?? 180) % 360) + 360) % 360 }),
    stops: stops.map((s) => ({ ...s, at: Math.min(100, Math.max(0, s.at)) })),
  };
}

/** Splits a CSS list at the commas that are not inside brackets. */
export function cssList(value: string | undefined): string[] {
  if (!value || value === "none") return [];
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < value.length; i++) {
    if (value[i] === "(") depth++;
    else if (value[i] === ")") depth--;
    else if (value[i] === "," && !depth) {
      out.push(value.slice(from, i).trim());
      from = i + 1;
    }
  }
  out.push(value.slice(from).trim());
  return out;
}

/** The first outer shadow of a `box-shadow` or `text-shadow` list, as a drop shadow effect. */
function dropShadow(doc: RuneDocument, value: string | undefined, k: number, drop: Dropped) {
  const all = cssList(value);
  const outer = all.filter((s) => !s.includes("inset") && cssColor(s));
  if (all.some((s) => s.includes("inset"))) drop.add("inner shadows");
  if (outer.length > 1) drop.add("all but the first of several shadows");
  const first = outer[0];
  if (!first) return null;
  const color = cssColor(first) as string;
  const [x = 0, y = 0, blur = 0, spread = 0] = [
    ...first.replace(/rgba?\([^)]*\)/, "").matchAll(/-?[\d.]+/g),
  ].map((m) => Number(m[0]));
  if (spread) drop.add("shadow spread");
  return createEffect("dropShadow", {
    color: { v: tokenOr(doc, color.slice(0, 7)) },
    opacity: { v: color.length > 7 ? r(Number.parseInt(color.slice(7), 16) / 255) : 1 },
    angle: { v: r((Math.atan2(y, x) * 180) / Math.PI) },
    distance: { v: r(Math.min(2000, Math.hypot(x, y) * k)) },
    radius: { v: r(Math.min(500, blur * k)) },
  });
}

type Dropped = Set<string>;

function fontKey(doc: RuneDocument, family: string): string {
  const first = family.split(",")[0]?.replaceAll(/["']/g, "").trim().toLowerCase();
  const found = Object.entries(doc.dna.font).find(([, f]) => f.family.toLowerCase() === first);
  return found?.[0] ?? Object.keys(doc.dna.font)[0] ?? "body";
}

const r = (n: number) => Math.round(n * 100) / 100;

export function pageLayers(
  doc: RuneDocument,
  comp: Composition,
  page: { width: number; height: number },
  elements: readonly Measured[],
): { layers: Layer[]; dropped: string[] } {
  const dropped: Dropped = new Set();
  // The page fits the composition and sits in its middle.
  const k = Math.min(comp.width / page.width, comp.height / page.height);
  const offset = [(comp.width - page.width * k) / 2, (comp.height - page.height * k) / 2] as const;
  const place = (x: number, y: number): [number, number] => [
    r(offset[0] + x * k),
    r(offset[1] + y * k),
  ];
  const out: Layer[] = [];
  const used = new Set(Object.values(comp.layers).map((l) => l.name));
  const named = (name: string) => {
    let next = name.slice(0, 110) || "Layer";
    for (let n = 2; used.has(next); n++) next = `${name.slice(0, 110)} ${n}`;
    used.add(next);
    return next;
  };
  const push = (
    type: "shape" | "text" | "image" | "vector",
    element: Measured,
    name: string,
    position: [number, number],
    scale: [number, number],
    props: Record<string, unknown>,
  ) => {
    const layer = createLayer(comp, type, {
      name: named(name),
      props: props as never,
      transform: {
        position: { v: position },
        scale: { v: scale },
        opacity: { v: r(element.opacity) },
      },
    }) as Layer;
    out.push(layer);
    return layer;
  };

  /** A picture placed in the element's box the way the page fits it there. */
  const picture = (
    e: Measured,
    assetId: string,
    fit: "cover" | "contain" | "fill",
    placed?: NonNullable<Measured["asset"]>["placed"],
  ) => {
    const asset = doc.assets[assetId];
    if (asset?.kind !== "image" && asset?.kind !== "vector") return;
    const size =
      asset.kind === "image"
        ? [asset.storage.width, asset.storage.height]
        : [asset.viewBox[2], asset.viewBox[3]];
    if (!size[0] || !size[1]) return;
    const { box } = e;
    const turn = placed?.turn ?? 0;
    // The box is that of the turned picture; before its turn it lies the other way.
    const sideways = turn % 180 !== 0;
    const [across, down] = sideways ? [box.height, box.width] : [box.width, box.height];
    const [sx, sy] = [across / size[0], down / size[1]];
    const one = fit === "cover" ? Math.max(sx, sy) : fit === "contain" ? Math.min(sx, sy) : 0;
    const scale: [number, number] = one ? [one, one] : [sx, sy];
    if (placed?.mirrored) scale[0] = -scale[0];
    const layer = push(
      asset.kind,
      e,
      asset.name,
      place(box.x + box.width / 2, box.y + box.height / 2),
      [r(scale[0] * k * 10) / 10, r(scale[1] * k * 10) / 10],
      { assetId },
    );
    if (e.radii?.some((v) => v > 0)) dropped.add("rounded corners on pictures");
    if (turn) layer.transform.rotation = { v: turn };
    const frame = placed?.frame ?? box;
    const overflows = placed
      ? box.width > frame.width + 0.5 || box.height > frame.height + 0.5
      : fit === "cover" && Math.abs(sx - sy) > 1e-3;
    if (!overflows) return;
    // What overflows the frame is cut off, as on the page. The mask turns with the picture.
    const middle = [box.x + box.width / 2, box.y + box.height / 2] as const;
    const angle = (-turn * Math.PI) / 180;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const corner = (x: number, y: number) => {
      const [dx, dy] = [x - middle[0], y - middle[1]];
      return [(dx * cos - dy * sin) / scale[0], (dx * sin + dy * cos) / scale[1]] as const;
    };
    const [p, q] = [
      corner(frame.x, frame.y),
      corner(frame.x + frame.width, frame.y + frame.height),
    ];
    const [left, right] = [Math.min(p[0], q[0]), Math.max(p[0], q[0])];
    const [top, bottom] = [Math.min(p[1], q[1]), Math.max(p[1], q[1])];
    layer.masks = [
      {
        id: `m_${layer.id.slice(2)}`,
        mode: "add",
        path: {
          v: {
            closed: true,
            points: [
              { p: [r(left), r(top)] },
              { p: [r(right), r(top)] },
              { p: [r(right), r(bottom)] },
              { p: [r(left), r(bottom)] },
            ],
          },
        },
        feather: { v: 0 },
        expansion: { v: 0 },
        opacity: { v: 1 },
      },
    ];
  };

  for (const e of elements) {
    const { box } = e;
    if (box.width < 0.5 || box.height < 0.5 || e.opacity <= 0) continue;
    for (const note of e.notes ?? []) dropped.add(note);
    const centre = place(box.x + box.width / 2, box.y + box.height / 2);
    const before = out.length;

    const [top, ...sides] = e.borders ?? [];
    const even =
      !top || sides.every((s) => s.width === top.width && (!s.width || s.color === top.color));
    if (!even) dropped.add("borders that differ by side");
    const stroke = even && top && top.width > 0 ? cssColor(top.color) : null;
    if (stroke && top?.style !== "solid") dropped.add("dashed and dotted borders");
    const radii = e.radii ?? [];
    if (radii.some((v) => v !== radii[0])) dropped.add("corners that differ");
    const rounded = Math.min(radii[0] ?? 0, Math.min(box.width, box.height) / 2);

    const paintBox = (props: Record<string, unknown>) =>
      push("shape", e, e.name, centre, [r(k), r(k)], {
        size: { v: [r(box.width), r(box.height)] },
        radius: { v: r(rounded) },
        fill: null,
        stroke: null,
        strokeWidth: { v: 0 },
        ...props,
      });
    let topShape: Layer | null = null;
    const fill = cssColor(e.background);
    if (fill) topShape = paintBox({ fill: { v: tokenOr(doc, fill) } });

    // The first background of the list lies on top, so they are added from the last.
    const backgrounds = cssList(e.backgroundImage);
    let gradients = 0;
    let pictures = 0;
    for (let i = backgrounds.length - 1; i >= 0; i--) {
      const value = backgrounds[i] as string;
      if (value.startsWith("url(")) {
        if (!e.backgroundAsset || pictures++) {
          dropped.add("extra or unknown background pictures");
          continue;
        }
        const size = cssList(e.backgroundSize)[i] ?? "cover";
        const position = cssList(e.backgroundPosition)[i] ?? "50% 50%";
        if (size !== "cover" && size !== "contain") dropped.add("background picture sizes");
        if (position !== "50% 50%" && position !== "center") {
          dropped.add("background picture positions");
        }
        if ((cssList(e.backgroundRepeat)[i] ?? "no-repeat") !== "no-repeat") {
          dropped.add("tiled backgrounds");
        }
        picture(e, e.backgroundAsset, size === "contain" ? "contain" : "cover");
        topShape = null;
        continue;
      }
      const gradient = cssGradient(doc, value);
      if (!gradient || gradients++) {
        dropped.add("some background gradients");
        continue;
      }
      if ((value.match(/rgba?\(/g)?.length ?? 0) > 8) dropped.add("gradient stops beyond eight");
      topShape = paintBox({ fill: { v: "#ffffff" }, fillGradient: gradient });
    }

    if (e.asset) picture(e, e.asset.id, e.asset.fit, e.asset.placed);
    if (stroke) {
      const paint = {
        stroke: { v: tokenOr(doc, stroke) },
        strokeWidth: { v: r(top?.width ?? 0) },
      };
      if (topShape && !e.asset) Object.assign(topShape.props, paint);
      else paintBox(paint);
    }

    const shadow = dropShadow(doc, e.shadow, k, dropped);
    const lowest = out[before];
    if (shadow && lowest) lowest.effects = [shadow];
    else if (shadow) dropped.add("shadows of empty boxes");

    const t = e.text;
    const first = t?.lines[0];
    if (t && first) {
      const text = t.lines.map((l) => l.text).join("\n");
      const x =
        t.align === "left" ? first.x : t.align === "right" ? t.right : (t.left + t.right) / 2;
      const shown = t.uppercase ? text.toUpperCase() : text;
      const written = push(
        "text",
        e,
        shown.split("\n")[0]?.slice(0, 40) || e.name,
        place(x, first.baseline),
        [r(k), r(k)],
        {
          text: shown.slice(0, 10000),
          font: { token: `font.${fontKey(doc, t.family)}` },
          weight: Math.min(900, Math.max(100, Math.round(t.weight))),
          ...(t.italic && { italic: true }),
          size: { v: r(t.size) },
          tracking: { v: r(Math.min(20, Math.max(-1, t.tracking / t.size))) },
          leading: { v: r(Math.min(10, Math.max(0.1, t.lineHeight / t.size))) },
          align: t.align,
          fill: { v: tokenOr(doc, cssColor(t.color) ?? "#000000") },
        },
      );
      const cast = dropShadow(doc, e.textShadow, k, dropped);
      if (cast) written.effects = [cast];
    }
  }
  return { layers: out, dropped: [...dropped] };
}
