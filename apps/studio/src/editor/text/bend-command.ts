/** Sets a text on a curve, and changes one that is. Loaded when first used. */
import { createId, type RuneDocument, STYLE_TARGETS, type StyleProps } from "@rune/document";
import { type EditorStore, VIEWPORT_WIDTH } from "../../store/editor-store.ts";
import { nodesShowing } from "../../studios/open.ts";
import { run } from "../commands.ts";
import { fontBookOf } from "../export/fontbook.ts";
import { layoutPage, loadResources } from "../export/layout.ts";
import { contentOf } from "../node-meta.tsx";
import { bentAsset } from "./bend-text.ts";
import { type BentText, bentOf, MOST_WORDS } from "./bent.ts";
import { shapeStyle } from "./outline-text.ts";

const TOO_LONG = `Text on a curve can have up to ${MOST_WORDS} letters.`;
const FAILED = "This text could not be set on a curve here.";

/** Draws the words. Their letters are fetched with the fonts, also those nobody used before. */
async function draw(doc: RuneDocument, text: BentText) {
  if (text.words.length > MOST_WORDS) return { reason: TOO_LONG };
  const font = doc.dna.font[text.font];
  if (!font)
    return { reason: "The font of this text is no longer in the project. Choose another." };
  const book = await fontBookOf({ ...doc, meta: { ...doc.meta, name: text.words } });
  return bentAsset(text, book, font.family);
}

const CASES: Record<string, (words: string) => string> = {
  uppercase: (words) => words.toUpperCase(),
  lowercase: (words) => words.toLowerCase(),
  capitalize: (words) =>
    words.replace(/(^|\s)(\S)/gu, (_, gap, first) => gap + first.toUpperCase()),
};

/** Replaces the text by the same words on an arc. Answers with what stands in the way. */
export async function bendText(store: EditorStore, id: string): Promise<string | null> {
  const { doc, activePageId } = store.getState();
  const node = doc.nodes[id];
  if (!node?.parentId || (node.type !== "text" && node.type !== "heading")) return null;
  const content = contentOf(node);
  if (node.bind || node.rules || /\{\{.+\}\}/.test(content)) {
    return "These words are filled in by data or a variable. On a curve they would no longer change with it.";
  }
  if (node.props.runs?.length) {
    return "Text on a curve has one look for all letters. Clear the look of single words first.";
  }
  const resources = await loadResources(doc, [activePageId]);
  const layout = await layoutPage(doc, activePageId, resources, VIEWPORT_WIDTH.desktop);
  const el = layout.document.querySelector(`[data-rune-id="${CSS.escape(id)}"]`);
  const css = el && layout.document.defaultView?.getComputedStyle(el);
  // Read now: the page it is measured on goes away.
  const look = css && {
    family: (css.fontFamily.split(",")[0] ?? "").trim().replace(/^["']|["']$/g, ""),
    size: Number.parseFloat(css.fontSize),
    weight: Number(css.fontWeight),
    italic: css.fontStyle !== "normal",
    spacing: Number.parseFloat(css.letterSpacing) || 0,
    colour: css.color,
    words: (CASES[css.textTransform] ?? String)(content.replace(/\s+/g, " ").trim()),
  };
  layout.dispose();
  if (!look) return "This text is not visible on this page.";
  const own = node.style.base.color;
  const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(look.colour);
  if (!rgb) return "Give the text one solid colour first.";
  const { family, words, size, weight, italic, spacing } = look;
  const font = Object.entries(doc.dna.font).find(([, f]) => f.family === family)?.[0];
  if (!font) return "The font of this text cannot be read as shapes.";
  const made = await draw(doc, {
    ...{ words, font, size, weight, italic, spacing, bend: 40 },
    colour:
      own && typeof own === "object" && "token" in own
        ? own
        : `#${rgb
            .slice(1)
            .map((v) => Number(v).toString(16).padStart(2, "0"))
            .join("")}`,
  });
  if ("reason" in made) return made.reason;
  // Loading took a while.
  const now = store.getState().doc;
  if (now.nodes[id] !== node) return "The text was changed meanwhile. Try again.";
  const { asset } = made;
  const [, , width, height] = asset.viewBox;
  const newId = createId("n");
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
          index: now.nodes[node.parentId]!.children.indexOf(id),
          node: {
            ...Object.fromEntries(Object.entries(kept).filter(([, v]) => v !== undefined)),
            id: newId,
            type: "vector",
            props: { assetId: asset.id },
            style: shapeStyle(
              node,
              { x: 0, y: 0, width, height },
              Boolean(now.pages[activePageId]?.artboard),
            ),
            a11y: { label: words, ...a11y },
          },
        },
      },
      ...(anchor ? [{ type: "node.setAnchor", params: { nodeId: newId, anchor } }] : []),
    ],
    "Set on a curve",
  );
  if (!done) return FAILED;
  store.getState().select(newId);
  return null;
}

