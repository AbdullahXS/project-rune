import type { VectorAsset } from "./schema/assets.ts";
import type { RuneDocument } from "./schema/document.ts";
import { canContain, type RuneNode } from "./schema/nodes.ts";
import type { TokenRef } from "./schema/primitives.ts";
import { STYLE_TARGETS, styleAssetIds } from "./schema/style.ts";
import { isTokenRef, resolveToken, visitTokenRefs } from "./tokens.ts";

export interface Issue {
  code: string;
  message: string;
  path?: string;
}

const has = (record: object, key: string) => Object.hasOwn(record, key);

function tokenIssues(doc: RuneDocument, value: unknown, path: string, out: Issue[]): void {
  visitTokenRefs(value, (ref: TokenRef) => {
    if (resolveToken(doc.dna, ref.token) === undefined) {
      out.push({
        code: "unresolved-token",
        message: `Token "${ref.token}" does not exist`,
        path,
      });
    }
  });
}

function assetIssue(
  doc: RuneDocument,
  assetId: string,
  kind: "image" | "vector",
  path: string,
): Issue | null {
  const asset = has(doc.assets, assetId) ? doc.assets[assetId] : undefined;
  if (!asset) return { code: "missing-asset", message: `Asset ${assetId} does not exist`, path };
  if (asset.kind !== kind) {
    return {
      code: "asset-kind",
      message: `Asset ${assetId} is ${asset.kind}, expected ${kind}`,
      path,
    };
  }
  return null;
}

/** Token and asset references of a single node. Used by operations and by full validation. */
export function nodeReferenceIssues(doc: RuneDocument, node: RuneNode): Issue[] {
  const out: Issue[] = [];
  const path = `nodes.${node.id}`;
  tokenIssues(doc, node.style, `${path}.style`, out);
  if (node.motion) tokenIssues(doc, node.motion, `${path}.motion`, out);
  if ("runs" in node.props) tokenIssues(doc, node.props.runs, `${path}.props.runs`, out);

  if (node.type === "image" && node.props.assetId) {
    const issue = assetIssue(doc, node.props.assetId, "image", `${path}.props.assetId`);
    if (issue) out.push(issue);
  }
  if ((node.type === "vector" || node.type === "icon") && node.props.assetId) {
    const issue = assetIssue(doc, node.props.assetId, "vector", `${path}.props.assetId`);
    if (issue) out.push(issue);
  }
  if (node.type === "button" && node.props.icon) {
    const issue = assetIssue(doc, node.props.icon.assetId, "vector", `${path}.props.icon.assetId`);
    if (issue) out.push(issue);
  }
  if (node.type === "instance") {
    if (!doc.components || !has(doc.components, node.props.componentId)) {
      out.push({
        code: "missing-component",
        message: `Component ${node.props.componentId} does not exist`,
        path: `${path}.props.componentId`,
      });
    }
    for (const [target, override] of Object.entries(node.props.overrides ?? {})) {
      if (override.assetId && !has(doc.assets, override.assetId)) {
        out.push({
          code: "missing-asset",
          message: `Asset ${override.assetId} does not exist`,
          path: `${path}.props.overrides.${target}.assetId`,
        });
      }
    }
  }
  for (const target of STYLE_TARGETS) {
    for (const id of styleAssetIds(node.style[target])) {
      const issue = assetIssue(doc, id, "image", `${path}.style.${target}.backgroundAsset`);
      if (issue) out.push(issue);
    }
  }
  return out;
}

/** Id of the component whose tree contains `nodeId`, or null when the node is on a page. */
export function owningComponent(doc: RuneDocument, nodeId: string): string | null {
  let node = has(doc.nodes, nodeId) ? doc.nodes[nodeId] : undefined;
  let guard = 0;
  while (node?.parentId && guard++ < 10000) node = doc.nodes[node.parentId];
  const rootId = node?.id;
  return Object.values(doc.components ?? {}).find((c) => c.rootId === rootId)?.id ?? null;
}

