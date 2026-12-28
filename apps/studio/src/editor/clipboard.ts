import {
  type Asset,
  AssetSchema,
  applyOverride,
  canContain,
  createId,
  type InstanceOverride,
  type NodeSpec,
  NodeSpecSchema,
  type NodeType,
  type Operation,
  type RuneDocument,
  resolveToken,
} from "@rune/document";
import { z } from "zod";
import { reportError } from "../engine/errors.ts";
import type { EditorStore } from "../store/editor-store.ts";
import { deleteNodes, run, targetsOf } from "./commands.ts";
import { storyPart } from "./editorial/story.ts";
import { keepKnown } from "./interface/keep-known.ts";
import { isFree, viewArtboard, viewRootId } from "./selection.ts";

/** Copied nodes, portable between pages and projects. Validated again when pasted. */
const ClipboardSchema = z.strictObject({
  kind: z.literal("rune-nodes"),
  version: z.literal(1),
  docId: z.string(),
  items: z
    .array(
      z.strictObject({
        spec: NodeSpecSchema,
        /** For instances: an independent copy, used when the component is not in the target. */
        expanded: NodeSpecSchema.optional(),
        parentId: z.string().nullable(),
      }),
    )
    .max(500),
  assets: z.array(AssetSchema).max(500),
});
export type Clipboard = z.infer<typeof ClipboardSchema>;

const STORAGE_KEY = "rune.clipboard";
const MAX_TEXT = 5 * 1024 * 1024;

export function toSpec(
  doc: RuneDocument,
  id: string,
  options: { expand?: boolean; override?: Record<string, InstanceOverride> } = {},
): NodeSpec {
  let node = doc.nodes[id]!;
  if (options.override) node = applyOverride(node, options.override[id]);
  if (node.type === "instance" && options.expand) {
    const component = doc.components?.[node.props.componentId];
    if (component) {
      const inner = toSpec(doc, component.rootId, {
        expand: true,
        override: node.props.overrides ?? {},
      });
      return {
        ...inner,
        // What the copy does when clicked comes along; the component's own stays where it has none.
        ...(node.modes && { modes: structuredClone(node.modes) }),
        ...(node.interactions && { interactions: structuredClone(node.interactions) }),
        ...(node.bind && { bind: structuredClone(node.bind) }),
        style: { ...inner.style, base: { ...inner.style?.base, ...node.style.base } },
      };
    }
  }
  return {
    type: node.type as NodeSpec["type"],
    ...(node.name !== undefined && { name: node.name }),
    ...(node.hidden && { hidden: true }),
    // A copy of one linked box has the words it shows; the link stays behind.
    props: structuredClone(storyPart(doc, id)?.node.props ?? node.props),
    style: structuredClone(node.style),
    ...(node.motion && { motion: structuredClone(node.motion) }),
    ...(node.a11y && { a11y: structuredClone(node.a11y) }),
    ...(node.modes && { modes: structuredClone(node.modes) }),
    ...(node.interactions && { interactions: structuredClone(node.interactions) }),
    ...(node.bind && { bind: structuredClone(node.bind) }),
    ...(node.rules && { rules: structuredClone(node.rules) }),
    ...(node.children.length > 0 && {
      children: node.children.map((c) => toSpec(doc, c, options)),
    }),
  };
}

function assetIdsIn(value: unknown, into: Set<string>): void {
  for (const match of (JSON.stringify(value) ?? "").matchAll(/"assetId":"(a_[A-Za-z0-9]+)"/g)) {
    into.add(match[1]!);
  }
}

export function serialize(doc: RuneDocument, ids: readonly string[]): Clipboard {
  const items = ids.map((id) => {
    const node = doc.nodes[id]!;
    return {
      spec: toSpec(doc, id),
      ...(node.type === "instance" && { expanded: toSpec(doc, id, { expand: true }) }),
      parentId: node.parentId,
    };
  });
  const assetIds = new Set<string>();
  assetIdsIn(items, assetIds);
  // An adjusted picture stays adjustable elsewhere: what it was made from comes along, first.
  for (const id of [...assetIds]) {
    const asset = doc.assets[id];
    if (asset?.kind !== "image" || !asset.edit) continue;
    const { source, adjust } = asset.edit;
    assetIds.delete(id);
    for (const needed of [source, adjust.mask?.asset, id]) if (needed) assetIds.add(needed);
  }
  const assets = [...assetIds].flatMap((id) => (doc.assets[id] ? [doc.assets[id] as Asset] : []));
  return { kind: "rune-nodes", version: 1, docId: doc.id, items, assets };
}

