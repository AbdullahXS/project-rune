import { visitWords } from "./languages.ts";
import type { VisualDNA } from "./schema/dna.ts";
import type { RuneDocument } from "./schema/document.ts";
import { TOKEN_GROUPS, type TokenGroup, type TokenRef } from "./schema/primitives.ts";

export interface TokenPath {
  group: TokenGroup;
  key: string;
}

export function parseTokenPath(path: string): TokenPath | null {
  const dot = path.indexOf(".");
  if (dot <= 0) return null;
  const group = path.slice(0, dot);
  const key = path.slice(dot + 1);
  if (!(TOKEN_GROUPS as readonly string[]).includes(group) || key.length === 0) return null;
  return { group: group as TokenGroup, key };
}

export const formatTokenPath = (group: TokenGroup, key: string) => `${group}.${key}`;

/** Resolve a token path to its raw DNA value. Own-properties only (no prototype lookups). */
export function resolveToken(dna: VisualDNA, path: string): unknown {
  const parsed = parseTokenPath(path);
  if (!parsed) return undefined;
  const group = dna[parsed.group] as Record<string, unknown>;
  return Object.hasOwn(group, parsed.key) ? group[parsed.key] : undefined;
}

export function isTokenRef(value: unknown): value is TokenRef {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  return keys.length === 1 && keys[0] === "token" && typeof (value as TokenRef).token === "string";
}

/** Depth-first visit of every `{ token }` reference inside a value. Refs may be mutated in place. */
export function visitTokenRefs(value: unknown, visit: (ref: TokenRef) => void): void {
  if (isTokenRef(value)) {
    visit(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) visitTokenRefs(item, visit);
  } else if (typeof value === "object" && value !== null) {
    for (const item of Object.values(value)) visitTokenRefs(item, visit);
  }
}

export type TokenRefLocation =
  | { kind: "node"; nodeId: string }
  | { kind: "vector"; assetId: string; vectorNodeId: string }
  | { kind: "composition"; compositionId: string; layerId?: string }
  | { kind: "scene"; sceneId: string }
  | { kind: "overlay"; pageId: string }
  | { kind: "illustration-palette" };

/** Every token reference in a document: node styles and motion, vector paints, illustration palette. */
export function forEachTokenRef(
  doc: RuneDocument,
  fn: (ref: TokenRef, where: TokenRefLocation) => void,
): void {
  for (const node of Object.values(doc.nodes)) {
    const where: TokenRefLocation = { kind: "node", nodeId: node.id };
    visitTokenRefs(node.style, (ref) => fn(ref, where));
    if (node.motion) visitTokenRefs(node.motion, (ref) => fn(ref, where));
    if ("runs" in node.props) visitTokenRefs(node.props.runs, (ref) => fn(ref, where));
    if (node.type === "frame") {
      visitTokenRefs([node.props.table, node.props.contents], (ref) => fn(ref, where));
    }
  }
  visitWords(doc, ({ runs }, { nodeId }) => {
    if (runs) visitTokenRefs(runs, (ref) => fn(ref, { kind: "node", nodeId }));
  });
  for (const page of Object.values(doc.pages)) {
    if (page.overlay)
      visitTokenRefs(page.overlay, (r) => fn(r, { kind: "overlay", pageId: page.id }));
  }
  for (const asset of Object.values(doc.assets)) {
    if (asset.kind !== "vector") continue;
    for (const vnode of Object.values(asset.nodes)) {
      const where: TokenRefLocation = { kind: "vector", assetId: asset.id, vectorNodeId: vnode.id };
      visitTokenRefs(vnode, (ref) => fn(ref, where));
    }
  }
  for (const comp of Object.values(doc.compositions ?? {})) {
    visitTokenRefs(comp.background, (ref) =>
      fn(ref, { kind: "composition", compositionId: comp.id }),
    );
    for (const layer of Object.values(comp.layers)) {
      const where: TokenRefLocation = {
        kind: "composition",
        compositionId: comp.id,
        layerId: layer.id,
      };
      visitTokenRefs([layer.props, layer.effects, layer.transitionIn, layer.transitionOut], (ref) =>
        fn(ref, where),
      );
    }
  }
  for (const scene of Object.values(doc.scenes ?? {})) {
    visitTokenRefs([scene.objects, scene.materials, scene.background], (ref) =>
      fn(ref, { kind: "scene", sceneId: scene.id }),
    );
  }
  for (const ref of doc.dna.illustration.palette) fn(ref, { kind: "illustration-palette" });
}
