/** Turns the words of an element into shapes that look the same. Loaded when first used. */
import {
  createId,
  type RuneDocument,
  type RuneNode,
  STYLE_TARGETS,
  type StyleProps,
  type StyleSet,
  type VectorAsset,
  type VectorNode,
} from "@rune/document";
import type { FontBook, Item } from "@rune/print";
import { type EditorStore, VIEWPORT_WIDTH } from "../../store/editor-store.ts";
import { isolated } from "../canvas/copy-image.ts";
import { run } from "../commands.ts";
import { type Box, layoutPage, loadResources, measureBoxes } from "../export/layout.ts";
import { printPages } from "../export/print-export.ts";
import { contentOf } from "../node-meta.tsx";

export type Matrix = [number, number, number, number, number, number];
type Path = Extract<Item, { type: "path" }>["path"];
type Rgba = Extract<Item, { type: "text" }>["colour"];
type Stroke = Extract<Item, { type: "text" }>["stroke"];

const STILL: Matrix = [1, 0, 0, 1, 0, 0];
const within = (o: Matrix, i: Matrix): Matrix => [
  o[0] * i[0] + o[2] * i[1],
  o[1] * i[0] + o[3] * i[1],
  o[0] * i[2] + o[2] * i[3],
  o[1] * i[2] + o[3] * i[3],
  o[0] * i[4] + o[2] * i[5] + o[4],
  o[1] * i[4] + o[3] * i[5] + o[5],
];

const n = (v: number) => String(Math.round(v * 1000) / 1000);
const two = (v: number) =>
  Math.round(v * 255)
    .toString(16)
    .padStart(2, "0");
const hex = ({ r, g, b, a }: Rgba, opacity: number) =>
  `#${two(r)}${two(g)}${two(b)}${a * opacity < 1 ? two(a * opacity) : ""}`;

const GRADIENT = "Letters filled with a gradient cannot be outlined. Give them one colour first.";

/** What was drawn for one text, as shapes in its `box`. `brand` replaces a colour that all share. */
export function outlineAsset(
  items: readonly Item[],
  book: Pick<FontBook, "outlines">,
  box: Box,
  name: string,
  brand?: StyleProps["color"],
): { asset: VectorAsset } | { reason: string } {
  const nodes: VectorNode[] = [];
  let reason = "";
  const add = (
    path: Path,
    matrix: Matrix,
    look: { fill?: Rgba | undefined; stroke?: Stroke; evenOdd?: boolean | undefined },
    opacity: number,
  ) => {
    if (path.length === 0) return;
    const at = (x: number, y: number) =>
      `${n(matrix[0] * x + matrix[2] * y + matrix[4] - box.x)} ${n(matrix[1] * x + matrix[3] * y + matrix[5] - box.y)}`;
    const d = path
      .map(([kind, ...v]) => {
        const points: string[] = [];
        for (let i = 0; i + 1 < v.length; i += 2) points.push(at(v[i]!, v[i + 1]!));
        return kind + points.join(" ");
      })
      .join("");
    const { fill, stroke, evenOdd } = look;
    nodes.push({
      id: createId("v"),
      type: "path",
      d,
      fill: fill ? hex(fill, opacity) : "none",
      ...(evenOdd && { fillRule: "evenodd" as const }),
      ...(stroke && {
        stroke: hex(stroke.colour, opacity),
        strokeWidth:
          stroke.width * Math.sqrt(Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2])),
        strokeLinecap: (["butt", "round", "square"] as const)[stroke.cap ?? 0],
        strokeLinejoin: (["miter", "round", "bevel"] as const)[stroke.join ?? 0],
        ...(stroke.dash && { strokeDash: stroke.dash.slice(0, 6) }),
      }),
    });
  };
  const visit = (list: readonly Item[], matrix: Matrix, opacity: number) => {
    for (const item of list) {
      if (item.type === "group") {
        if (item.clip || (item.blend && item.blend !== "normal")) {
          reason ||=
            "This text is cut off or mixed with what lies below, which shapes cannot repeat.";
        }
        visit(
          item.items,
          item.matrix ? within(matrix, item.matrix) : matrix,
          opacity * (item.opacity ?? 1),
        );
      } else if (item.type === "text") {
        if (item.paint || item.stroke?.paint) reason ||= GRADIENT;
        const { skew = 0 } = item;
        for (const [i, letter] of book.outlines(item, item.size).entries()) {
          // Leans over the line it stands on, for a family without an italic.
          const base = item.glyphs[i]?.y ?? 0;
          const lean: Matrix = [1, 0, -skew, 1, skew * base, 0];
          add(letter, within(matrix, lean), { fill: item.colour, stroke: item.stroke }, opacity);
        }
      } else if (item.type === "path") {
        if (item.fill && item.fill.type !== "solid") reason ||= GRADIENT;
        const fill = item.fill?.type === "solid" ? item.fill.colour : undefined;
        add(item.path, matrix, { fill, stroke: item.stroke, evenOdd: item.evenOdd }, opacity);
      } else if (item.type === "image") {
        reason ||=
          "The font of this text cannot be read as shapes, or its maker does not allow it.";
      }
    }
  };
  visit(items, STILL, 1);
  if (reason) return { reason };
  if (nodes.length === 0) return { reason: "There are no letters to outline." };
  if (nodes.length > 5000) return { reason: "This text is too long. Outline it in parts." };
  if (brand && new Set(nodes.map((v) => v.fill)).size === 1) {
    for (const v of nodes) {
      // A family without a bold is drawn thicker with a line of the same colour.
      if (v.stroke === v.fill) v.stroke = brand;
      v.fill = brand;
    }
  }
  return {
    asset: {
      id: createId("a"),
      kind: "vector",
      name: name.trim().slice(0, 120) || "Outlines",
      origin: "generated",
      viewBox: [0, 0, box.width, box.height],
      nodes: Object.fromEntries(nodes.map((v) => [v.id, v])),
      rootIds: nodes.map((v) => v.id),
    },
  };
}