/** True when rendering component `from` would render component `target` (directly or nested). */
function componentReaches(
  doc: RuneDocument,
  from: string,
  target: string,
  seen = new Set<string>(),
): boolean {
  if (from === target) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  const component = doc.components && has(doc.components, from) ? doc.components[from] : undefined;
  const stack = component ? [component.rootId] : [];
  let guard = 0;
  while (stack.length > 0 && guard++ < 200_000) {
    const node = doc.nodes[stack.pop() as string];
    if (!node) continue;
    if (node.type === "instance" && componentReaches(doc, node.props.componentId, target, seen)) {
      return true;
    }
    stack.push(...node.children);
  }
  return false;
}

/** Document-aware rules for an instance: its component fits the parent and never contains itself. */
export function instanceIssues(doc: RuneDocument, node: RuneNode): Issue[] {
  if (node.type !== "instance") return [];
  const path = `nodes.${node.id}`;
  const { componentId } = node.props;
  const component =
    doc.components && has(doc.components, componentId) ? doc.components[componentId] : undefined;
  if (!component) return []; // reported by nodeReferenceIssues
  const out: Issue[] = [];
  const isSection = doc.nodes[component.rootId]?.type === "section";
  const parent = node.parentId ? doc.nodes[node.parentId] : undefined;
  if (parent && (parent.type === "root") !== isSection) {
    out.push({
      code: "containment",
      message: isSection
        ? `Section component "${component.name}" can only be placed directly on a page`
        : `Component "${component.name}" must be placed inside a section or frame`,
      path,
    });
  }
  const owner = owningComponent(doc, node.id);
  if (owner && componentReaches(doc, componentId, owner)) {
    out.push({ code: "component-cycle", message: "A component cannot contain itself", path });
  }
  return out;
}

/** Structural integrity of a vector asset: every vector node reachable exactly once from the roots. */
export function vectorAssetIssues(doc: RuneDocument, asset: VectorAsset): Issue[] {
  const out: Issue[] = [];
  const path = `assets.${asset.id}`;
  for (const [key, vnode] of Object.entries(asset.nodes)) {
    if (vnode.id !== key) {
      out.push({ code: "id-mismatch", message: `Vector node key ${key} ≠ id ${vnode.id}`, path });
    }
  }
  const seen = new Set<string>();
  const visit = (id: string) => {
    if (seen.has(id)) {
      out.push({ code: "vector-graph", message: `Vector node ${id} is referenced twice`, path });
      return;
    }
    seen.add(id);
    const vnode = has(asset.nodes, id) ? asset.nodes[id] : undefined;
    if (!vnode) {
      out.push({ code: "vector-graph", message: `Vector node ${id} does not exist`, path });
      return;
    }
    if (vnode.type === "group") for (const child of vnode.children) visit(child);
  };
  for (const id of asset.rootIds) visit(id);
  for (const id of Object.keys(asset.nodes)) {
    if (!seen.has(id)) {
      out.push({ code: "orphan", message: `Vector node ${id} is unreachable`, path });
    }
  }
  tokenIssues(doc, asset.nodes, `${path}.nodes`, out);
  return out;
}

/**
 * Semantic integrity beyond the Zod schema: tree consistency, containment, reachability,
 * unique slugs, token/asset references. Returns an empty array for a valid document.
 */