export function parseClipboard(text: string | null | undefined): Clipboard | null {
  if (!text || text.length > MAX_TEXT || !text.startsWith('{"kind":"rune-nodes"')) return null;
  try {
    const parsed = ClipboardSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function readClipboard(): Clipboard | null {
  try {
    return parseClipboard(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

/** Copies the selection. Returns the text written, for the system clipboard. */
export function copySelection(store: EditorStore): string | null {
  const ids = targetsOf(store);
  if (ids.length === 0) return null;
  const text = JSON.stringify(serialize(store.getState().doc, ids));
  try {
    localStorage.setItem(STORAGE_KEY, text);
  } catch (error) {
    reportError(error, "Clipboard");
  }
  return text;
}

export function cutSelection(store: EditorStore): string | null {
  const ids = targetsOf(store);
  const text = copySelection(store);
  deleteNodes(store, ids);
  return text;
}

/** Removes references to tokens the target project does not have. */
function stripTokens(doc: RuneDocument, spec: NodeSpec): NodeSpec {
  const missing = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(missing);
    if (typeof value !== "object" || value === null) return false;
    const token = (value as { token?: unknown }).token;
    if (typeof token === "string") return resolveToken(doc.dna, token) === undefined;
    return Object.values(value).some(missing);
  };
  const style = Object.fromEntries(
    Object.entries(spec.style ?? {}).map(([target, props]) => [
      target,
      Object.fromEntries(Object.entries(props ?? {}).filter(([, v]) => !missing(v))),
    ]),
  );
  const { motion, ...rest } = spec;
  return {
    ...rest,
    style,
    ...(motion && !missing(motion) && { motion }),
    ...(spec.children && { children: spec.children.map((c) => stripTokens(doc, c)) }),
  };
}

const remapAssets = <T>(value: T, ids: Map<string, string>): T =>
  ids.size === 0
    ? value
    : (JSON.parse(JSON.stringify(value), (k, v) =>
        k === "assetId" && typeof v === "string" ? (ids.get(v) ?? v) : v,
      ) as T);

/** Where pasted nodes of `types` should go. */
function pasteTarget(store: EditorStore, types: NodeType[]): { id: string; index?: number } | null {
  const state = store.getState();
  const { doc, selection } = state;
  const fits = (id: string | undefined | null) => {
    const node = id ? doc.nodes[id] : undefined;
    return Boolean(node && types.every((t) => canContain(node.type, t)));
  };
  const viewRoot = viewRootId(state);
  const selected = selection ? doc.nodes[selection] : undefined;
  if (selected && fits(selected.id)) return { id: selected.id };
  // Next to the selection, walking up until the nodes fit.
  let at = selected;
  while (at?.parentId) {
    const parent = doc.nodes[at.parentId]!;
    if (fits(parent.id)) return { id: parent.id, index: parent.children.indexOf(at.id) + 1 };
    at = parent;
  }
  if (fits(viewRoot)) return { id: viewRoot };
  const section = doc.nodes[viewRoot]?.children.find(fits);
  return section ? { id: section } : null;
}

/** What an adjusted picture was made from may have got other ids. */
function remapEdit(asset: Asset, renamed: ReadonlyMap<string, string>): Asset {
  if (asset.kind !== "image" || !asset.edit) return asset;
  const { source, adjust } = asset.edit;
  const now = (id: string) => renamed.get(id) ?? id;
  return {
    ...asset,
    edit: {
      source: now(source),
      adjust: { ...adjust, ...(adjust.mask && { mask: { asset: now(adjust.mask.asset) } }) },
    },
  };
}

export function paste(store: EditorStore, clip: Clipboard | null = readClipboard()): boolean {
  if (!clip || clip.items.length === 0) return false;
  const doc = store.getState().doc;
  const ops: Operation[] = [];
  const renamed = new Map<string, string>();
  for (const asset of clip.assets) {
    const existing = doc.assets[asset.id];
    if (existing && JSON.stringify(existing) === JSON.stringify(asset)) continue;
    const id = existing ? createId("a") : asset.id;
    if (existing) renamed.set(asset.id, id);
    ops.push({ type: "asset.add", params: { asset: { ...remapEdit(asset, renamed), id } } });
  }

  const specs = clip.items.map((item) => {
    const spec = item.spec;
    const componentId = spec.props?.componentId as string | undefined;
    const usable =
      spec.type !== "instance" ||
      (clip.docId === doc.id && componentId && doc.components?.[componentId]);
    return {
      spec: remapAssets(stripTokens(doc, usable ? spec : (item.expanded ?? spec)), renamed),
      parentId: item.parentId,
    };
  });
  for (const item of specs) item.spec = keepKnown(doc, item.spec);
  const target = pasteTarget(
    store,
    specs.map((s) => s.spec.type),
  );
  if (!target) return false;

  const parent = doc.nodes[target.id]!;
  const artboard = viewArtboard(store.getState());
  const ids: string[] = [];
  specs.forEach(({ spec, parentId }, i) => {
    const id = createId("n");
    ids.push(id);
    const base = { ...spec.style?.base };
    // Offset when pasting on top of the original.
    if (artboard && isFree(undefined, { base }) && parentId === parent.id) {
      if (typeof base.left === "number") base.left += 16;
      if (typeof base.top === "number") base.top += 16;
    }
    ops.push({
      type: "node.insert",
      params: {
        parentId: parent.id,
        ...(target.index !== undefined && { index: target.index + i }),
        node: { ...spec, id, style: { ...spec.style, base } },
      },
    });
  });
  if (!run(store, ops, "Paste")) return false;
  store.getState().selectMany(ids);
  return true;
}