/** Where an element stands and what is done to it as a whole. The rest is in its shapes. */
const KEPT = new Set<string>([
  ...["position", "top", "right", "bottom", "left", "pin", "zIndex", "order", "flowAround"],
  ...["alignSelf", "justifySelf", "gridColumnSpan", "gridRowSpan"],
  ...["marginTop", "marginRight", "marginBottom", "marginLeft"],
  ...["opacity", "transform", "filter", "hiddenEffects", "mixBlendMode", "transition", "clipShape"],
  ...["backgroundColor", "backgroundGradient", "backgroundAsset", "backgroundLayers"],
  ...["backdropBlur", "boxShadow", "borderRadius", "borderTopLeftRadius", "borderTopRightRadius"],
  ...["borderBottomRightRadius", "borderBottomLeftRadius"],
]);
const pick = (style: StyleProps, keep: boolean): StyleProps =>
  Object.fromEntries(Object.entries(style).filter(([key]) => KEPT.has(key) === keep));

/** `fixed`: on a page of a set size. Elsewhere it gets narrower with the screen. */
export function shapeStyle({ style }: RuneNode, box: Box, fixed: boolean): StyleSet {
  const out: StyleSet = { base: {} };
  for (const target of STYLE_TARGETS) {
    const own = style[target];
    // An element that is not there on phones stays away there.
    if (own)
      out[target] = { ...pick(own, true), ...(own.display === "none" && { display: "none" }) };
  }
  const size = fixed ? { height: box.height } : { maxWidth: "100%" };
  out.base = { ...out.base, width: box.width, ...size, flexShrink: 0 };
  return out;
}

/** Only the words, upright and on nothing: what is done to them as a whole stays on the element. */
function bare(source: RuneDocument, id: string): RuneDocument {
  const doc = isolated(source, [id]);
  const nodes = { ...doc.nodes };
  const PLACE = /^(?:position|top|right|bottom|left|pin|order|align|justify|grid|margin)/;
  for (let at = nodes[id]; at; at = at.parentId ? nodes[at.parentId] : undefined) {
    const base = Object.fromEntries(
      Object.entries(at.style.base).filter(([key]) => !KEPT.has(key) || PLACE.test(key)),
    );
    nodes[at.id] = { ...at, style: { base } } as RuneNode;
  }
  return { ...doc, nodes };
}

const BORDER = /^(?:border(?:Top|Right|Bottom|Left)?|outline)Width$/;

/** Replaces the text by its outlines in one step. Answers with what stands in the way. */
export async function outlineText(store: EditorStore, id: string): Promise<string | null> {
  const { doc, activePageId } = store.getState();
  const node = doc.nodes[id];
  if (!node?.parentId || (node.type !== "text" && node.type !== "heading")) return null;
  const words = contentOf(node);
  if (node.bind || node.rules || /\{\{.+\}\}/.test(words)) {
    return "These words are filled in by data or a variable. Outlines would no longer change with it.";
  }
  if (Object.entries(node.style.base).some(([key, v]) => BORDER.test(key) && Number(v) > 0)) {
    return "This text has a border. Take it off first, then outline the text.";
  }
  const alone = bare(doc, id);
  const resources = await loadResources(alone, [activePageId]);
  const viewportWidth = VIEWPORT_WIDTH.desktop;
  const layout = await layoutPage(alone, activePageId, resources, viewportWidth);
  const box = measureBoxes(layout.document)[id];
  layout.dispose();
  if (!box) return "This text is not visible on this page.";
  const { pages, book } = await printPages(alone, [activePageId], {
    resources,
    viewportWidth,
    ppi: 96,
  });
  const brand = node.props.runs?.length ? undefined : node.style.base.color;
  const made = outlineAsset(pages[0]?.items ?? [], book, box, words, brand);
  if ("reason" in made) return made.reason;
  // Loading took a while.
  const now = store.getState().doc;
  if (now.nodes[id] !== node) return "The text was changed meanwhile. Try again.";
  const { asset } = made;
  const newId = createId("n");
  const index = now.nodes[node.parentId]!.children.indexOf(id);
  const { name, hidden, motion, a11y, anchor, interactions, stays, fills, modes } = node;
  const kept = { name, hidden, motion, interactions, stays, fills, modes };
  const done = run(
    store,
    [
      { type: "asset.add", params: { asset } },
      { type: "node.delete", params: { nodeId: id } },
      {
        type: "node.insert",
        params: {
          parentId: node.parentId,
          index,
          node: {
            ...Object.fromEntries(Object.entries(kept).filter(([, v]) => v !== undefined)),
            id: newId,
            type: "vector",
            props: { assetId: asset.id },
            style: shapeStyle(node, box, Boolean(now.pages[activePageId]?.artboard)),
            // Read aloud as before.
            a11y: { label: words.trim().slice(0, 300), ...a11y },
          },
        },
      },
      ...(anchor ? [{ type: "node.setAnchor", params: { nodeId: newId, anchor } }] : []),
    ],
    "Turn into outlines",
  );
  if (!done) return "This text could not be outlined here.";
  store.getState().select(newId);
  return null;
}
