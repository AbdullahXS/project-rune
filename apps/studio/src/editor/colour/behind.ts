/** The colours that really are behind an element, read from the canvas. */
import type { RuneDocument, RuneNode } from "@rune/document";
import { blend, parseColor } from "@rune/graphics";
import { type CanvasBridge, getBridge } from "../bridge.ts";
import { useEditorStore } from "../store-context.tsx";
import type { Against, Rgba } from "./maths.ts";

const WHITE: Rgba = { r: 255, g: 255, b: 255, a: 1 };
const MAX = 24;

const paper = (doc: RuneDocument) =>
  parseColor(Object.values(doc.dna.color).find((c) => c.role === "bg")?.value ?? "") ?? WHITE;

/** What one element paints: `null` with a picture, else its colours from the lowest paint up. */
function paints(css: CSSStyleDeclaration): Rgba[][] | null {
  const image = css.backgroundImage;
  if (/url\(/.test(image)) return null;
  const base = parseColor(css.backgroundColor);
  const layers = image === "none" || !image ? [] : image.split(/,\s*(?=[a-z-]*gradient\()/);
  return [
    ...(base && base.a > 0 ? [[base]] : []),
    // The browser writes every stop as rgb(), whatever it was written as.
    ...layers
      .reverse()
      .map((l) =>
        [...l.matchAll(/(?:rgba?|color)\([^()]*\)/g)].flatMap(([t]) => computed(t) ?? []),
      ),
  ];
}

/** `color(srgb 0.1 0.2 0.3 / 0.5)` is how a browser writes a mixed colour. */
function computed(text: string): Rgba | null {
  const m = /^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)$/.exec(text);
  if (!m) return parseColor(text);
  const [r, g, b] = [m[1], m[2], m[3]].map((v) => Number(v) * 255) as [number, number, number];
  return { r, g, b, a: m[4] === undefined ? 1 : Number(m[4]) };
}

const over = (ground: Rgba[], layers: Rgba[][]): Rgba[] => {
  let seen = ground;
  for (const layer of layers) {
    if (layer.length === 0) continue;
    const unique = new Map(
      layer
        .flatMap((c) => seen.map((under) => blend(c, under)))
        .map((c) => [`${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)}`, c]),
    );
    seen = [...unique.values()].slice(0, MAX);
  }
  return seen;
};

/** An earlier neighbour that lies under the element, such as a rectangle in a graphic. */
function underneath(doc: RuneDocument, node: RuneNode, target: string, bridge: CanvasBridge) {
  const siblings = (node.parentId && doc.nodes[node.parentId]?.children) || [];
  const box = bridge.rect(target);
  if (!box) return [];
  const x = box.x + box.w / 2;
  const y = box.y + box.h / 2;
  return siblings.slice(0, siblings.indexOf(node.id)).filter((id) => {
    const r = bridge.rect(id);
    return r && r.x <= x && r.x + r.w >= x && r.y <= y && r.y + r.h >= y;
  });
}

/** Null when a picture is behind it, because then nobody can say. */
export function coloursBehind(
  doc: RuneDocument,
  nodeId: string,
  bridge: CanvasBridge,
  own: boolean,
): Rgba[] | null {
  const chain: string[] = [];
  let node = doc.nodes[nodeId];
  if (node && own) chain.push(nodeId);
  while (node) {
    chain.push(...underneath(doc, node, nodeId, bridge).reverse());
    if (!node.parentId) break;
    chain.push(node.parentId);
    node = doc.nodes[node.parentId];
  }
  let ground = [paper(doc)];
  for (const id of chain.reverse()) {
    const kind = doc.nodes[id]?.type;
    const css = bridge.style(id);
    if (!css || doc.nodes[id]?.hidden) continue;
    if (kind === "image" || kind === "vector") return null;
    const layers = paints(css);
    if (!layers) return null;
    ground = over(ground, layers);
  }
  return ground;
}

const TEXT = new Set(["text", "heading", "button", "link"]);

/** What has to stay readable when this property of the element changes. */
export function useAgainst(nodeId: string, prop: string): () => Against | null {
  const store = useEditorStore();
  return () => {
    if (prop !== "color" && prop !== "backgroundColor") return null;
    const { doc } = store.getState();
    const node = doc.nodes[nodeId];
    const bridge = getBridge(store);
    const css = bridge?.style(nodeId);
    if (!node || !bridge || !css || !TEXT.has(node.type)) return null;
    const behind = coloursBehind(doc, nodeId, bridge, prop === "color");
    if (!behind) return null;
    const size = Number.parseFloat(css.fontSize) || 16;
    const need = size >= 24 || (size >= 18.66 && Number(css.fontWeight) >= 700) ? 3 : 4.5;
    return prop === "color"
      ? { role: "text", behind, need }
      : { role: "ground", behind, text: parseColor(css.color) ?? undefined, need };
  };
}
