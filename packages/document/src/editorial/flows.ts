/** Linked boxes: which box comes after which, and what happens when one of them goes. */
import type { Flow } from "../schema/editorial.ts";
import type { RuneNode } from "../schema/nodes.ts";
import { STYLE_TARGETS, type StyleKey } from "../schema/style.ts";
import { spliceText, textSegments } from "../text-runs.ts";

interface Nodes {
  nodes: Record<string, RuneNode>;
  flows?: Record<string, Flow> | undefined;
}

/** What belongs to the text and not to the box it stands in: the same in every box of a flow. */
export const FLOW_TEXT_KEYS = [
  "fontFamily",
  "textStyle",
  "fontSize",
  "fontWeight",
  "lineHeight",
  "letterSpacing",
  "textAlign",
  "direction",
  "textTransform",
  "textDecoration",
  "fontStyle",
  "overflowWrap",
  "wordBreak",
  "whiteSpace",
  "listStyleType",
  "listStylePosition",
  "fontCaps",
  "decorationStyle",
  "decorationThickness",
  "decorationOffset",
  "decorationColor",
  "fontFeatures",
  "fontAxes",
  "paragraphSpacing",
  "textStroke",
  "textGradient",
  "color",
] as const satisfies readonly StyleKey[];
const TEXT_KEYS = new Set<string>(FLOW_TEXT_KEYS);

export function flowOf(doc: Nodes, nodeId: string): Flow | null {
  for (const flow of Object.values(doc.flows ?? {})) if (flow.boxes.includes(nodeId)) return flow;
  return null;
}

/** Can start or continue a flow: words, or a table. */
export const flowKind = (node: RuneNode | undefined): "text" | "table" | null =>
  node?.type === "text" ? "text" : node?.type === "frame" && node.props.table ? "table" : null;

/** An empty box that text or a table can run on into. */
export function canTake(node: RuneNode | undefined, kind: "text" | "table"): boolean {
  if (!node) return false;
  if (kind === "text") return node.type === "text";
  return (
    node.type === "frame" && !node.props.contents && !node.props.form && node.children.length === 0
  );
}

/** Drops flows that no longer join anything. */
function prune(draft: Nodes): void {
  for (const [id, flow] of Object.entries(draft.flows ?? {})) {
    if (flow.boxes.length < 2) delete draft.flows![id];
  }
  if (draft.flows && Object.keys(draft.flows).length === 0) delete draft.flows;
}

/** Moves what a flow says from one box to another, which must be empty. */
function handOver(from: RuneNode, to: RuneNode): void {
  if (from.type === "text" && to.type === "text") {
    to.props.text = from.props.text;
    for (const key of ["runs", "list", "tag"] as const) {
      if (from.props[key] === undefined) delete to.props[key];
      else Object.assign(to.props, { [key]: from.props[key] });
    }
    from.props.text = "";
    delete from.props.runs;
  } else if (from.type === "frame" && to.type === "frame" && from.props.table) {
    to.props.table = from.props.table;
    delete from.props.table;
  }
}

/**
 * Takes boxes out of their flows. What they showed moves on to the boxes that stay, so no word is
 * lost; a first box that is only unlinked (`keep`) keeps the words when nothing else is left.
 */
export function releaseBoxes(draft: Nodes, ids: Iterable<string>): void {
  if (!draft.flows) return;
  const gone = new Set(ids);
  for (const flow of Object.values(draft.flows)) {
    if (!flow.boxes.some((id) => gone.has(id))) continue;
    const head = flow.boxes[0]!;
    const left = flow.boxes.filter((id) => !gone.has(id));
    const next = left[0] ? draft.nodes[left[0]] : undefined;
    const first = draft.nodes[head];
    if (gone.has(head) && first && next) handOver(first, next);
    flow.boxes.splice(0, flow.boxes.length, ...left);
  }
  prune(draft);
}

/** Forgets boxes that are not there any more, after a page or version was brought back. */
export function tidyFlows(draft: Nodes): void {
  const taken = new Set<string>();
  for (const flow of Object.values(draft.flows ?? {})) {
    const kind = flow.boxes.map((id) => flowKind(draft.nodes[id])).find((k) => k !== null);
    const left = flow.boxes.filter((id, i) => {
      const node = draft.nodes[id];
      const fits =
        node && kind && !taken.has(id) && (i === 0 ? flowKind(node) : canTake(node, kind));
      if (fits) taken.add(id);
      return Boolean(fits);
    });
    if (left.length !== flow.boxes.length) flow.boxes.splice(0, flow.boxes.length, ...left);
  }
  prune(draft);
}

/** Copies the look of the words from one box to another. */
export function shareTextStyle(from: RuneNode, to: RuneNode): void {
  for (const target of STYLE_TARGETS) {
    const source = from.style[target] as Record<string, unknown> | undefined;
    const old = to.style[target] as Record<string, unknown> | undefined;
    if (!source && !old) continue;
    const next: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(old ?? {}))
      if (!TEXT_KEYS.has(key)) next[key] = value;
    for (const key of FLOW_TEXT_KEYS) {
      if (source?.[key] !== undefined) next[key] = JSON.parse(JSON.stringify(source[key]));
    }
    if (target !== "base" && Object.keys(next).length === 0) delete to.style[target];
    else Object.assign(to.style, { [target]: next });
  }
}

/** After the look of a linked text changed in one box, every other box follows. */
export function spreadTextStyle(draft: Nodes, nodeId: string, keys: Iterable<string>): void {
  const flow = draft.flows && flowOf(draft, nodeId);
  const node = draft.nodes[nodeId];
  if (!flow || node?.type !== "text" || ![...keys].some((key) => TEXT_KEYS.has(key))) return;
  for (const id of flow.boxes) {
    const other = draft.nodes[id];
    if (other && id !== nodeId) shareTextStyle(node, other);
  }
}

/** Links within a copied tree as they were in the original. `pairs` maps old ids to new ones. */
export function copyFlows(
  draft: Nodes,
  pairs: ReadonlyMap<string, string>,
  newId: () => string,
): void {
  for (const flow of Object.values(draft.flows ?? {})) {
    if (!flow.boxes.every((id) => pairs.has(id))) continue;
    const id = newId();
    draft.flows![id] = { id, boxes: flow.boxes.map((box) => pairs.get(box)!) };
  }
}

/** The words of `next` after those of `text`, as its own paragraph. */
export function appendText(
  text: Pick<Extract<RuneNode, { type: "text" }>["props"], "text" | "runs">,
  next: Pick<Extract<RuneNode, { type: "text" }>["props"], "text" | "runs">,
) {
  if (!next.text) return { text: text.text, runs: [...(text.runs ?? [])] };
  const end = text.text.length;
  return spliceText(text.text, text.runs, end, end, [
    ...(end > 0 ? [{ text: "\n" }] : []),
    ...textSegments(next.text, next.runs),
  ]);
}
