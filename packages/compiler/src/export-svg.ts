import {
  applyOverride,
  type BackgroundLayer,
  backgroundLayersOf,
  dnaInModes,
  type InstanceOverride,
  isTokenRef,
  type ModeChoice,
  parseTokenPath,
  type RuneDocument,
  type RuneNode,
  type StyleProps,
} from "@rune/document";
import {
  drawnAt,
  type ElementNode,
  element,
  parseColor,
  serializeElement,
  toHex,
  vectorToElement,
} from "@rune/graphics";
import { directionAttr } from "./direction.ts";
import { composeDocument } from "./editorial/compose.ts";
import type { ExportAsset } from "./export-assets.ts";
import { initialNode } from "./interactive/live.ts";
import { pictureGeometry } from "./picture.ts";
import {
  backgroundPlacement,
  borderPath,
  type Corners,
  clipShapeElement,
  cornersOf,
} from "./svg-effects.ts";
import {
  boxShape,
  covers,
  dashedSide,
  insetShadow,
  type LineStyle,
  outsideClip,
  paintLayer,
  strokeRing,
} from "./svg-paint.ts";
import {
  directionAttrs,
  flowingPieces,
  measuredPieces,
  startOf,
  type TextValues,
  textAttrs,
} from "./svg-text.ts";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One rendered line of text: the left and top of its line box, in page pixels. */
export interface TextLine {
  /** Baseline of the line, when it could be measured. `y` is the top of the line box. */
  baseline?: number | undefined;
  x: number;
  y: number;
  text: string;
  /** Which formatted range of the text this piece belongs to. */
  run?: number | undefined;
  /** Where the piece was drawn, for a highlight behind it. */
  box?: Box | undefined;
  /** The piece runs from the right; `x` is still its left end. */
  rtl?: boolean | undefined;
  /** How wide the piece is, which gives the end a right-to-left one starts at. */
  width?: number | undefined;
}

/**
 * `boxes` and `lines` are keyed by node id. Inside a component instance the instance's root uses the
 * instance id, and its parts use `<instanceId>/<componentNodeId>` (the canvas marks them with
 * `data-rune-id` and `data-rune-part`).
 */
export interface ExportSvgOptions {
  /** Image bytes, embedded as data URIs. */
  assets?: ReadonlyMap<string, ExportAsset> | undefined;
  /**
   * Measured page-relative boxes from the canvas. Without them only nodes positioned absolutely
   * with pixel left/top/width/height can be placed (SVG has no layout engine).
   */
  boxes?: Readonly<Record<string, Box>> | undefined;
  /** Measured text lines. Without them text is only split at its own line breaks. */
  lines?: Readonly<Record<string, readonly TextLine[]>> | undefined;
}

export type ExportSvgResult =
  { ok: true; svg: string; warnings: string[] } | { ok: false; reason: string };

const n = (v: number) => String(Math.round(v * 1000) / 1000);

function base64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return (globalThis as unknown as { btoa(s: string): string }).btoa(binary);
}

/** `fill`/`stroke`/`stop-color` plus a separate opacity, which older SVG tools understand. */
function paintAttrs(name: string, value: string, opacity = `${name}-opacity`) {
  const color = parseColor(value);
  if (!color) return { [name]: value };
  return {
    [name]: toHex({ ...color, a: 1 }),
    ...(color.a < 1 && { [opacity]: n(color.a) }),
  } as Record<string, string>;
}

const SIDES = [
  ["top", "Top"],
  ["right", "Right"],
  ["bottom", "Bottom"],
  ["left", "Left"],
] as const;

const snapped = (box: Box): Box => {
  const x = Math.round(box.x);
  const y = Math.round(box.y);
  return {
    x,
    y,
    width: Math.round(box.x + box.width) - x,
    height: Math.round(box.y + box.height) - y,
  };
};

interface Scope {
  /** The outermost instance id: the prefix of measurement keys. */
  instance: string;
  overrides: Readonly<Record<string, InstanceOverride>>;
}

const INHERITED = [
  "color",
  "fontFamily",
  "fontSize",
  "fontWeight",
  "lineHeight",
  "letterSpacing",
  "textAlign",
  "textTransform",
  "fontStyle",
  "fontCaps",
  "fontFeatures",
  "textStroke",
] as const satisfies readonly (keyof StyleProps)[];

