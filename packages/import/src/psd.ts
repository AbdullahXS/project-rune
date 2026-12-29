/** A Photoshop file as pages with live text, drawings, pictures and groups. */
import {
  createId,
  type Gradient,
  type IdFactory,
  PathDataSchema,
  type VectorAsset,
  type VectorNode,
} from "@rune/document";
import { assetBounds, formatNumber } from "@rune/graphics";
import { combine, FillRule, pathData } from "@rune/graphics/boolean";
import {
  adjuster,
  between,
  contentBounds,
  groupLayer,
  hasFine,
  intersect,
  isEmpty,
  type Layer,
  LayerReader,
  type Mask,
  type Picture,
  type PixelLayer,
  picture as pictureOf,
  polygon,
  type Rect,
  Refusal,
  readPixel,
  renderCpu,
} from "@rune/raster";
import { openPsd } from "@rune/raster/psd";
import type {
  BezierPath,
  LayerEffectsInfo,
  Layer as PsdLayer,
  TextStyle,
  UnitsValue,
  VectorContent,
} from "ag-psd";
import { hex, psdColour as rawColour } from "./colour.ts";
import { readFontName } from "./names.ts";
import {
  around,
  type Box,
  CannotOpen,
  type GroupPart,
  type ImportedFile,
  type ImportedPage,
  type Look,
  type Part,
  type PicturePart,
  type Pictures,
  Report,
  room,
  shifted,
  type TextPart,
  type TextRunPart,
  type VectorPart,
} from "./parts.ts";
import { scaled } from "./svg.ts";

export interface PsdOptions {
  name?: string;
  ids?: IdFactory;
}

const MAX_SIDE = 10_000;
/** Pixels of all pictures together, as they are held while they are packed. */
const MAX_TOTAL = 400_000_000;

/** What CSS can do by itself, and what comes nearest to the rest. */
const NEAREST: Record<string, string> = {
  "linear dodge": "screen",
  "lighter color": "lighten",
  "linear burn": "multiply",
  "darker color": "darken",
  "vivid light": "hard-light",
  "linear light": "hard-light",
  "pin light": "hard-light",
  "hard mix": "hard-light",
  subtract: "difference",
  divide: "color-dodge",
  dissolve: "normal",
};
const CSS_BLENDS = new Set(
  "multiply screen overlay darken lighten color-dodge color-burn hard-light soft-light difference exclusion hue saturation color luminosity".split(
    " ",
  ),
);

const px = (u: UnitsValue | undefined, dpi = 72): number => {
  if (!u) return 0;
  const inch = {
    Points: 1 / 72,
    Picas: 1 / 6,
    Millimeters: 1 / 25.4,
    Centimeters: 1 / 2.54,
    Inches: 1,
  };
  const factor = (inch as Record<string, number>)[u.units];
  return factor === undefined ? u.value : u.value * factor * dpi;
};

interface Scope {
  /** Adjustments that lie above, the nearest first. */
  above: Extract<Layer, { kind: "adjust" }>[];
  /** Masks of the groups around, from the inside out. */
  masks: { mask: Mask; name: string }[];
}

