/**
 * Rules on objects: allowed ranges instead of a plain lock. Checked at the end of every
 * transaction, so no panel, tool or assistant gets past them. A change that would break one is
 * refused as a whole; nothing is ever adjusted silently.
 */
import { applyOverride } from "./components.ts";
import type { Actor } from "./ops/core.ts";
import type { RuneDocument } from "./schema/document.ts";
import type { InstanceOverride, RuneNode } from "./schema/nodes.ts";
import type { NodeRules } from "./schema/rules.ts";
import { isTokenRef, resolveToken } from "./tokens.ts";

export type LineCounter = (doc: RuneDocument, nodeId: string) => number | null;

export interface BrokenRule {
  nodeId: string;
  /** Tells one offence from another, so that an old one does not block unrelated work. */
  key: string;
  message: string;
}

const TARGETS = ["base", "tablet", "mobile", "hover", "focus", "pressed", "disabled"] as const;
const HEADING = [2, 1.5, 1.17, 1, 0.83, 0.67];
type Values = Record<string, unknown>;

/** The type size an element is shown at for one screen size or state, in pixels. */
export function typeSize(doc: RuneDocument, nodeId: string, target = "base"): number {
  const node = doc.nodes[nodeId];
  const fallback = doc.dna.text.body?.size ?? 16;
  if (!node) return fallback;
  const chain =
    target === "base"
      ? ["base"]
      : target === "mobile"
        ? ["base", "tablet", "mobile"]
        : ["base", target];
  const style: Values = {};
  for (const step of chain)
    Object.assign(style, (node.style as unknown as Record<string, Values>)[step]);
  if (typeof style.fontSize === "number") return style.fontSize;
  if (isTokenRef(style.textStyle)) {
    const text = resolveToken(doc.dna, style.textStyle.token) as { size?: number } | undefined;
    if (text?.size) return text.size;
  }
  const inherited = node.parentId ? typeSize(doc, node.parentId, target) : fallback;
  return node.type === "heading" ? inherited * (HEADING[node.props.level - 1] ?? 1) : inherited;
}

export const textOf = (node: RuneNode): string | null => {
  const props = node.props as Values;
  const value = props.text ?? props.label;
  return typeof value === "string" ? value : null;
};