/** What is still to be done to each drawing, so that quick changes are drawn once. */
const waiting = new Map<string, Partial<BentText>>();
let turn: Promise<unknown> = Promise.resolve();

export function changeBent(
  store: EditorStore,
  assetId: string,
  patch: Partial<BentText>,
): Promise<string | null> {
  waiting.set(assetId, { ...waiting.get(assetId), ...patch });
  const mine = turn.then(() => redraw(store, assetId));
  turn = mine.catch(() => {});
  return mine;
}

async function redraw(store: EditorStore, assetId: string): Promise<string | null> {
  const patch = waiting.get(assetId);
  waiting.delete(assetId);
  const { doc } = store.getState();
  const old = doc.assets[assetId];
  const was = old?.kind === "vector" ? bentOf(old) : null;
  // Drawn already together with an earlier change.
  if (!patch || old?.kind !== "vector" || !was) return null;
  // Its letters may have been given another colour as shapes.
  const fills = new Map(Object.values(old.nodes).map((n) => [JSON.stringify(n.fill), n.fill]));
  const [fill] = fills.values();
  const given =
    fills.size === 1 &&
    ((typeof fill === "string" && /^#[0-9a-f]{6}$/i.test(fill)) ||
      (typeof fill === "object" && "token" in fill));
  const colour = given ? (fill as BentText["colour"]) : was.colour;
  const made = await draw(doc, { ...was, colour, ...patch });
  if ("reason" in made) return made.reason;
  if (store.getState().doc.assets[assetId] !== old) return "It was changed meanwhile. Try again.";
  const asset = { ...made.asset, id: assetId };
  const by = [asset.viewBox[2] / old.viewBox[2], asset.viewBox[3] / old.viewBox[3]] as const;
  const now = store.getState().doc;
  const ops = nodesShowing(now, assetId).flatMap((node) => [
    // The letters stay as large as they were, around the same middle.
    ...STYLE_TARGETS.flatMap((target) => {
      const set = resized(node.style[target], by);
      return Object.keys(set).length
        ? [{ type: "node.updateStyle", params: { nodeId: node.id, target, set } }]
        : [];
    }),
    ...(patch.words && node.a11y?.label === was.words
      ? [{ type: "node.updateA11y", params: { nodeId: node.id, a11y: { label: patch.words } } }]
      : []),
  ]);
  const keys = Object.keys(patch).sort().join();
  return run(
    store,
    [{ type: "asset.replace", params: { asset } }, ...ops],
    "Text on a curve",
    `bent:${assetId}:${keys}`,
  )
    ? null
    : FAILED;
}

function resized(style: StyleProps | undefined, by: readonly [number, number]): StyleProps {
  const out: Record<string, number> = {};
  for (const [i, side, start] of [
    [0, "width", "left"],
    [1, "height", "top"],
  ] as const) {
    const [size, at] = [style?.[side], style?.[start]];
    if (typeof size !== "number") continue;
    out[side] = Math.round(size * by[i] * 100) / 100;
    if (style?.position === "absolute" && typeof at === "number") {
      out[start] = Math.round((at - (out[side] - size) / 2) * 100) / 100;
    }
  }
  return out;
}