export function checkIntegrity(doc: RuneDocument): Issue[] {
  const out: Issue[] = [];

  for (const [key, node] of Object.entries(doc.nodes)) {
    if (node.id !== key)
      out.push({ code: "id-mismatch", message: `Node key ${key} ≠ id ${node.id}` });
  }
  for (const [key, page] of Object.entries(doc.pages)) {
    if (page.id !== key)
      out.push({ code: "id-mismatch", message: `Page key ${key} ≠ id ${page.id}` });
  }
  for (const [key, asset] of Object.entries(doc.assets)) {
    if (asset.id !== key) {
      out.push({ code: "id-mismatch", message: `Asset key ${key} ≠ id ${asset.id}` });
    }
  }

  const pageIds = Object.keys(doc.pages);
  const order = new Set(doc.pageOrder);
  if (order.size !== doc.pageOrder.length || order.size !== pageIds.length) {
    out.push({ code: "page-order", message: "pageOrder must list every page exactly once" });
  }
  for (const id of doc.pageOrder) {
    if (!has(doc.pages, id)) out.push({ code: "page-order", message: `Unknown page ${id}` });
  }

  const slugs = new Set<string>();
  for (const page of Object.values(doc.pages)) {
    if (slugs.has(page.slug)) {
      out.push({ code: "duplicate-slug", message: `Slug "${page.slug}" is used twice` });
    }
    slugs.add(page.slug);
  }

  const { tablet, mobile } = doc.settings.breakpoints;
  if (tablet <= mobile) {
    out.push({ code: "breakpoints", message: "Tablet breakpoint must be larger than mobile" });
  }

  // Tree: DFS from every page root. Each node must be reached exactly once.
  const reached = new Set<string>();
  let anchors = new Set<string>();
  const walk = (id: string, expectedParent: string | null, parentType: RuneNode["type"] | null) => {
    const node = has(doc.nodes, id) ? doc.nodes[id] : undefined;
    if (!node) {
      out.push({ code: "missing-node", message: `Node ${id} does not exist` });
      return;
    }
    if (reached.has(id)) {
      out.push({ code: "tree", message: `Node ${id} has more than one parent or forms a cycle` });
      return;
    }
    reached.add(id);
    if (node.anchor !== undefined) {
      if (anchors.has(node.anchor)) {
        out.push({
          code: "duplicate-anchor",
          message: `Anchor "${node.anchor}" is used twice on a page`,
          path: `nodes.${id}.anchor`,
        });
      }
      anchors.add(node.anchor);
    }
    if (node.parentId !== expectedParent) {
      out.push({ code: "tree", message: `Node ${id} parentId does not match its parent` });
    }
    if (parentType && !canContain(parentType, node.type)) {
      out.push({ code: "containment", message: `${node.type} cannot be inside ${parentType}` });
    }
    for (const child of node.children) walk(child, node.id, node.type);
  };
  for (const page of Object.values(doc.pages)) {
    const root = has(doc.nodes, page.rootId) ? doc.nodes[page.rootId] : undefined;
    if (root?.type !== "root") {
      out.push({ code: "page-root", message: `Page ${page.id} root must be a root node` });
      continue;
    }
    anchors = new Set();
    walk(page.rootId, null, null);
  }
  for (const [key, component] of Object.entries(doc.components ?? {})) {
    if (component.id !== key) {
      out.push({ code: "id-mismatch", message: `Component key ${key} ≠ id ${component.id}` });
    }
    const root = has(doc.nodes, component.rootId) ? doc.nodes[component.rootId] : undefined;
    if (!root || root.type === "root") {
      out.push({ code: "component-root", message: `Component ${key} has no valid root node` });
      continue;
    }
    anchors = new Set();
    walk(component.rootId, null, null);
  }
  for (const id of Object.keys(doc.nodes)) {
    if (!reached.has(id)) out.push({ code: "orphan", message: `Node ${id} is not on any page` });
  }

  for (const node of Object.values(doc.nodes)) {
    out.push(...nodeReferenceIssues(doc, node), ...instanceIssues(doc, node));
  }

  for (const [key, text] of Object.entries(doc.dna.text)) {
    if (!has(doc.dna.font, text.font)) {
      out.push({ code: "unresolved-token", message: `Text style ${key} uses unknown font` });
    }
  }
  for (const [key, font] of Object.entries(doc.dna.font)) {
    if (font.source === "asset" && !font.assetId) {
      out.push({ code: "missing-asset", message: `Font ${key} has source "asset" but no assetId` });
    }
    if (font.assetId && !has(doc.assets, font.assetId)) {
      out.push({
        code: "missing-asset",
        message: `Font ${key} uses missing asset ${font.assetId}`,
      });
    }
  }
  for (const ref of doc.dna.illustration.palette) {
    if (!isTokenRef(ref) || resolveToken(doc.dna, ref.token) === undefined) {
      out.push({ code: "unresolved-token", message: `Palette token ${ref.token} does not exist` });
    }
  }

  const ogImages = [doc.meta.seo?.ogImage, ...Object.values(doc.pages).map((p) => p.seo?.ogImage)];
  for (const id of ogImages) {
    if (id) {
      const issue = assetIssue(doc, id, "image", "seo.ogImage");
      if (issue) out.push(issue);
    }
  }

  for (const asset of Object.values(doc.assets)) {
    if (asset.kind === "vector") out.push(...vectorAssetIssues(doc, asset));
  }
  return out;
}
