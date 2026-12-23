/** The Scale tool: an element grows as a whole, with its text, strokes, corners and children. */
import {
  isTokenRef,
  type Operation,
  type RuneDocument,
  resolveToken,
  STYLE_TARGETS,
  type StyleProps,
  type VectorNode,
} from "@rune/document";
import { liveOf, withLive } from "@rune/graphics";
import { refit } from "./live-shape.ts";
import { assetOps } from "./shape-ops.ts";

const LENGTHS = [
  "width",
  "height",
  "minWidth",
  "minHeight",
  "maxWidth",
  "maxHeight",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "marginTop",
  "marginRight",
  "marginBottom",
  "marginLeft",
  "gap",
  "rowGap",
  "columnGap",
  "top",
  "right",
  "bottom",
  "left",
  "borderRadius",
  "borderTopLeftRadius",
  "borderTopRightRadius",
  "borderBottomRightRadius",
  "borderBottomLeftRadius",
] as const;
const BORDERS = [
  "borderWidth",
  "borderTopWidth",
  "borderRightWidth",
  "borderBottomWidth",
  "borderLeftWidth",
] as const;

const round = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, min: number, max: number) => round(Math.min(max, Math.max(min, n)));

/** Pixels grow; percentages and window units already follow what is around them. */
function scaled(value: unknown, k: number, dna: RuneDocument["dna"]): unknown {
  if (typeof value === "number") return clamp(value * k, -10000, 10000);
  if (typeof value === "string") {
    const m = /^(-?[\d.]+)(px|rem)$/.exec(value);
    return m ? `${clamp(Number(m[1]) * k, -10000, 10000)}${m[2]}` : value;
  }
  if (isTokenRef(value)) {
    const n = resolveToken(dna, value.token);
    return typeof n === "number" ? clamp(n * k, 0, 10000) : value;
  }
  return value;
}

export function scaleStyle(
  props: StyleProps,
  k: number,
  dna: RuneDocument["dna"],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of LENGTHS) if (props[key] !== undefined) out[key] = scaled(props[key], k, dna);
  for (const key of BORDERS) {
    if (props[key] !== undefined) out[key] = clamp(props[key] * k, 0, 64);
  }
  const size =
    props.fontSize ??
    (props.textStyle
      ? (resolveToken(dna, props.textStyle.token) as { size?: number } | undefined)?.size
      : undefined);
  if (size !== undefined) out.fontSize = clamp(size * k, 6, 400);
  const shadow = isTokenRef(props.boxShadow)
    ? resolveToken(dna, props.boxShadow.token)
    : props.boxShadow;
  if (Array.isArray(shadow)) {
    out.boxShadow = (shadow as { x: number; y: number; blur: number; spread: number }[]).map(
      (s) => ({
        ...s,
        x: clamp(s.x * k, -200, 200),
        y: clamp(s.y * k, -200, 200),
        blur: clamp(s.blur * k, 0, 400),
        spread: clamp(s.spread * k, -200, 200),
      }),
    );
  }
  if (props.filter?.blur !== undefined) {
    out.filter = { ...props.filter, blur: clamp(props.filter.blur * k, 0, 200) };
  }
  if (props.outlineWidth !== undefined) out.outlineWidth = clamp(props.outlineWidth * k, 0, 64);
  if (props.outlineOffset !== undefined) {
    out.outlineOffset = clamp(props.outlineOffset * k, -64, 200);
  }
  if (props.pin) {
    const { parentWidth, parentHeight } = props.pin;
    // Children sit in a parent that grows with them.
    out.pin = {
      ...props.pin,
      parentWidth: Math.max(1, round(parentWidth * k)),
      parentHeight: Math.max(1, round(parentHeight * k)),
    };
  }
  if (props.backdropBlur !== undefined) out.backdropBlur = clamp(props.backdropBlur * k, 0, 200);
  const t = props.transform;
  if (t && (typeof t.translateX === "number" || typeof t.translateY === "number")) {
    out.transform = {
      ...t,
      ...(typeof t.translateX === "number" && { translateX: round(t.translateX * k) }),
      ...(typeof t.translateY === "number" && { translateY: round(t.translateY * k) }),
    };
  }
  return out;
}

/** What keeps its size when artwork is resized grows with it here: outlines, dashes, corners. */
function scaleLook(node: VectorNode, k: number): VectorNode {
  const next = {
    ...node,
    ...(node.strokeWidth !== undefined && { strokeWidth: clamp(node.strokeWidth * k, 0, 1000) }),
    ...(node.strokeDash && { strokeDash: node.strokeDash.map((n) => clamp(n * k, 0, 1000)) }),
  } as VectorNode;
  const live = liveOf(next);
  if (live?.kind === "rect") {
    const [a, b, c, d] = live.corners;
    return withLive(next, { ...live, corners: [a * k, b * k, c * k, d * k] });
  }
  if (live?.kind === "bubble") return withLive(next, { ...live, radius: live.radius * k });
  return next;
}

/**
 * Everything needed to make `id` and what is inside it `k` times as large. `fontOf` gives the size
 * a text has on the canvas when nothing says so in its own style.
 */
export function scaleOps(
  doc: RuneDocument,
  id: string,
  k: number,
  fontOf: (id: string) => number | undefined,
): Operation[] {
  const ops: Operation[] = [];
  const visit = (nodeId: string) => {
    const node = doc.nodes[nodeId];
    if (!node) return;
    for (const target of STYLE_TARGETS) {
      const props = node.style[target];
      if (!props && target !== "base") continue;
      const set = scaleStyle(props ?? {}, k, doc.dna);
      const text = ["text", "heading", "button", "link"].includes(node.type);
      if (target === "base" && text && set.fontSize === undefined) {
        const size = fontOf(nodeId);
        if (size) set.fontSize = clamp(size * k, 6, 400);
      }
      // What holds the scaled element stays as large as it was.
      if (nodeId === id) delete set.pin;
      if (Object.keys(set).length > 0) {
        ops.push({ type: "node.updateStyle", params: { nodeId, target, set } });
      }
    }
    if (node.type === "vector" && node.props.assetId) {
      const asset = doc.assets[node.props.assetId];
      if (asset?.kind === "vector" && asset.origin === "drawn") {
        const [, , w, h] = asset.viewBox;
        const nodes = Object.fromEntries(
          Object.entries(asset.nodes).map(([key, v]) => [key, scaleLook(v, k)]),
        );
        const thick = { ...asset, nodes };
        ops.push(...assetOps(doc, nodeId, refit(thick, w * k, h * k) ?? thick));
      }
    }
    // A component is scaled at its main version, not through one of its copies.
    if (node.type !== "instance") node.children.forEach(visit);
  };
  visit(id);
  return ops;
}