/** `#RGB`, `#RRGGBB` and token references as one comparable form; null for anything else. */
export function hexColor(doc: RuneDocument, value: unknown): string | null {
  if (isTokenRef(value)) {
    return hexColor(doc, (resolveToken(doc.dna, value.token) as { value?: unknown })?.value);
  }
  if (typeof value !== "string" || !/^#[0-9a-f]{3,8}$/i.test(value)) return null;
  let hex = value.slice(1).toUpperCase();
  if (hex.length === 3 || hex.length === 4) hex = [...hex].map((c) => c + c).join("");
  if (hex.length === 8 && hex.endsWith("FF")) hex = hex.slice(0, 6);
  return `#${hex}`;
}

/** Every colour in a value. Shadows and effects are shading, not one of the element's colours. */
function colorsIn(doc: RuneDocument, value: unknown, into: Set<string>): void {
  const color = hexColor(doc, value);
  if (color) {
    // Fully transparent is no colour at all.
    if (!(color.length === 9 && color.endsWith("00"))) into.add(color);
    return;
  }
  if (!value || typeof value !== "object" || isTokenRef(value)) return;
  for (const [key, inner] of Object.entries(value)) {
    if (/shadow|filter/i.test(key) || (inner as { hidden?: boolean })?.hidden === true) continue;
    colorsIn(doc, inner, into);
  }
}

export function colorsOf(doc: RuneDocument, nodeId: string): string[] {
  const node = doc.nodes[nodeId];
  if (!node) return [];
  const out = new Set<string>();
  colorsIn(doc, node.style, out);
  const props = node.props as Values;
  colorsIn(doc, props.runs, out);
  if (textOf(node) !== null) {
    let from: RuneNode | undefined = node;
    while (from && from.style.base.color === undefined) {
      from = from.parentId ? doc.nodes[from.parentId] : undefined;
    }
    const color = from?.style.base.color ?? { token: "color.text" };
    colorsIn(doc, color, out);
  }
  const asset = typeof props.assetId === "string" ? doc.assets[props.assetId] : undefined;
  if (asset?.kind === "vector") colorsIn(doc, asset.nodes, out);
  return [...out];
}

const hardLines = (text: string) => text.split("\n").length;

function nameOf(doc: RuneDocument, node: RuneNode): string {
  const own = node.name ?? textOf(node)?.split("\n")[0]?.slice(0, 30);
  let top = node;
  while (top.parentId && doc.nodes[top.parentId]) top = doc.nodes[top.parentId]!;
  const page = Object.values(doc.pages).find((p) => p.rootId === top.id);
  return `“${own || node.type}”${page?.size ? ` in ${page.name}` : ""}`;
}

const range = (size: NonNullable<NodeRules["size"]>) =>
  size.min !== undefined && size.max !== undefined
    ? `${size.min}–${size.max} px`
    : size.min !== undefined
      ? `${size.min} px or more`
      : `up to ${size.max} px`;

function brokenBy(doc: RuneDocument, node: RuneNode, countLines?: LineCounter): BrokenRule[] {
  const rules = node.rules!;
  const out: BrokenRule[] = [];
  const add = (key: string, what: string) =>
    out.push({
      nodeId: node.id,
      key: `${node.id}|${key}`,
      message: `${nameOf(doc, node)}: ${what}${rules.note ? ` (${rules.note})` : ""}`,
    });
  const text = textOf(node);
  if (rules.size && text !== null) {
    const runs = ((node.props as Values).runs as { scale?: number }[] | undefined) ?? [];
    const scales = [1, ...runs.flatMap((r) => (r.scale ? [r.scale] : []))];
    for (const target of TARGETS) {
      if (target !== "base" && !node.style[target]) continue;
      for (const scale of scales) {
        const size = Math.round(typeSize(doc, node.id, target) * scale * 10) / 10;
        if (size < (rules.size.min ?? 0) || size > (rules.size.max ?? Number.POSITIVE_INFINITY)) {
          add(`size|${size}`, `type size ${size} px is not allowed, only ${range(rules.size)}.`);
        }
      }
    }
  }
  if (rules.lines !== undefined && text !== null) {
    const lines = Math.max(hardLines(text), countLines?.(doc, node.id) ?? 0);
    if (lines > rules.lines) {
      add(`lines|${lines}`, `${lines} lines, at most ${rules.lines} allowed.`);
    }
  }
  if (rules.colors) {
    const allowed = new Set(rules.colors.map((c) => hexColor(doc, c)));
    for (const color of colorsOf(doc, node.id)) {
      if (!allowed.has(color)) add(`color|${color}`, `colour ${color} is not one of the allowed.`);
    }
  }
  return out;
}

/** Rules broken by what an instance, or a page with a parent page, shows in place of the original. */
function brokenShown(
  doc: RuneDocument,
  by: string,
  overrides: Record<string, InstanceOverride> | undefined,
  countLines?: LineCounter,
): BrokenRule[] {
  return Object.entries(overrides ?? {}).flatMap(([id, override]) => {
    const inside = brokenShown(doc, by, override.parts, countLines);
    const node = Object.hasOwn(doc.nodes, id) ? doc.nodes[id] : undefined;
    if (!node?.rules) return inside;
    const shown = applyOverride(node, override);
    const broken = brokenBy({ ...doc, nodes: { ...doc.nodes, [id]: shown } }, shown, countLines);
    return [...inside, ...broken.map((b) => ({ ...b, key: `${by}|${b.key}` }))];
  });
}

/** Everything that breaks a rule now. */
export const brokenRules = (doc: RuneDocument, countLines?: LineCounter): BrokenRule[] => [
  ...Object.values(doc.nodes).flatMap((n) => [
    ...(n.rules ? brokenBy(doc, n, countLines) : []),
    ...(n.type === "instance" ? brokenShown(doc, n.id, n.props.overrides, countLines) : []),
  ]),
  ...Object.values(doc.pages).flatMap((p) =>
    brokenShown(doc, p.id, p.parent?.overrides, countLines),
  ),
];

/** Why a change from `before` to `after` is refused, or null when it is fine. */
export function brokenRule(
  before: RuneDocument,
  after: RuneDocument,
  actor: Actor,
  countLines?: LineCounter,
): BrokenRule | null {
  if (before === after) return null;
  if (actor === "ai") {
    const gone = Object.values(before.nodes).find((n) => n.rules && !after.nodes[n.id]);
    if (gone) {
      return {
        nodeId: gone.id,
        key: gone.id,
        message: `${nameOf(before, gone)} has rules and can only be deleted by you.`,
      };
    }
  }
  const now = brokenRules(after, countLines);
  if (now.length === 0) return null;
  const old = new Set(brokenRules(before, countLines).map((b) => b.key));
  return now.find((b) => !old.has(b.key)) ?? null;
}
