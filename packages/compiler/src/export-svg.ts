import {
  isTokenRef,
  parseTokenPath,
  type RuneDocument,
  type RuneNode,
  type StyleProps,
} from "@rune/document";
import { type ElementNode, element, serializeElement, vectorToElement } from "@rune/graphics";
import type { ExportAsset } from "./export-assets.ts";
import { renderNode } from "./render.ts";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ExportSvgOptions {
  /** Image bytes, embedded as data URIs. */
  assets?: ReadonlyMap<string, ExportAsset> | undefined;
  /**
   * Measured page-relative boxes from the canvas. Without them only nodes positioned absolutely
   * with pixel left/top/width/height can be placed (SVG has no layout engine).
   */
  boxes?: Readonly<Record<string, Box>> | undefined;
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

/**
 * An artboard page as a standalone SVG. Limits: boxes, linear gradients, borders, radius, opacity,
 * rotation, images, vectors and unwrapped text lines (split only at line breaks). Shadows, filters,
 * clip shapes, blend modes, background images and automatic text wrapping are not reproduced, and
 * fonts must be installed where the file is opened.
 */
export function exportPageSvg(
  doc: RuneDocument,
  pageId: string,
  options: ExportSvgOptions = {},
): ExportSvgResult {
  const page = doc.pages[pageId];
  if (!page) return { ok: false, reason: "Unknown page" };
  if (!page.artboard) return { ok: false, reason: "Only artboard pages can be exported as SVG" };
  const { width, height } = page.artboard;
  const warnings = new Set<string>();
  const defs: ElementNode[] = [];

  const color = (value: unknown): string | null => {
    if (typeof value === "string") return value;
    if (!isTokenRef(value)) return null;
    const key = parseTokenPath(value.token)?.key;
    return key ? (doc.dna.color[key]?.value ?? null) : null;
  };
  const roleColor = (role: string) =>
    Object.values(doc.dna.color).find((c) => c.role === role)?.value;
  const space = (value: unknown): number => {
    if (typeof value === "number") return value;
    if (isTokenRef(value)) return doc.dna.space[parseTokenPath(value.token)?.key ?? ""] ?? 0;
    return 0;
  };
  const radius = (value: unknown): number => {
    if (typeof value === "number") return value;
    if (isTokenRef(value)) return doc.dna.radius[parseTokenPath(value.token)?.key ?? ""] ?? 0;
    return 0;
  };
  const pixels = (value: unknown, whole: number): number | null => {
    if (typeof value === "number") return value;
    const match = typeof value === "string" ? /^(-?[\d.]+)(px|%)$/.exec(value) : null;
    if (!match) return null;
    return match[2] === "%" ? (Number(match[1]) / 100) * whole : Number(match[1]);
  };

  const boxOf = (node: RuneNode, parent: Box): Box | null => {
    const measured = options.boxes?.[node.id];
    if (measured) return measured;
    const s = node.style.base;
    const w = pixels(s.width, parent.width);
    const h = pixels(s.height, parent.height);
    if (node.type === "section" || node.type === "frame") {
      const x = s.position === "absolute" ? (pixels(s.left, parent.width) ?? 0) : 0;
      const y = s.position === "absolute" ? (pixels(s.top, parent.height) ?? 0) : 0;
      return {
        x: parent.x + x,
        y: parent.y + y,
        width: w ?? parent.width,
        height: h ?? parent.height,
      };
    }
    const x = pixels(s.left, parent.width);
    const y = pixels(s.top, parent.height);
    if (s.position !== "absolute" || x === null || y === null || w === null) return null;
    const textHeight = node.type === "text" || node.type === "heading" ? 0 : null;
    const resolved = h ?? textHeight;
    return resolved === null
      ? null
      : { x: parent.x + x, y: parent.y + y, width: w, height: resolved };
  };

  const textStyle = (s: StyleProps, inherited: StyleProps): StyleProps => {
    const merged: StyleProps = { ...inherited, ...s };
    const token = s.textStyle
      ? doc.dna.text[parseTokenPath(s.textStyle.token)?.key ?? ""]
      : undefined;
    if (token) {
      merged.fontSize = s.fontSize ?? token.size;
      merged.fontWeight = s.fontWeight ?? token.weight;
      merged.lineHeight = s.lineHeight ?? token.lineHeight;
      merged.fontFamily = s.fontFamily ?? { token: `font.${token.font}` };
    }
    return merged;
  };

  const paint = (node: RuneNode, parent: Box, inherited: StyleProps): ElementNode | null => {
    if (node.hidden) return null;
    if (node.type === "instance") {
      warnings.add("Component instances are not included in SVG export");
      return null;
    }
    const s = node.style.base;
    const box = boxOf(node, parent);
    if (!box) {
      warnings.add("Elements without a fixed position and size were skipped");
      return null;
    }
    const text = textStyle(s, {
      ...(inherited.color !== undefined && { color: inherited.color }),
      ...(inherited.fontFamily !== undefined && { fontFamily: inherited.fontFamily }),
      ...(inherited.fontSize !== undefined && { fontSize: inherited.fontSize }),
      ...(inherited.fontWeight !== undefined && { fontWeight: inherited.fontWeight }),
      ...(inherited.lineHeight !== undefined && { lineHeight: inherited.lineHeight }),
      ...(inherited.textAlign !== undefined && { textAlign: inherited.textAlign }),
    });
    const group = element("g");
    if (s.opacity !== undefined) group.attrs.opacity = n(s.opacity);
    if (s.transform?.rotate) {
      group.attrs.transform = `rotate(${n(s.transform.rotate)} ${n(box.x + box.width / 2)} ${n(box.y + box.height / 2)})`;
    }
    const rect = { x: n(box.x), y: n(box.y), width: n(box.width), height: n(box.height) };
    const rx = Math.min(radius(s.borderRadius), box.width / 2, box.height / 2);
    let fill = color(s.backgroundColor);
    const gradient = s.backgroundGradient;
    if (gradient?.type === "linear") {
      const id = `g${defs.length}`;
      const a = (((gradient.angle ?? 180) - 90) * Math.PI) / 180;
      const dx = Math.cos(a) / 2;
      const dy = Math.sin(a) / 2;
      defs.push(
        element(
          "linearGradient",
          { id, x1: n(0.5 - dx), y1: n(0.5 - dy), x2: n(0.5 + dx), y2: n(0.5 + dy) },
          gradient.stops.map((stop) =>
            element("stop", {
              offset: `${n(stop.at)}%`,
              "stop-color": color(stop.color) ?? "#000000",
            }),
          ),
        ),
      );
      fill = `url(#${id})`;
    } else if (gradient) warnings.add("Radial gradients are not exported");
    if (s.backgroundAsset || s.boxShadow || s.filter || s.clipShape || s.mixBlendMode) {
      warnings.add("Shadows, filters, masks, blend modes and background images are not exported");
    }
    const stroke =
      (s.borderWidth ?? 0) > 0 && s.borderStyle !== "none" ? color(s.borderColor) : null;
    if (node.type !== "divider" && (fill || stroke)) {
      group.children.push(
        element("rect", {
          ...rect,
          ...(rx > 0 && { rx: n(rx) }),
          fill: fill ?? "none",
          ...(stroke && { stroke, "stroke-width": n(s.borderWidth ?? 0) }),
        }),
      );
    }

    if (node.type === "divider") {
      group.children.push(
        element("line", {
          x1: rect.x,
          y1: rect.y,
          x2: n(box.x + box.width),
          y2: rect.y,
          stroke: color(s.borderColor) ?? roleColor("border") ?? "#000000",
          "stroke-width": n(s.borderTopWidth ?? s.borderWidth ?? 1),
        }),
      );
    } else if (node.type === "image") {
      const asset = node.props.assetId ? doc.assets[node.props.assetId] : undefined;
      const data = asset ? options.assets?.get(asset.id) : undefined;
      if (asset?.kind === "image" && data) {
        const fit = s.objectFit === "contain" ? "meet" : "slice";
        group.children.push(
          element("image", {
            ...rect,
            href: `data:${asset.storage.mime};base64,${base64(data.bytes)}`,
            preserveAspectRatio: s.objectFit === "fill" ? "none" : `xMidYMid ${fit}`,
          }),
        );
        if (rx > 0) warnings.add("Rounded image corners are not exported");
      } else warnings.add("An image without data was skipped");
    } else if (node.type === "vector" || node.type === "icon") {
      const asset = node.props.assetId ? doc.assets[node.props.assetId] : undefined;
      if (asset?.kind === "vector") {
        const svg = vectorToElement(asset, {
          resolveColor: (path) => color({ token: path }) ?? undefined,
        });
        Object.assign(svg.attrs, rect);
        group.children.push(svg);
      }
    } else if (
      node.type === "text" ||
      node.type === "heading" ||
      node.type === "button" ||
      node.type === "link"
    ) {
      const rendered = renderNode(doc, node.id, { mode: "export" })?.children[0];
      const content = typeof rendered === "string" ? rendered : "";
      const size = text.fontSize ?? (node.type === "heading" ? 32 : 17);
      const line = size * (text.lineHeight ?? 1.4);
      const lines = content.split("\n");
      const align =
        node.type === "button" ? (text.textAlign ?? "center") : (text.textAlign ?? "left");
      const pad = space(s.paddingLeft);
      const x =
        align === "center"
          ? box.x + box.width / 2
          : align === "right"
            ? box.x + box.width - space(s.paddingRight)
            : box.x + pad;
      const top =
        node.type === "button" && box.height > 0
          ? box.y + (box.height - lines.length * line) / 2
          : box.y + space(s.paddingTop);
      const family = text.fontFamily
        ? doc.dna.font[parseTokenPath(text.fontFamily.token)?.key ?? ""]
        : doc.dna.font.body;
      if (content.length * size * 0.5 > box.width * lines.length) {
        warnings.add("Text is not wrapped in SVG export; add line breaks where needed");
      }
      group.children.push(
        element(
          "text",
          {
            fill: color(text.color) ?? roleColor("text") ?? "#000000",
            "font-size": n(size),
            "font-weight": String(text.fontWeight ?? (node.type === "heading" ? 700 : 400)),
            ...(family && { "font-family": `${family.family}, ${family.fallback}` }),
            "text-anchor": align === "center" ? "middle" : align === "right" ? "end" : "start",
            "dominant-baseline": "middle",
          },
          lines.map((value, i) =>
            element("tspan", { x: n(x), y: n(top + line * (i + 0.5)) }, [value]),
          ),
        ),
      );
    }

    for (const id of node.children) {
      const child = doc.nodes[id];
      const painted = child ? paint(child, box, text) : null;
      if (painted) group.children.push(painted);
    }
    return group;
  };

  const full: Box = { x: 0, y: 0, width, height };
  const root = doc.nodes[page.rootId];
  const background = color(root?.style.base.backgroundColor) ?? roleColor("bg") ?? "#FFFFFF";
  const children: ElementNode[] = [
    element("rect", { width: n(width), height: n(height), fill: background }),
  ];
  for (const id of root?.children ?? []) {
    const node = doc.nodes[id];
    const painted = node ? paint(node, full, {}) : null;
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