/**
 * An artboard page as a standalone SVG. Reproduced: component instances, boxes, solid and gradient
 * fills, borders, radius, opacity, transforms, clipping, shadows, CSS filters, clip shapes, blend
 * modes, pictures, vectors and text. Not reproduced (each is reported in `warnings` when used):
 * backdrop blur and, without measured `lines`, automatic text wrapping. Fonts must be installed where the file is
 * opened.
 */
export function exportPageSvg(
  source: RuneDocument,
  pageId: string,
  options: ExportSvgOptions = {},
): ExportSvgResult {
  const doc = composeDocument(source);
  const page = doc.pages[pageId];
  if (!page) return { ok: false, reason: "Unknown page" };
  if (!page.artboard) return { ok: false, reason: "Only artboard pages can be exported as SVG" };
  const { width, height } = page.artboard;
  const warnings = new Set<string>();
  const defs: ElementNode[] = [];
  let drawings = 0;
  let nextId = 0;
  const define = (tag: string, attrs: Record<string, string>, children: ElementNode[]) => {
    const id = `d${nextId++}`;
    defs.push(element(tag, { id, ...attrs }, children));
    return `url(#${id})`;
  };

  // The modes in force where drawing is, and the design system in them.
  let modes: ModeChoice = {};
  let dna = doc.dna;
  const key = (value: { token: string }) => parseTokenPath(value.token)?.key ?? "";
  const color = (value: unknown): string | null => {
    if (typeof value === "string") return value === "transparent" ? null : value;
    if (!isTokenRef(value)) return null;
    return dna.color[key(value)]?.value ?? null;
  };
  const roleColor = (role: string) => Object.values(dna.color).find((c) => c.role === role)?.value;
  const space = (value: unknown): number => {
    if (typeof value === "number") return value;
    return isTokenRef(value) ? (dna.space[key(value)] ?? 0) : 0;
  };
  const radius = (value: unknown): number => {
    if (typeof value === "number") return value;
    return isTokenRef(value) ? (dna.radius[key(value)] ?? 0) : 0;
  };
  const pixels = (value: unknown, whole: number): number | null => {
    if (typeof value === "number") return value;
    const match = typeof value === "string" ? /^(-?[\d.]+)(px|%)$/.exec(value) : null;
    if (!match) return null;
    return match[2] === "%" ? (Number(match[1]) / 100) * whole : Number(match[1]);
  };

  const derivedBox = (node: RuneNode, parent: Box): Box | null => {
    const s = node.style.base;
    const w = pixels(s.width, parent.width);
    const h = pixels(s.height, parent.height);
    const absolute = s.position === "absolute";
    const x = pixels(s.left, parent.width);
    const y = pixels(s.top, parent.height);
    if (node.type === "section" || node.type === "frame") {
      return {
        x: parent.x + (absolute ? (x ?? 0) : 0),
        y: parent.y + (absolute ? (y ?? 0) : 0),
        width: w ?? parent.width,
        height: h ?? parent.height,
      };
    }
    if (!absolute || x === null || y === null || w === null) return null;
    const isText = node.type === "text" || node.type === "heading";
    const resolved = h ?? (isText ? 0 : null);
    if (resolved === null) return null;
    return { x: parent.x + x, y: parent.y + y, width: w, height: resolved };
  };

  const textStyle = (s: StyleProps, inherited: StyleProps): StyleProps => {
    const merged: StyleProps = { ...inherited, ...s };
    const token = s.textStyle ? dna.text[key(s.textStyle)] : undefined;
    if (token) {
      merged.fontSize = s.fontSize ?? token.size;
      merged.fontWeight = s.fontWeight ?? token.weight;
      merged.lineHeight = s.lineHeight ?? token.lineHeight;
      merged.fontFamily = s.fontFamily ?? { token: `font.${token.font}` };
      merged.letterSpacing = s.letterSpacing ?? token.letterSpacing ?? 0;
      merged.textTransform = s.textTransform ?? token.transform ?? "none";
    }
    return merged;
  };
  const inheritable = (s: StyleProps): StyleProps =>
    Object.fromEntries(INHERITED.flatMap((k) => (s[k] === undefined ? [] : [[k, s[k]]])));

  // Generous and in page units: a bounding-box region would cut off blurs and overflowing children.
  const filterRef = (primitives: ElementNode[]) =>
    define(
      "filter",
      {
        filterUnits: "userSpaceOnUse",
        x: n(-width),
        y: n(-height),
        width: n(width * 3),
        height: n(height * 3),
        "color-interpolation-filters": "sRGB",
      },
      primitives,
    );
  const blur = (deviation: number) => element("feGaussianBlur", { stdDeviation: n(deviation) });
  const channels = (slope: number, intercept: number) =>
    element(
      "feComponentTransfer",
      {},
      ["feFuncR", "feFuncG", "feFuncB"].map((tag) =>
        element(tag, { type: "linear", slope: n(slope), intercept: n(intercept) }),
      ),
    );
  const matrix = (type: string, value: number) =>
    element("feColorMatrix", { type, values: n(value) });

  const cssFilter = (f: NonNullable<StyleProps["filter"]>): string | null => {
    const steps: ElementNode[] = [];
    if (f.blur) steps.push(blur(f.blur));
    if (f.brightness !== undefined) steps.push(channels(f.brightness, 0));
    if (f.contrast !== undefined) steps.push(channels(f.contrast, 0.5 - 0.5 * f.contrast));
    if (f.saturate !== undefined) steps.push(matrix("saturate", f.saturate));
    if (f.grayscale !== undefined) steps.push(matrix("saturate", 1 - f.grayscale));
    if (f.hueRotate !== undefined) steps.push(matrix("hueRotate", f.hueRotate));
    if (f.dropShadow) {
      steps.push(
        element("feDropShadow", {
          dx: n(f.dropShadow.x),
          dy: n(f.dropShadow.y),
          stdDeviation: n(f.dropShadow.blur / 2),
          ...paintAttrs("flood-color", color(f.dropShadow.color) ?? "#00000000", "flood-opacity"),
        }),
      );
    }
    return steps.length > 0 ? filterRef(steps) : null;
  };

  const SQUARE: Corners = [
    [0, 0],
    [0, 0],
    [0, 0],
    [0, 0],
  ];
  const rectAttrs = (box: Box) => ({
    x: n(box.x),
    y: n(box.y),
    width: n(Math.max(0, box.width)),
    height: n(Math.max(0, box.height)),
  });
  const clipTo = (box: Box, corners: Corners = SQUARE) =>
    define("clipPath", {}, [boxShape(box, corners)]);

  const backgroundImage = (
    background: Extract<BackgroundLayer, { type: "image" }>,
    box: Box,
    corners: Corners,
  ): ElementNode | null => {
    const asset = doc.assets[background.assetId];
    if (asset?.kind !== "image") return null;
    const data = options.assets?.get(asset.id);
    if (!data) {
      warnings.add("A background image without data was skipped");
      return null;
    }
    const at = backgroundPlacement(background, asset.storage, box);
    const href = `data:${asset.storage.mime};base64,${base64(data.bytes)}`;
    const image = (place: Box) =>
      element("image", { ...rectAttrs(place), href, preserveAspectRatio: "none" });
    if (!background.repeat) {
      return element("g", { "clip-path": clipTo(box, corners) }, [image(at)]);
    }
    const shape = boxShape(box, corners);
    shape.attrs.fill = define(
      "pattern",
      {
        patternUnits: "userSpaceOnUse",
        x: n(at.x),
        y: n(at.y),
        width: n(at.width),
        height: n(at.height),
      },
      [image({ x: 0, y: 0, width: at.width, height: at.height })],
    );
    return shape;
  };

  const shadowLayers = (value: StyleProps["boxShadow"]) => {
    const layers = isTokenRef(value) ? dna.shadow[key(value)] : value;
    // The first CSS layer is on top, so it is painted last.
    return Array.isArray(layers)
      ? [...layers].reverse().filter((l) => !("hidden" in l && l.hidden))
      : [];
  };
  const blurRef = (deviation: number) => filterRef([blur(deviation)]);

  const shadows = (value: StyleProps["boxShadow"], box: Box, corners: Corners): ElementNode[] =>
    shadowLayers(value).flatMap((layer) => {
      if (layer.inset) return [];
      const shape = boxShape(
        { ...box, x: box.x + layer.x, y: box.y + layer.y },
        corners,
        layer.spread,
      );
      Object.assign(shape.attrs, {
        ...paintAttrs("fill", layer.color),
        ...(layer.blur > 0 && { filter: blurRef(layer.blur / 2) }),
      });
      return shape;
    });

  const transformOf = (t: NonNullable<StyleProps["transform"]>, box: Box): string => {
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const tx = pixels(t.translateX, box.width) ?? 0;
    const ty = pixels(t.translateY, box.height) ?? 0;
    return [
      `translate(${n(cx + tx)} ${n(cy + ty)})`,
      ...(t.flipX || t.flipY
        ? [
            `scale(${n((t.flipX ? -1 : 1) * (t.scale ?? 1))} ${n((t.flipY ? -1 : 1) * (t.scale ?? 1))})`,
          ]
        : t.scale === undefined
          ? []
          : [`scale(${n(t.scale)})`]),
      ...(t.rotate === undefined ? [] : [`rotate(${n(t.rotate)})`]),
      `translate(${n(-cx)} ${n(-cy)})`,
    ].join(" ");
  };

  /** A button's icon: where the canvas measured it, or centred with the label as one row. */
  const drawIcon = (
    node: Extract<RuneNode, { type: "button" }>,
    box: Box | null,
    text: StyleProps,
    measured: Box | undefined,
  ): ElementNode | null => {
    const asset = node.props.icon && doc.assets[node.props.icon.assetId];
    if (asset?.kind !== "vector") return null;
    let place = measured;
    if (!place && box) {
      const size = (text.fontSize ?? 17) * 1.2;
      const gap = node.props.label ? size / 2.4 : 0;
      const label = node.props.label.length * (text.fontSize ?? 17) * 0.55;
      const start = box.x + (box.width - size - gap - label) / 2;
      place = {
        x: node.props.icon?.side === "end" ? start + label + gap : start,
        y: box.y + (box.height - size) / 2,
        width: size,
        height: size,
      };
    }
    if (!place) return null;
    const own = color(text.color) ?? roleColor("text") ?? "#000000";
    const svg = vectorToElement(asset, {
      idPrefix: `s${drawings++}-`,
      resolveColor: (path) => color({ token: path }) ?? undefined,
    });
    Object.assign(svg.attrs, rectAttrs(place), { color: own });
    return svg;
  };

  const drawText = (
    node: RuneNode,
    content: string,
    box: Box | null,
    s: StyleProps,
    text: StyleProps,
    measured: readonly TextLine[] | undefined,
  ): ElementNode | null => {
    const size = text.fontSize ?? (node.type === "heading" ? 32 : 17);
    const line = size * (text.lineHeight ?? 1.4);
    const cased = (value: string) =>
      text.textTransform === "uppercase"
        ? value.toUpperCase()
        : text.textTransform === "lowercase"
          ? value.toLowerCase()
          : text.textTransform === "capitalize"
            ? value.replace(/(^|\s)(\S)/g, (_, a: string, b: string) => a + b.toUpperCase())
            : value;
    let anchor = "start";
    let lines: TextLine[];
    let baselines = false;
    if (measured) {
      // With a measured baseline the text sits exactly where the browser put it.
      baselines = measured.every((l) => l.baseline !== undefined);
      lines = measured.map((l) => ({
        x: l.x,
        rtl: l.rtl,
        width: l.width,
        y: baselines ? (l.baseline as number) : l.y + line / 2,
        text: l.text,
      }));
    } else {
      if (!box) return null;
      const parts = content.split("\n");
      const rtl = directionAttr(doc, node) === "rtl";
      const set = text.textAlign ?? (node.type === "button" ? "center" : "start");
      const align =
        set === "start" ? (rtl ? "right" : "left") : set === "end" ? (rtl ? "left" : "right") : set;
      // Under right-to-left, "start" is the right end.
      anchor = align === "center" ? "middle" : (align === "right") !== rtl ? "end" : "start";
      const x =
        align === "center"
          ? box.x + box.width / 2
          : align === "right"
            ? box.x + box.width - space(s.paddingRight)
            : box.x + space(s.paddingLeft);
      const top =
        node.type === "button" && box.height > 0
          ? box.y + (box.height - parts.length * line) / 2
          : box.y + space(s.paddingTop);
      // An unmeasured icon sits beside a centred label, so the label gives up half of its width.
      const shift =
        node.type === "button" && node.props.icon && align === "center"
          ? (size * 1.7 * (node.props.icon.side === "end" ? -1 : 1)) / 2
          : 0;
      lines = parts.map((value, i) => ({ x: x + shift, y: top + line * (i + 0.5), text: value }));
      if (parts.some((p) => p.length * size * 0.5 > box.width)) {
        warnings.add("Text is not wrapped without measured lines");
      }
    }
    const family = text.fontFamily ? dna.font[key(text.fontFamily)] : dna.font.body;
    const values: TextValues = {
      color,
      font: (value) => {
        const own = isTokenRef(value) ? dna.font[key(value)] : undefined;
        return own ? `${own.family}, ${own.fallback}` : null;
      },
      paint: (name, value) => paintAttrs(name, value),
    };
    const rich =
      (node.type === "text" || node.type === "heading") &&
      (node.props.runs?.length || (node.type === "text" && node.props.list))
        ? {
            text: content,
            runs: node.props.runs,
            list: node.type === "text" ? node.props.list : undefined,
          }
        : null;
    const pieces =
      rich && measured
        ? measuredPieces(
            rich,
            measured,
            (l) => (baselines ? (l.baseline as number) : l.y + line / 2),
            size,
            values,
            cased,
          )
        : {
            marks: [],
            spans: rich
              ? flowingPieces(rich, (i) => lines[i] ?? { x: 0, y: 0 }, size, values, cased)
              : lines.map((l) =>
                  element("tspan", { x: n(startOf(l)), y: n(l.y), ...directionAttrs(l) }, [
                    cased(l.text),
                  ]),
                ),
          };
    const gradient =
      box && s.textGradient && s.textGradient !== "none"
        ? paintLayer({ type: "gradient", gradient: s.textGradient }, box, SQUARE, color, define)
        : null;
    const drawn = element(
      "text",
      {
        ...paintAttrs("fill", color(text.color) ?? roleColor("text") ?? "#000000"),
        "font-size": n(size),
        "font-weight": String(text.fontWeight ?? (node.type === "heading" ? 700 : 400)),
        ...(family && { "font-family": `${family.family}, ${family.fallback}` }),
        ...(text.letterSpacing && { "letter-spacing": n(text.letterSpacing * size) }),
        "text-anchor": anchor,
        // Measured pieces say their own direction, each from its left end.
        ...(!measured && directionAttr(doc, node) === "rtl" && { direction: "rtl" }),
        ...(!baselines && { "dominant-baseline": "middle" }),
        ...textAttrs({ ...text, textDecoration: s.textDecoration }, size, values),
        ...(gradient?.attrs.fill && { fill: gradient.attrs.fill }),
        ...(rich && { "xml:space": "preserve" }),
      },
      pieces.spans,
    );
    if (gradient) delete drawn.attrs["fill-opacity"];
    return pieces.marks.length > 0 ? element("g", {}, [...pieces.marks, drawn]) : drawn;
  };

  /** Draws with the tokens as they are in the node's own modes. */
  const paint = (...args: Parameters<typeof paintNode>): ElementNode | null => {
    const own = doc.nodes[args[0]]?.modes;
    if (!own) return paintNode(...args);
    const [outer, outerDna, ink] = [modes, dna, roleColor("text")];
    const carried = args[2].color === undefined ? null : color(args[2].color);
    modes = { ...modes, ...own };
    dna = dnaInModes(doc, modes);
    // As in the browser: inherited text keeps the colour it had outside, unless the mode has
    // another colour for text.
    const repainted = roleColor("text") !== ink;
    const inherited: StyleProps = { ...args[2] };
    delete inherited.color;
    if (!repainted && carried !== null) inherited.color = carried;
    const drawn = paintNode(args[0], args[1], inherited, args[3], args[4], args[5]);
    modes = outer;
    dna = outerDna;
    return drawn;
  };

  const paintNode = (
    id: string,
    parent: Box,
    inherited: StyleProps,
    scope: Scope | null,
    /** Placement styles and measurement key of the instance whose component root this is. */
    host: { style: StyleProps; key: string } | null,
    depth: number,
  ): ElementNode | null => {
    const stored = doc.nodes[id];
    if (!stored || depth > 40) return null;
    let node = initialNode(doc, scope ? applyOverride(stored, scope.overrides[id]) : stored);
    if (node.hidden) return null;
    const measureKey = host?.key ?? (scope ? `${scope.instance}/${id}` : id);
    if (host) node = { ...node, style: { base: { ...node.style.base, ...host.style } } };

    if (node.type === "instance") {
      const component = doc.components?.[node.props.componentId];
      if (!component) {
        warnings.add("An instance of a missing component was skipped");
        return null;
      }
      return paint(
        component.rootId,
        parent,
        inherited,
        { instance: scope?.instance ?? node.id, overrides: node.props.overrides ?? {} },
        { style: node.style.base, key: measureKey },
        depth + 1,
      );
    }

    const s = node.style.base;
    if (s.display === "none") return null;
    const exact = options.boxes?.[measureKey] ?? derivedBox(node, parent);
    // Browsers paint boxes on whole pixels; doing the same keeps hairlines and icons crisp.
    const box = exact && snapped(exact);
    const measured = options.lines?.[measureKey];
    if (!box && !measured) {
      warnings.add("Elements without a fixed position and size were skipped");
      return null;
    }
    const text = textStyle(s, inheritable(inherited));
    const group = element("g");
    if (s.opacity !== undefined) group.attrs.opacity = n(s.opacity);
    if (s.filter) {
      const ref = cssFilter(s.filter);
      if (ref) group.attrs.filter = ref;
    }
    if (s.backdropBlur) warnings.add("Backdrop blur is not exported");
    if (s.mixBlendMode && s.mixBlendMode !== "normal") {
      group.attrs.style = `mix-blend-mode:${s.mixBlendMode}`;
    }
    const perSide =
      node.type !== "divider" &&
      SIDES.some(([, name]) =>
        [s[`border${name}Width`], s[`border${name}Color`], s[`border${name}Style`]].some(
          (v) => v !== undefined,
        ),
      );

    let corners = SQUARE;
    if (box) {
      if (s.transform) group.attrs.transform = transformOf(s.transform, box);
      corners = cornersOf(s, box, radius);
      const layers = backgroundLayersOf(s);
      const solid = color(s.backgroundColor);
      const opaque =
        (solid !== null && parseColor(solid)?.a === 1) || layers.some((l) => covers(l, color));
      const cast = shadows(s.boxShadow, box, corners);
      if (cast.length > 0) {
        // Behind a see-through box the browser leaves the shadow out.
        group.children.push(
          ...(opaque
            ? cast
            : [element("g", { "clip-path": outsideClip(box, corners, define) }, cast)]),
        );
      }
      if (s.clipShape && s.clipShape.type !== "none") {
        const shape = clipShapeElement(s.clipShape, box);
        group.attrs["clip-path"] = define("clipPath", {}, [element(shape.tag, shape.attrs)]);
      }
      const borderWidth = s.borderStyle && s.borderStyle !== "none" ? (s.borderWidth ?? 0) : 0;
      const line = (s.borderStyle ?? "solid") as LineStyle;
      const ownInk = () => color(text.color) ?? roleColor("text") ?? "#000000";
      const stroke =
        borderWidth <= 0 ? null : s.borderColor === undefined ? ownInk() : color(s.borderColor);
      if (node.type !== "divider") {
        const paints: ElementNode[] = [];
        if (solid) {
          const shape = boxShape(box, corners);
          Object.assign(shape.attrs, paintAttrs("fill", solid));
          paints.push(shape);
        }
        for (const layer of [...layers].reverse()) {
          if (layer.hidden) continue;
          const drawn =
            layer.type === "image"
              ? backgroundImage(layer, box, corners)
              : paintLayer(layer, box, corners, color, define);
          if (!drawn) continue;
          if (layer.blend && layer.blend !== "normal") {
            drawn.attrs.style = `mix-blend-mode:${layer.blend}`;
          }
          paints.push(drawn);
        }
        // Paints blend with each other, never with what is behind the element.
        if (paints.some((p) => p.attrs.style)) {
          group.children.push(element("g", { style: "isolation:isolate" }, paints));
        } else group.children.push(...paints);
        const edge = perSide ? 0 : borderWidth;
        const padding: Box = {
          x: box.x + edge,
          y: box.y + edge,
          width: Math.max(0, box.width - edge * 2),
          height: Math.max(0, box.height - edge * 2),
        };
        const inner = corners.map(([x, y]) => [
          Math.max(0, x - edge),
          Math.max(0, y - edge),
        ]) as Corners;
        for (const layer of shadowLayers(s.boxShadow)) {
          if (layer.inset) {
            group.children.push(insetShadow(layer, padding, inner, define, blurRef));
          }
        }
      }
      if (perSide) {
        // Each side has its own width, colour and style; like CSS, no style means no line.
        const inks = new Map<string, Record<"top" | "right" | "bottom" | "left", number>>();
        for (const [side, name] of SIDES) {
          const style = s[`border${name}Style`] ?? s.borderStyle;
          const width = s[`border${name}Width`] ?? s.borderWidth ?? 0;
          if (!style || style === "none" || width <= 0) continue;
          const own = s[`border${name}Color`] ?? s.borderColor;
          const ink = own === undefined ? ownInk() : color(own);
          if (!ink) continue;
          if (style !== "solid") {
            group.children.push(dashedSide(box, side, width, style, paintAttrs("stroke", ink)));
            continue;
          }
          const widths = inks.get(ink) ?? { top: 0, right: 0, bottom: 0, left: 0 };
          widths[side] = width;
          inks.set(ink, widths);
        }
        for (const [ink, widths] of inks) {
          group.children.push(
            element("path", {
              d: borderPath(box, corners, widths),
              "fill-rule": "evenodd",
              ...paintAttrs("fill", ink),
            }),
          );
        }
      } else if (node.type !== "divider" && stroke) {
        // A CSS border lies inside the box; an SVG stroke is centred on its outline.
        group.children.push(
          strokeRing(box, corners, borderWidth, line, paintAttrs("stroke", stroke)),
        );
      }
      if (s.outlineWidth && s.outlineStyle && s.outlineStyle !== "none") {
        const ink = s.outlineColor === undefined ? ownInk() : color(s.outlineColor);
        const offset = (s.outlineOffset ?? 0) + s.outlineWidth;
        if (ink) {
          group.children.push(
            strokeRing(
              box,
              corners,
              s.outlineWidth,
              s.outlineStyle,
              paintAttrs("stroke", ink),
              offset,
            ),
          );
        }
      }
    }

    if (node.type === "divider" && box) {
      group.children.push(
        element("line", {
          x1: n(box.x),
          y1: n(box.y),
          x2: n(box.x + box.width),
          y2: n(box.y),
          ...paintAttrs("stroke", color(s.borderColor) ?? roleColor("border") ?? "#000000"),
          "stroke-width": n(s.borderTopWidth ?? s.borderWidth ?? 1),
        }),
      );
    } else if (node.type === "image" && box) {
      const asset = node.props.assetId ? doc.assets[node.props.assetId] : undefined;
      const data = asset ? options.assets?.get(asset.id) : undefined;
      if (asset?.kind === "image" && data) {
        // `object-fit` and `object-position` as geometry: the focal point decides what is cropped.
        const fit = s.objectFit ?? "fill";
        const picture = pictureGeometry(node.props, asset.storage);
        const natural = picture ?? asset.storage;
        let place: Box = box;
        if (fit !== "fill") {
          const scale =
            fit === "none"
              ? 1
              : (fit === "cover" ? Math.max : Math.min)(
                  box.width / natural.width,
                  box.height / natural.height,
                );
          const at = s.objectPosition ?? { x: 50, y: 50 };
          const width = natural.width * scale;
          const height = natural.height * scale;
          place = {
            x: box.x + ((box.width - width) * at.x) / 100,
            y: box.y + ((box.height - height) * at.y) / 100,
            width,
            height,
          };
        }
        const href = `data:${asset.storage.mime};base64,${base64(data.bytes)}`;
        let image = element("image", { ...rectAttrs(place), href, preserveAspectRatio: "none" });
        if (picture) {
          // Cut out the crop before turning: `shown` is the frame of the picture unturned.
          const cx = place.x + place.width / 2;
          const cy = place.y + place.height / 2;
          const sideways = picture.turn === 90 || picture.turn === 270;
          const width = sideways ? place.height : place.width;
          const height = sideways ? place.width : place.height;
          const shown = { x: cx - width / 2, y: cy - height / 2, width, height };
          const { crop } = picture;
          Object.assign(
            image.attrs,
            rectAttrs({
              x: shown.x - (crop.x / crop.width) * width,
              y: shown.y - (crop.y / crop.height) * height,
              width: width / crop.width,
              height: height / crop.height,
            }),
          );
          if (picture.tilt) {
            image.attrs.transform = `translate(${n(cx)} ${n(cy)}) rotate(${n(picture.tilt)}) scale(${n(picture.grow)}) translate(${n(-cx)} ${n(-cy)})`;
          }
          const transform = `translate(${n(cx)} ${n(cy)}) rotate(${picture.turn}) scale(${picture.flipX ? -1 : 1} ${picture.flipY ? -1 : 1}) translate(${n(-cx)} ${n(-cy)})`;
          image = element("g", { transform }, [
            element("g", { "clip-path": clipTo(shown) }, [image]),
          ]);
        }
        const spills = place.width > box.width + 0.01 || place.height > box.height + 0.01;
        if (corners.some(([x]) => x > 0) || spills) {
          group.children.push(element("g", { "clip-path": clipTo(box, corners) }, [image]));
        } else group.children.push(image);
      } else warnings.add("An image without data was skipped");
    } else if ((node.type === "vector" || node.type === "icon") && box) {
      const asset = node.props.assetId ? doc.assets[node.props.assetId] : undefined;
      if (asset?.kind === "vector") {
        const svg = vectorToElement(drawnAt(asset, box.width, box.height), {
          idPrefix: `s${drawings++}-`,
          resolveColor: (path) => color({ token: path }) ?? undefined,
        });
        Object.assign(svg.attrs, rectAttrs(box));
        group.children.push(svg);
      }
    } else if (
      node.type === "text" ||
      node.type === "heading" ||
      node.type === "button" ||
      node.type === "link"
    ) {
      const content = node.type === "button" ? node.props.label : node.props.text;
      const drawn = drawText(node, content, box, s, text, measured);
      if (drawn) group.children.push(drawn);
      if (node.type === "button" && node.props.icon) {
        const icon = drawIcon(node, box, text, options.boxes?.[`${measureKey}#icon`]);
        if (icon) group.children.push(icon);
      }
    }

    const children = node.children.flatMap(
      (child) => paint(child, box ?? parent, text, scope, null, depth + 1) ?? [],
    );
    if (children.length > 0 && box && (s.overflow === "hidden" || s.overflow === "clip")) {
      group.children.push(element("g", { "clip-path": clipTo(box, corners) }, children));
    } else group.children.push(...children);
    return group;
  };

  const root = doc.nodes[page.rootId];
  modes = root?.modes ?? {};
  dna = dnaInModes(doc, modes);
  const full: Box = { x: 0, y: 0, width, height };
  const background = color(root?.style.base.backgroundColor) ?? roleColor("bg") ?? "#FFFFFF";
  const children: ElementNode[] = [
    element("rect", { width: n(width), height: n(height), ...paintAttrs("fill", background) }),
  ];
  const rootText = textStyle(root?.style.base ?? {}, {});
  for (const id of root?.children ?? []) {
    const painted = paint(id, full, rootText, null, null, 0);
    if (painted) children.push(painted);
  }
  const svg = element(
    "svg",
    {
      xmlns: "http://www.w3.org/2000/svg",
      width: n(width),
      height: n(height),
      viewBox: `0 0 ${n(width)} ${n(height)}`,
    },
    defs.length ? [element("defs", {}, defs), ...children] : children,
  );
  return { ok: true, svg: serializeElement(svg), warnings: [...warnings] };
}