export function openPhotoshop(file: Uint8Array, options: PsdOptions = {}): ImportedFile {
  const { ids = createId } = options;
  let opened: ReturnType<typeof openPsd>;
  try {
    // What lies inside smart objects is not asked for: a page shows their pixels.
    opened = openPsd(file, "keep", Number.POSITIVE_INFINITY);
  } catch (error) {
    if (error instanceof Refusal) throw new CannotOpen(error.message);
    throw error;
  }
  const { psd } = opened;
  const report = new Report();
  const pictures: Pictures = new Map();
  let pixels = 0;
  /** Pictures with masks or adjustments. */
  let layered = 0;
  const wide = opened.space !== "srgb";
  for (const note of opened.notes) {
    if (note.startsWith("Colours of")) report.changed(note.replace(/\.$/, ""));
  }
  /** A plain colour of the file, for a page, which writes colours in sRGB. */
  const psdColour = (c: Parameters<typeof rawColour>[0], opacity = 1): string | null => {
    const made = rawColour(c, opacity);
    if (!made || !opened.toScreen) return made;
    const px = Uint8ClampedArray.from([
      ...[1, 3, 5].map((i) => Number.parseInt(made.slice(i, i + 2), 16)),
      255,
    ]);
    opened.toScreen(px);
    const [r = 0, g = 0, b = 0] = px;
    return `${hex(r, g, b)}${made.slice(7)}`;
  };
  if (psd.bitsPerChannel === 16)
    report.changed("The page shows 8 bits per channel; the photo editor has all 16");
  else if (psd.bitsPerChannel === 32) report.changed("32 bits per channel became 8");
  if (psd.colorMode !== undefined && psd.colorMode !== 3)
    report.changed("Colours were changed to RGB");

  const rasterOf = (l: PsdLayer): Layer | undefined => {
    const id = opened.ids.get(l);
    return id === undefined ? undefined : opened.picture.layers[id];
  };
  const nameOf = (l: PsdLayer) => (l.name ?? "").trim().slice(0, 120) || "Layer";
  const active = (m: Mask | null | undefined): m is Mask => Boolean(m?.on);

  // ── looks ──────────────────────────────────────────────────────────────────
  const blendOf = (l: PsdLayer): string | undefined => {
    const own = l.blendMode ?? "normal";
    if (own === "normal" || own === "pass through") return undefined;
    const css = own.replaceAll(" ", "-");
    if (CSS_BLENDS.has(css)) return css;
    const near = NEAREST[own] ?? "normal";
    report.changed(`Blend mode “${own}” became “${near.replaceAll("-", " ")}”`, nameOf(l));
    return near === "normal" ? undefined : near;
  };
  const lookOf = (l: PsdLayer): Omit<Look, "box"> => {
    const opacity = Math.max(0, Math.min(1, (l.opacity ?? 1) * (l.fillOpacity ?? 1)));
    const blend = blendOf(l);
    return {
      name: nameOf(l),
      ...(opacity < 0.999 && { opacity }),
      ...(blend && { blend }),
      ...(l.hidden && { hidden: true }),
    };
  };

  /** Effects that an element can have as well. The rest is named. */
  const effectsOf = (l: PsdLayer, on: Part["kind"]) => {
    const fx = l.effects;
    const out: {
      shadow?: Look["shadow"];
      fill?: string;
      gradient?: Gradient | undefined;
      stroke?: { width: number; color: string; position: string };
    } = {};
    if (!fx || fx.disabled) return out;
    const name = nameOf(l);
    const isOn = <T extends { enabled?: boolean }>(e: T | undefined): e is T =>
      Boolean(e && e.enabled !== false);
    const drops = (fx.dropShadow ?? []).filter(isOn);
    const [drop] = drops;
    if (drop) {
      const angle = ((drop.angle ?? 120) * Math.PI) / 180;
      const far = px(drop.distance);
      out.shadow = {
        x: Math.round(-Math.cos(angle) * far * 10) / 10,
        y: Math.round(Math.sin(angle) * far * 10) / 10,
        blur: px(drop.size),
        color: psdColour(drop.color, drop.opacity ?? 0.75) ?? "#000000BF",
      };
      if (drops.length > 1) report.dropped("Second shadows were left out", name);
    }
    if (isOn(fx.outerGlow)) {
      const glow = fx.outerGlow;
      if (!out.shadow) {
        out.shadow = {
          x: 0,
          y: 0,
          blur: px(glow.size),
          color: psdColour(glow.color, glow.opacity ?? 0.75) ?? "#FFFFFFBF",
        };
        report.changed("A glow became a shadow around the shape", name);
      } else report.dropped("Glows were left out", name);
    }
    const fill = (fx.solidFill ?? []).find(isOn);
    if (fill) {
      const colour = psdColour(fill.color);
      if (colour && (fill.opacity ?? 1) > 0.98) out.fill = colour;
      else report.dropped("Colour laid over a layer was left out", name);
    }
    const graded = (fx.gradientOverlay ?? []).find(isOn);
    if (graded) {
      const made =
        graded.gradient?.type === "solid" && on !== "picture"
          ? gradientOf(
              {
                ...graded.gradient,
                style: graded.type,
                angle: graded.angle,
                reverse: graded.reverse,
              },
              name,
            )
          : undefined;
      if (made) out.gradient = made;
      else report.dropped("Gradients laid over a layer were left out", name);
    }
    const stroke = (fx.stroke ?? []).find(isOn);
    if (stroke) {
      const colour =
        stroke.fillType === "color" ? psdColour(stroke.color, stroke.opacity ?? 1) : null;
      if (colour && on !== "picture") {
        out.stroke = {
          width: px(stroke.size),
          color: colour,
          position: stroke.position ?? "outside",
        };
      } else report.dropped("Outlines around a layer were left out", name);
    }
    const rest: [keyof LayerEffectsInfo, string][] = [
      ["innerShadow", "Inner shadows were left out"],
      ["innerGlow", "Inner glows were left out"],
      ["bevel", "Bevels were left out"],
      ["satin", "Satin was left out"],
      ["patternOverlay", "Patterns laid over a layer were left out"],
    ];
    for (const [key, text] of rest) {
      const one = fx[key];
      if ([one].flat().some((e) => isOn(e as { enabled?: boolean } | undefined))) {
        report.dropped(text, name);
      }
    }
    return out;
  };

  const gradientOf = (
    g: Extract<VectorContent, { type: "solid" }>,
    name: string,
  ): Gradient | undefined => {
    const { style = "linear" } = g;
    if (style !== "linear" && style !== "radial") {
      report.changed(`A gradient of the kind “${style}” became a straight one`, name);
    }
    const colours = [...g.colorStops].sort((a, b) => a.location - b.location);
    const clear = [...g.opacityStops].sort((a, b) => a.location - b.location);
    if (colours.length === 0) return undefined;
    const alphaAt = (at: number): number => {
      const next = clear.findIndex((s) => s.location >= at);
      if (clear.length === 0) return 1;
      if (next === 0) return clear[0]?.opacity ?? 1;
      if (next < 0) return clear.at(-1)?.opacity ?? 1;
      const [a, b] = [clear[next - 1], clear[next]];
      if (!a || !b) return 1;
      return (
        a.opacity + ((b.opacity - a.opacity) * (at - a.location)) / (b.location - a.location || 1)
      );
    };
    let stops = colours.map((s) => ({
      color: psdColour(s.color, alphaAt(s.location)) ?? "#000000",
      at: Math.round(Math.max(0, Math.min(1, s.location)) * 1000) / 10,
    }));
    if (stops.length === 1)
      stops = [
        { ...(stops[0] as (typeof stops)[0]), at: 0 },
        { ...(stops[0] as (typeof stops)[0]), at: 100 },
      ];
    if (stops.length > 8) {
      report.changed("A gradient had more than 8 colours and was simplified", name);
      stops = Array.from(
        { length: 8 },
        (_, i) => stops[Math.round((i * (stops.length - 1)) / 7)] as (typeof stops)[0],
      );
    }
    if (g.reverse)
      stops = stops.map((s) => ({ ...s, at: Math.round((100 - s.at) * 10) / 10 })).reverse();
    return {
      type: style === "radial" ? "radial" : "linear",
      ...(style !== "radial" && { angle: (((90 - (g.angle ?? 90)) % 360) + 360) % 360 }),
      stops,
    };
  };

  // ── text ───────────────────────────────────────────────────────────────────
  const textOf = (l: PsdLayer, scope: Scope): TextPart | null => {
    const t = l.text;
    if (!t) return null;
    const name = nameOf(l);
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Photoshop's sign for a new line.
    const text = t.text.replace(/\r\n?|\u0003/g, "\n").replace(/\n+$/, "");
    if (!text.trim()) return null;
    const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = t.transform ?? [];
    const scale = Math.hypot(c, d) || 1;
    let rotate = Math.round(((Math.atan2(b, a) * 180) / Math.PI) * 100) / 100;
    if (Math.abs(rotate) < 0.01) rotate = 0;
    if (Math.abs(a * c + b * d) > 0.03 * scale * scale) {
      report.changed("Leaning text was set straight", name);
    }
    if (t.warp?.style && t.warp.style !== "none")
      report.changed("Warped text was set straight", name);
    if (t.textPath?.data?.type === 2 || t.textOnPath)
      report.changed("Text on a path was set straight", name);
    if (t.orientation === "vertical")
      report.changed("Vertical text was set from left to right", name);

    // Each run says only what differs from the style of the whole.
    const styled: { start: number; end: number; style: TextStyle }[] = [];
    let at = 0;
    for (const run of t.styleRuns?.length ? t.styleRuns : [{ length: text.length, style: {} }]) {
      const end = Math.min(text.length, at + run.length);
      if (end > at) styled.push({ start: at, end, style: { ...t.style, ...run.style } });
      at += run.length;
    }
    if (styled.length === 0) return null;
    const main = styled.reduce((p, q) => (q.end - q.start > p.end - p.start ? q : p)).style;
    const sizeOf = (s: TextStyle) => (s.fontSize ?? 12) * scale;
    const faceOf = (s: TextStyle) => {
      const said = readFontName(s.font?.name ?? "");
      return {
        ...said,
        weight: s.fauxBold ? Math.max(700, said.weight) : said.weight,
        italic: said.italic || Boolean(s.fauxItalic),
      };
    };
    const face = faceOf(main);
    const colourOf = (s: TextStyle) => {
      if (s.fillFlag === false) return "transparent";
      const made = psdColour(s.fillColor) ?? "#000000";
      return adjusted(made, scope, name, l);
    };
    const size = sizeOf(main);
    const colour = colourOf(main);
    const runs = styled.flatMap(({ start, end, style }): TextRunPart[] => {
      const k = Math.round((sizeOf(style) / size) * 100) / 100;
      const own = faceOf(style);
      const run: TextRunPart = {
        start,
        end,
        ...(own.weight !== face.weight && { weight: own.weight }),
        ...(own.italic !== face.italic && { italic: own.italic }),
        ...(style.underline && { underline: true as const }),
        ...(style.strikethrough && { strike: true as const }),
        ...(colourOf(style) !== colour && { color: colourOf(style) }),
        ...(Math.abs(k - 1) > 0.01 && { scale: k }),
        ...(style.fontBaseline === 1 && { script: "super" as const }),
        ...(style.fontBaseline === 2 && { script: "sub" as const }),
      };
      return Object.keys(run).length > 2 ? [run] : [];
    });
    const fonts = new Set(styled.map((s) => faceOf(s.style).family));
    if (fonts.size > 1)
      report.changed("A text with several fonts keeps the one most of it has", name);
    const paragraph = {
      ...t.paragraphStyle,
      ...(t.paragraphStyleRuns ?? [])[0]?.style,
    };
    const kind = paragraph.justification ?? "left";
    const align = kind.startsWith("justify")
      ? ("justify" as const)
      : (kind as "left" | "right" | "center");
    const leading =
      main.autoLeading === false && main.leading
        ? main.leading * scale
        : size * (paragraph.autoLeading ?? 1.2);
    const lineHeight = Math.max(0.5, Math.min(4, leading / size));
    const caps = main.fontCaps === 2 || main.fontCaps === 1;
    if (main.fontCaps === 1) report.changed("Small capitals became capitals", name);

    const raster = rasterOf(l);
    const drawn =
      raster?.kind === "pixels"
        ? contentBounds(raster.surface)
        : { x: 0, y: 0, width: 0, height: 0 };
    const lines = text.split("\n").length;
    const boxed = t.shapeType === "box" && t.boxBounds?.length === 4;
    let box: Box;
    let baseline: number;
    const above = (lineHeight / 2 + 0.34) * size;
    if (boxed) {
      const [left = 0, top = 0, right = 0, bottom = 0] = t.boxBounds as number[];
      const stretch = Math.hypot(a, b) || 1;
      const width = (right - left) * stretch;
      const height = Math.max((bottom - top) * scale, lines * lineHeight * size);
      const centre = { x: (left + right) / 2, y: (top + bottom) / 2 };
      const cx = a * centre.x + c * centre.y + e;
      const cy = b * centre.x + d * centre.y + f;
      box = { x: cx - width / 2, y: cy - height / 2, width, height };
      baseline = box.y + 0.76 * size;
      // Where the letters were drawn says more than any rule about fonts.
      if (!rotate && !isEmpty(drawn)) {
        const tall = /[A-Z0-9bdfhklt\u00c0-\u024f]/.test(text.split("\n")[0] ?? "") || caps;
        baseline = drawn.y + (tall ? 0.72 : 0.52) * size;
      }
    } else {
      // Point text stands on its place: the base line of the first line.
      const long = Math.max(...text.split("\n").map((line) => line.length));
      const width = !rotate && !isEmpty(drawn) ? drawn.width : Math.max(size, long * size * 0.5);
      const height = lines * lineHeight * size;
      const shift = align === "center" ? -width / 2 : align === "right" ? -width : 0;
      const angle = (rotate * Math.PI) / 180;
      const lx = shift + width / 2;
      const ly = height / 2 - above;
      const cx = e + lx * Math.cos(angle) - ly * Math.sin(angle);
      const cy = f + lx * Math.sin(angle) + ly * Math.cos(angle);
      box = { x: cx - width / 2, y: cy - height / 2, width, height };
      baseline = box.y + above;
    }
    const fx = effectsOf(l, "text");
    if (fx.gradient) report.dropped("Gradients on text were left out", name);
    maskNote(l, scope, "text", box);
    return {
      kind: "text",
      ...lookOf(l),
      box,
      ...(rotate && { rotate }),
      ...(fx.shadow && { shadow: fx.shadow }),
      text,
      runs,
      family: face.family,
      size,
      weight: face.weight,
      italic: face.italic,
      color: fx.fill ?? colour,
      ...(fx.stroke && { stroke: { width: fx.stroke.width, color: fx.stroke.color } }),
      align,
      lineHeight,
      spacing: (main.tracking ?? 0) / 1000,
      baseline,
      ...(boxed && { flows: true }),
      ...(!boxed &&
        lines === 1 &&
        !rotate &&
        !isEmpty(drawn) &&
        !fx.stroke && { widths: [drawn.width] }),
      ...(caps && { caps: "uppercase" as const }),
    };
  };

  /** A plain colour as the adjustment layers above leave it. */
  const adjusted = (colour: string, scope: Scope, name: string, l: PsdLayer): string => {
    let now = colour;
    for (const layer of scope.above) {
      if (layer.mask?.on) {
        const at = rasterOf(l);
        const b = at?.kind === "pixels" ? contentBounds(at.surface) : null;
        const middle =
          b && !isEmpty(b)
            ? readPixel(
                layer.mask.surface,
                Math.round(b.x + b.width / 2) - layer.mask.x,
                Math.round(b.y + b.height / 2) - layer.mask.y,
              )[0]
            : layer.mask.surface.fill;
        if ((middle ?? 0) < 128) continue;
        report.changed("A masked adjustment above it changes the whole of it", name);
      }
      if (layer.blend !== "normal") {
        report.changed("An adjustment above it was not applied to text and shapes", name);
        continue;
      }
      const v = [1, 3, 5].map((i) => Number.parseInt(now.slice(i, i + 2), 16) / 255);
      const four = new Float32Array([...v, 1] as number[]);
      adjuster(layer.adjust)(four);
      const mixed = v.map((old, i) => old + ((four[i] as number) - old) * layer.opacity);
      const made = rawColour({
        r: (mixed[0] as number) * 255,
        g: (mixed[1] as number) * 255,
        b: (mixed[2] as number) * 255,
      });
      now = (made ?? now) + (now.length === 9 ? now.slice(7) : "");
    }
    return now;
  };

  /** Live elements have no mask of pixels. One that shows all of them is no loss. */
  const maskNote = (l: PsdLayer, scope: Scope, what: string, box: Box) => {
    const own = rasterOf(l)?.mask;
    const list = [...(own ? [own] : []), ...scope.masks.map((m) => m.mask)];
    for (const m of list) {
      if (!m.on) continue;
      const spots = [0.05, 0.5, 0.95].flatMap((x) => [0.1, 0.5, 0.9].map((y) => [x, y] as const));
      const all = spots.every(
        ([x, y]) =>
          (readPixel(
            m.surface,
            Math.round(box.x + box.width * x) - m.x,
            Math.round(box.y + box.height * y) - m.y,
          )[0] ?? 0) > 200,
      );
      if (!all)
        report.dropped(`A mask on ${what === "text" ? "text" : "a shape"} was left out`, nameOf(l));
    }
  };

  // ── shapes ─────────────────────────────────────────────────────────────────
  const outlineOf = (path: BezierPath): string => {
    const n = formatNumber;
    const { knots } = path;
    const first = knots[0]?.points;
    if (!first || knots.length < 2) return "";
    let d = `M${n(first[2] as number)} ${n(first[3] as number)}`;
    const count = path.open ? knots.length - 1 : knots.length;
    for (let i = 0; i < count; i++) {
      const p = knots[i]?.points as number[];
      const q = knots[(i + 1) % knots.length]?.points as number[];
      const straight = p[4] === p[2] && p[5] === p[3] && q[0] === q[2] && q[1] === q[3];
      d += straight
        ? `L${n(q[2] as number)} ${n(q[3] as number)}`
        : `C${[p[4], p[5], q[0], q[1], q[2], q[3]].map((v) => n(v as number)).join(" ")}`;
    }
    return path.open ? d : `${d}Z`;
  };
  /** All paths of a layer as one outline. */
  const pathOf = (paths: readonly BezierPath[]): { d: string; evenodd: boolean } | null => {
    const usable = paths
      .map((p) => ({ d: outlineOf(p), how: p.operation ?? "combine", open: p.open }))
      .filter((p) => p.d);
    if (usable.length === 0) return null;
    if (usable.length === 1 || usable.every((p) => p.how === "exclude"))
      return { d: usable.map((p) => p.d).join(""), evenodd: true };
    try {
      let now = "";
      for (const { d, how } of usable) {
        const kind = how === "combine" ? "union" : how;
        now = now
          ? pathData(
              combine(
                [
                  { d: now, rule: FillRule.NonZero },
                  { d, rule: FillRule.NonZero },
                ],
                kind,
              ),
            )
          : how === "subtract" || how === "intersect"
            ? pathData(
                combine(
                  [
                    { d: `M0 0H${psd.width}V${psd.height}H0Z`, rule: FillRule.NonZero },
                    { d, rule: FillRule.NonZero },
                  ],
                  kind,
                ),
              )
            : d;
      }
      return now ? { d: now, evenodd: false } : null;
    } catch {
      return { d: usable.map((p) => p.d).join(""), evenodd: true };
    }
  };

  const shapeOf = (l: PsdLayer, scope: Scope): VectorPart | null => {
    if (!l.vectorFill && !l.vectorStroke) return null;
    const name = nameOf(l);
    const whole = `M0 0H${psd.width}V${psd.height}H0Z`;
    const outline =
      l.vectorMask?.paths.length && !l.vectorMask.disable
        ? pathOf(l.vectorMask.paths)
        : { d: whole, evenodd: false };
    if (!outline || !PathDataSchema.safeParse(outline.d).success) return null;
    const fx = effectsOf(l, "vector");
    const node: Extract<VectorNode, { type: "path" }> = {
      id: ids("v"),
      type: "path",
      d: outline.d,
      name,
      fill: "none",
      ...(outline.evenodd && { fillRule: "evenodd" }),
    };
    const content = l.vectorStroke?.fillEnabled === false ? undefined : l.vectorFill;
    if (content?.type === "color")
      node.fill = adjusted(psdColour(content.color) ?? "#000000", scope, name, l);
    else if (content?.type === "solid") {
      const gradient = gradientOf(content, name);
      if (gradient) {
        const stops = gradient.stops.map((s) => ({
          ...s,
          color: adjusted(s.color as string, scope, name, l),
        }));
        node.fillGradient = { ...gradient, stops };
        node.fill = stops[0]?.color as string;
      }
    } else if (content) return null; // A pattern or noise: its pixels are nearer to the truth.
    if (fx.fill && content) {
      node.fill = fx.fill;
      delete node.fillGradient;
    }
    if (fx.gradient && content) node.fillGradient = fx.gradient;
    const s = l.vectorStroke;
    if (s?.strokeEnabled && s.lineWidth) {
      const colour =
        s.content?.type === "color" ? psdColour(s.content.color, s.opacity ?? 1) : null;
      if (!colour) return null;
      node.stroke = adjusted(colour, scope, name, l);
      node.strokeWidth = Math.min(1000, px(s.lineWidth, s.resolution));
      node.strokeLinecap = s.lineCapType ?? "butt";
      node.strokeLinejoin = s.lineJoinType ?? "miter";
      const dash = (s.lineDashSet ?? []).map((u) => u.value * (node.strokeWidth ?? 1));
      if (dash.length > 0 && dash.length <= 6 && dash.some((v) => v > 0)) {
        node.strokeDash = dash.map((v) => Math.min(1000, v));
      }
      if (s.lineAlignment && s.lineAlignment !== "center" && node.strokeWidth > 1.5) {
        report.changed("An outline beside the edge is drawn on the edge", name);
      }
    } else if (fx.stroke) {
      node.stroke = fx.stroke.color;
      node.strokeWidth = Math.min(1000, fx.stroke.width);
      node.strokeLinejoin = "round";
      if (fx.stroke.position !== "center" && fx.stroke.width > 1.5) {
        report.changed("An outline beside the edge is drawn on the edge", name);
      }
    }
    const asset: VectorAsset = {
      id: ids("a"),
      kind: "vector",
      name,
      viewBox: [0, 0, 1, 1],
      nodes: { [node.id]: node },
      rootIds: [node.id],
      origin: "imported",
    };
    const found = assetBounds(asset);
    if (!found) return null;
    const reach = node.stroke
      ? (node.strokeWidth ?? 1) * (node.strokeLinejoin === "round" ? 0.5 : 0.75)
      : 0;
    const box = {
      x: found.x - reach,
      y: found.y - reach,
      width: Math.max(0.5, found.width + 2 * reach),
      height: Math.max(0.5, found.height + 2 * reach),
    };
    asset.viewBox = [box.x, box.y, box.width, box.height];
    maskNote(l, scope, "shape", box);
    return { kind: "vector", ...lookOf(l), ...(fx.shadow && { shadow: fx.shadow }), box, asset };
  };

  // ── pictures ───────────────────────────────────────────────────────────────
  const moved = (m: Mask, by: Rect): Mask => ({ ...m, x: m.x - by.x, y: m.y - by.y });
  const vectorMask = (l: PsdLayer): Mask | null => {
    const v = l.vectorMask;
    if (!v?.paths.length || v.disable || l.vectorFill || l.vectorStroke) return null;
    // Sixteen straight pieces a curve are finer than the pixels they decide on.
    const points = v.paths.flatMap((path) => {
      const n = path.knots.length;
      const out: { x: number; y: number }[] = [];
      for (let i = 0; i < n; i++) {
        const p = path.knots[i]?.points as number[];
        const q = path.knots[(i + 1) % n]?.points as number[];
        for (let s = 0; s < 16; s++) {
          const t = s / 16;
          const u = 1 - t;
          const mix = (k: 0 | 1) =>
            u ** 3 * (p[2 + k] as number) +
            3 * u * u * t * (p[4 + k] as number) +
            3 * u * t * t * (q[k] as number) +
            t ** 3 * (q[2 + k] as number);
          out.push({ x: mix(0), y: mix(1) });
        }
      }
      // Several outlines share one line back to the same corner, which even-odd filling cancels.
      return [{ x: 0, y: 0 }, ...out, out[0] ?? { x: 0, y: 0 }, { x: 0, y: 0 }];
    });
    const within = { x: 0, y: 0, width: psd.width, height: psd.height };
    return { surface: polygon(points, within), x: 0, y: 0, on: true };
  };

  /** One picture of a layer, with what is clipped to it and the adjustments above it. */
  const pictureFrom = (
    l: PsdLayer,
    clipped: readonly PsdLayer[],
    scope: Scope,
  ): PicturePart | null => {
    const base = rasterOf(l);
    if (base?.kind !== "pixels") return null;
    const bounds = contentBounds(base.surface);
    if (isEmpty(bounds)) return null;
    const name = nameOf(l);
    const near = { x: -psd.width, y: -psd.height, width: psd.width * 3, height: psd.height * 3 };
    const area = intersect(bounds, near);
    if (isEmpty(area)) return null;
    pixels += area.width * area.height;
    if (pixels > MAX_TOTAL) throw new CannotOpen("This file has more layers than fit into memory.");

    const bare: PixelLayer = {
      ...base,
      x: base.x - area.x,
      y: base.y - area.y,
      visible: true,
      opacity: 1,
      blend: "normal",
      clipped: false,
      mask: base.mask && moved(base.mask, area),
    };
    const stack: Layer[] = [bare];
    for (const c of clipped) {
      const layer = rasterOf(c);
      if (!layer || layer.kind === "group") {
        if (layer) report.dropped("A group clipped to a layer was left out", nameOf(c));
        continue;
      }
      stack.push({
        ...layer,
        clipped: true,
        mask: layer.mask && moved(layer.mask, area),
        ...(layer.kind === "pixels" && { x: layer.x - area.x, y: layer.y - area.y }),
      } as Layer);
      if (c.text) report.changed("Text clipped to a picture became part of it", nameOf(c));
      else effectsOf(c, "picture");
    }
    let layers = [...stack];
    let root: Layer[] = stack;
    for (const { mask } of [
      ...(vectorMask(l) ? [{ mask: vectorMask(l) as Mask }] : []),
      ...scope.masks,
    ]) {
      const group = groupLayer(
        "Mask",
        root.map((r) => r.id),
      );
      group.blend = "normal";
      group.mask = moved(mask, area);
      layers = [...layers, group];
      root = [group];
    }
    for (const a of scope.above) {
      const copy: Layer = {
        ...a,
        id: `${a.id}c`,
        clipped: false,
        mask: a.mask && moved(a.mask, area),
      };
      layers.push(copy);
      root = [...root, copy];
    }
    const made: Picture = {
      ...pictureOf(area.width, area.height),
      layers: Object.fromEntries(layers.map((x) => [x.id, x])),
      root: root.map((x) => x.id),
    };
    const fx = effectsOf(l, "picture");
    const plain = layers.length === 1 && !active(bare.mask);
    // The finer values are in the layer; the picture on the page has 8 bits.
    const keeps = !plain || hasFine(made);
    if (!plain && !fx.fill) layered++;
    const rgba = renderCpu(
      made,
      new LayerReader(() => made),
      { x: 0, y: 0, width: area.width, height: area.height },
      0,
    );
    if (fx.fill) {
      const v = Uint8ClampedArray.from([
        ...[1, 3, 5].map((i) => Number.parseInt((fx.fill as string).slice(i, i + 2), 16)),
        255,
      ]);
      between("srgb", opened.space)?.(v);
      for (let i = 0; i < rgba.length; i += 4) {
        rgba[i] = v[0] as number;
        rgba[i + 1] = v[1] as number;
        rgba[i + 2] = v[2] as number;
      }
    }
    const key = `p${pictures.size + 1}`;
    pictures.set(key, {
      kind: "pixels",
      width: area.width,
      height: area.height,
      rgba,
      ...(wide && { wide }),
      ...(keeps && !fx.fill && { layers: { picture: made, active: bare.id } }),
    });
    if (l.placedLayer) report.changed("Smart objects became pictures", name);
    else if (l.vectorFill || l.vectorStroke)
      report.changed("Shapes with a pattern became pictures", name);
    return {
      kind: "picture",
      ...lookOf(l),
      ...(fx.shadow && { shadow: fx.shadow }),
      box: { ...area },
      picture: key,
    };
  };

  // ── the tree ───────────────────────────────────────────────────────────────
  /** Top to bottom, because adjustments act on what is below them. Gives the parts bottom up. */
  const walk = (list: readonly PsdLayer[], scope: Scope): Part[] => {
    const out: Part[] = [];
    let { above } = scope;
    // Layers clipped to the one below them are drawn with it.
    const stacks: { base: PsdLayer; clipped: PsdLayer[] }[] = [];
    for (const l of list) {
      const last = stacks.at(-1);
      if (l.clipping && last) last.clipped.push(l);
      else stacks.push({ base: l, clipped: [] });
    }
    for (const { base: l, clipped } of stacks.reverse()) {
      const raster = rasterOf(l);
      const name = nameOf(l);
      if (l.adjustment) {
        if (raster?.kind === "adjust") {
          if (!l.hidden) above = [raster, ...above].slice(0, 40);
          if (["brightness", "vibrance", "hue", "mono", "selective"].includes(raster.adjust.type)) {
            report.changed("Adjustments that may look a little different", name);
          }
        } else report.dropped("Adjustments with nothing like them here were left out", name);
        continue;
      }
      if (l.children) {
        const mask = active(raster?.mask) ? raster.mask : vectorMask(l);
        const passes =
          (l.blendMode ?? "pass through") === "pass through" && (l.opacity ?? 1) > 0.999 && !mask;
        const inside: Scope = {
          above,
          masks: mask ? [{ mask, name }, ...scope.masks] : scope.masks,
        };
        const children = walk(l.children, inside);
        if (passes && !l.hidden) {
          // Adjustments of an open group go on to act on what is below the group.
          above = [...adjustmentsIn(l.children), ...above].slice(0, 40);
        }
        const fx = effectsOf(l, "vector");
        if (children.length > 0) {
          const group: GroupPart = {
            kind: "group",
            ...lookOf(l),
            ...(fx.shadow && { shadow: fx.shadow }),
            box: around(children.map(room)),
            children,
          };
          out.push(group);
        }
        if (clipped.length > 0)
          report.dropped("Layers clipped to a group were left out", clipped.map(nameOf).join(", "));
        continue;
      }
      const only = clipped.filter((c) => c.adjustment && !c.hidden);
      const pixelsOver = clipped.filter((c) => !c.adjustment && !c.hidden);
      const own: Scope = {
        ...scope,
        above: [
          ...only
            .flatMap((c) => {
              const r = rasterOf(c);
              return r?.kind === "adjust" ? [r] : [];
            })
            .reverse(),
          ...above,
        ],
      };
      let part: Part | null = null;
      if (l.text) {
        part = textOf(l, own);
        if (part && pixelsOver.length > 0) {
          report.dropped(
            "Pictures inside letters were left out, so that the words stay words",
            name,
          );
        }
      } else if (pixelsOver.length === 0) part = shapeOf(l, own);
      part ??= pictureFrom(l, clipped, { ...scope, above });
      if (part) out.push(part);
      else if (!l.children && raster?.kind === "pixels" && !l.hidden && (l.text || l.vectorFill)) {
        report.dropped("Empty layers were left out", name);
      }
    }
    return out.reverse();
  };
  const adjustmentsIn = (list: readonly PsdLayer[]): Scope["above"] =>
    [...list].reverse().flatMap((l) => {
      const raster = rasterOf(l);
      return raster?.kind === "adjust" && !l.hidden && !l.clipping ? [raster] : [];
    });

  // ── pages ──────────────────────────────────────────────────────────────────
  const fileName = (options.name || "Photoshop file").slice(0, 120);
  const pages: ImportedPage[] = [];
  const top = psd.children ?? [];
  const boards = top.filter((l) => l.artboard && l.children);
  if (boards.length > 0) {
    for (const board of boards) {
      const { rect, color, backgroundType } = board.artboard as NonNullable<PsdLayer["artboard"]>;
      const parts = walk(board.children ?? [], { above: [], masks: [] });
      pages.push({
        name: nameOf(board),
        width: rect.right - rect.left,
        height: rect.bottom - rect.top,
        // 1 white, 2 black, 3 clear, 4 a colour of its own.
        background:
          backgroundType === 3
            ? null
            : backgroundType === 2
              ? "#000000"
              : backgroundType === 4
                ? psdColour(color)
                : "#FFFFFF",
        parts: parts.map((p) => shifted(p, -rect.left, -rect.top)),
      });
    }
    const rest = walk(
      top.filter((l) => !boards.includes(l)),
      { above: [], masks: [] },
    );
    if (rest.length > 0) {
      pages.push({
        name: "Outside the artboards",
        width: psd.width,
        height: psd.height,
        background: null,
        parts: rest,
      });
    }
  } else {
    let parts = walk(top, { above: [], masks: [] });
    if (parts.length === 0) {
      // A flat file, or one whose layers are all empty.
      const flat = opened.picture.layers[opened.picture.root[0] as string];
      const box = flat?.kind === "pixels" ? contentBounds(flat.surface) : null;
      if (flat?.kind === "pixels" && box && !isEmpty(box)) {
        const made = pictureOf(psd.width, psd.height, [flat]);
        const rgba = renderCpu(
          made,
          new LayerReader(() => made),
          { x: 0, y: 0, width: psd.width, height: psd.height },
          0,
        );
        pictures.set("p1", {
          kind: "pixels",
          width: psd.width,
          height: psd.height,
          rgba,
          ...(wide && { wide }),
        });
        parts = [
          {
            kind: "picture",
            name: fileName,
            box: { x: 0, y: 0, width: psd.width, height: psd.height },
            picture: "p1",
          },
        ];
      }
    }
    pages.push({ name: fileName, width: psd.width, height: psd.height, background: null, parts });
  }
  const sized = pages.map((page) => {
    const k = Math.min(1, MAX_SIDE / Math.max(page.width, page.height));
    if (k < 1) report.changed("The page was made smaller to fit the largest size here", page.name);
    return {
      ...page,
      width: Math.max(1, Math.round(page.width * k)),
      height: Math.max(1, Math.round(page.height * k)),
      parts: page.parts.map((p) => scaled(p, k)),
    };
  });
  return {
    format: "psd",
    name: fileName,
    pages: sized,
    pictures,
    changes: report.changes(sized, [
      `${psd.width} × ${psd.height} pixels`,
      ...(layered
        ? [
            `Masks and adjustments of ${layered} picture${layered === 1 ? "" : "s"}, to change in the photo editor`,
          ]
        : []),
    ]),
  };
}
