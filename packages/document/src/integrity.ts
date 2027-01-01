import { instanceComponents } from "./components.ts";
import { sourceLayers } from "./composition.ts";
import { editorialIssues, tableNodeIssues } from "./editorial/issues.ts";

import { interactionIssues, isScreen, variableIssues } from "./interactions.ts";
import { languageIssues, visitWords } from "./languages.ts";
import { modeIssues, nodeModeIssues } from "./modes.ts";
import { modifierIssues, objectMaterials, sceneCompositions } from "./scene.ts";

import type { Asset, VectorAsset } from "./schema/assets.ts";
import type { Composition, Layer } from "./schema/composition.ts";
import type { RuneDocument } from "./schema/document.ts";
import { canContain, fillsSlot, type RuneNode } from "./schema/nodes.ts";
import type { TokenRef } from "./schema/primitives.ts";
import type { Scene } from "./schema/scene.ts";
import { STYLE_TARGETS, styleAssetIds } from "./schema/style.ts";
import { isTokenRef, resolveToken, visitTokenRefs } from "./tokens.ts";
import { componentSetIssues } from "./variants.ts";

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
  kind: Exclude<Asset["kind"], "font">,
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

  if (node.type === "frame" && (node.props.table || node.props.contents || node.props.form)) {
    tokenIssues(doc, [node.props.table, node.props.contents], `${path}.props`, out);
    out.push(...tableNodeIssues(node));
  }

  if (node.type === "image" && node.props.assetId) {
    const issue = assetIssue(doc, node.props.assetId, "image", `${path}.props.assetId`);
    if (issue) out.push(issue);
  }
  if (node.type === "image" && node.props.film) {
    const issue = assetIssue(doc, node.props.film.assetId, "video", `${path}.props.film.assetId`);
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
      for (const { assetId } of [override, ...Object.values(override.parts ?? {})]) {
        if (assetId && !has(doc.assets, assetId)) {
          out.push({
            code: "missing-asset",
            message: `Asset ${assetId} does not exist`,
            path: `${path}.props.overrides.${target}.assetId`,
          });
        }
      }
      if (override.componentId && !has(doc.components ?? {}, override.componentId)) {
        out.push({
          code: "missing-component",
          message: `Component ${override.componentId} does not exist`,
          path: `${path}.props.overrides.${target}.componentId`,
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
  out.push(...nodeModeIssues(doc, node), ...interactionIssues(doc, node));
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
    if (
      node.type === "instance" &&
      instanceComponents(node).some((id) => componentReaches(doc, id, target, seen))
    ) {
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
  if (owner && instanceComponents(node).some((id) => componentReaches(doc, id, owner))) {
    out.push({ code: "component-cycle", message: "A component cannot contain itself", path });
  }
  for (const id of instanceComponents(node).slice(1)) {
    const swapped = has(doc.components ?? {}, id) ? doc.components?.[id] : undefined;
    if (swapped && doc.nodes[swapped.rootId]?.type === "section") {
      out.push({
        code: "containment",
        message: `Section component "${swapped.name}" cannot take the place of a part`,
        path,
      });
    }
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
  for (const [key, entity] of Object.entries(asset.drafting?.entities ?? {})) {
    if (entity.id !== key) {
      out.push({ code: "id-mismatch", message: `Shape key ${key} ≠ id ${entity.id}`, path });
    }
  }
  return out;
}

/** Rules of one layer: its assets, tokens, parent, matte and nested composition fit the project. */
export function layerIssues(doc: RuneDocument, comp: Composition, layer: Layer): Issue[] {
  const out: Issue[] = [];
  const path = `compositions.${comp.id}.layers.${layer.id}`;
  const add = (code: string, message: string) => out.push({ code, message, path });
  if (layer.end <= layer.start) add("layer-time", `"${layer.name}" must end after it starts`);
  tokenIssues(doc, layer.props, `${path}.props`, out);
  tokenIssues(doc, layer.effects, `${path}.effects`, out);
  tokenIssues(doc, [layer.transitionIn, layer.transitionOut], `${path}.transition`, out);
  if (
    layer.type === "image" ||
    layer.type === "vector" ||
    layer.type === "video" ||
    layer.type === "audio"
  ) {
    const issue = assetIssue(doc, layer.props.assetId, layer.type, `${path}.props.assetId`);
    if (issue) out.push(issue);
  }
  for (const fx of layer.effects) {
    if (fx.type !== "look" || !fx.params.lut) continue;
    const issue = assetIssue(doc, fx.params.lut, "look", `${path}.effects.${fx.id}`);
    if (issue) out.push(issue);
  }
  if (layer.type === "shape" && layer.props.shape === "path" && !layer.props.path) {
    add("layer-path", `"${layer.name}" has no path`);
  }
  const animators = layer.type === "text" ? (layer.props.animators ?? []) : [];
  const sources = layer.type === "fluid" ? layer.props.sources : [];
  const ids = [...layer.masks, ...layer.effects, ...animators, ...sources].map((x) => x.id);
  if (new Set(ids).size !== ids.length) {
    add("id-mismatch", "Masks, effects, animators and sources need their own ids");
  }
  if (layer.type === "particles" && layer.props.look.kind === "asset") {
    for (const id of layer.props.look.assetIds) {
      const kind = has(doc.assets, id) && doc.assets[id]?.kind === "vector" ? "vector" : "image";
      const issue = assetIssue(doc, id, kind, `${path}.props.look`);
      if (issue) out.push(issue);
    }
  }
  for (const { layerId } of sourceLayers(layer)) {
    const from = has(comp.layers, layerId) ? comp.layers[layerId] : undefined;
    if (!from) add("source-layer", "The layer that particles or smoke come from does not exist");
    // Smoke may come from particles, but nothing comes from smoke, so there are no circles.
    else if (
      ["audio", "adjustment", "null", "fluid"].includes(from.type) ||
      (layer.type === "particles" && from.type === "particles") ||
      // Footage of the moment they begin, or of every step of a flow, would have to be decoded
      // before any frame can be drawn.
      from.type === "video"
    ) {
      add("source-layer", `Nothing can come from "${from.name}"`);
    }
  }
  if (layer.matte) {
    if (layer.matte.layerId === layer.id) add("matte", "A layer cannot be its own matte");
    else if (!has(comp.layers, layer.matte.layerId)) add("matte", "The matte layer does not exist");
    else {
      const seen = new Set([layer.id]);
      let next: string | undefined = layer.matte.layerId;
      while (next && has(comp.layers, next)) {
        if (seen.has(next)) {
          add("matte", "Mattes cannot use each other in a circle");
          break;
        }
        seen.add(next);
        next = comp.layers[next]?.matte?.layerId;
      }
    }
  }
  const from = layer.transitionIn?.from;
  if (from !== undefined && (from === layer.id || !has(comp.layers, from))) {
    add("transition", "A transition comes out of a layer that does not exist");
  }
  const seen = new Set([layer.id]);
  let parent = layer.parentId;
  while (parent !== undefined) {
    if (!has(comp.layers, parent)) {
      add("layer-parent", "The parent layer does not exist");
      break;
    }
    if (seen.has(parent)) {
      add("layer-parent", "A layer cannot follow itself");
      break;
    }
    seen.add(parent);
    parent = comp.layers[parent]?.parentId;
  }
  if (layer.type === "comp") {
    const target = layer.props.compId;
    if (!doc.compositions || !has(doc.compositions, target)) {
      add("missing-composition", `Composition ${target} does not exist`);
    } else if (compositionReaches(doc, target, comp.id)) {
      add("composition-cycle", "A composition cannot contain itself");
    }
  }
  if (layer.type === "scene") {
    const { sceneId, cameraId } = layer.props;
    const scene = doc.scenes && has(doc.scenes, sceneId) ? doc.scenes[sceneId] : undefined;
    if (!scene) add("missing-scene", `Scene ${sceneId} does not exist`);
    else {
      if (cameraId && scene.objects[cameraId]?.type !== "camera") {
        add("scene-camera", `"${layer.name}" looks through a camera that does not exist`);
      }
      if (sceneCompositions(scene).some((id) => compositionReaches(doc, id, comp.id))) {
        add("composition-cycle", "A composition cannot contain itself");
      }
    }
  }
  return out;
}

/** True when drawing composition `from` would draw `target`. */
export function compositionReaches(doc: RuneDocument, from: string, target: string): boolean {
  const seen = new Set<string>();
  const stack = [from];
  while (stack.length > 0) {
    const id = stack.pop() as string;
    if (id === target) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    const comp = doc.compositions && has(doc.compositions, id) ? doc.compositions[id] : undefined;
    for (const l of Object.values(comp?.layers ?? {})) {
      if (l.type === "comp") stack.push(l.props.compId);
      if (l.type === "scene") {
        const scene = doc.scenes?.[l.props.sceneId];
        if (scene) stack.push(...sceneCompositions(scene));
      }
    }
  }
  return false;
}

/** Rules of a 3D scene. Loops through its textures are found from the compositions that show it. */
export function sceneIssues(doc: RuneDocument, scene: Scene): Issue[] {
  const out: Issue[] = [];
  const path = `scenes.${scene.id}`;
  const add = (code: string, message: string) => out.push({ code, message, path });
  const { objects, materials } = scene;
  tokenIssues(doc, [objects, materials, scene.background], path, out);
  const ids = Object.keys(objects);
  const order = new Set(scene.objectOrder);
  if (
    order.size !== scene.objectOrder.length ||
    order.size !== ids.length ||
    ids.some((id) => !order.has(id))
  ) {
    add("object-order", "objectOrder must list every object once");
  }
  const asset = (id: string, kind: Exclude<Asset["kind"], "font">) => {
    const issue = assetIssue(doc, id, kind, path);
    if (issue) out.push(issue);
  };
  for (const [key, o] of Object.entries(objects)) {
    if (o.id !== key) add("id-mismatch", `Object key ${key} ≠ id ${o.id}`);
    const seen = new Set([key]);
    for (let parent = o.parentId; parent; parent = objects[parent]?.parentId) {
      if (!has(objects, parent)) {
        add("object-parent", `The group of "${o.name}" does not exist`);
        break;
      }
      if (seen.has(parent)) {
        add("object-parent", `"${o.name}" cannot be inside itself`);
        break;
      }
      seen.add(parent);
    }
    for (const id of objectMaterials(o)) {
      if (!has(materials, id)) add("missing-material", `A material of "${o.name}" does not exist`);
    }
    if (o.type === "vector") asset(o.assetId, "vector");
    if (o.type === "model") asset(o.assetId, "model");
    if (o.type === "mesh") asset(o.assetId, "mesh");
    for (const problem of modifierIssues(scene, o)) add("scene-modifier", problem);
    if (o.type === "text") {
      const own = (o.animators ?? []).map((a) => a.id);
      if (new Set(own).size !== own.length) add("id-mismatch", "Animators need their own ids");
    }
    if (o.type === "camera") {
      const focus = o.blur?.focus.kind === "object" ? o.blur.focus.objectId : undefined;
      for (const id of [o.targetId, focus]) {
        if (id === key) add("scene-camera", `"${o.name}" cannot look at itself`);
        else if (id && !has(objects, id)) add("scene-camera", `"${o.name}" looks at nothing`);
      }
    }
  }
  for (const [key, m] of Object.entries(materials)) {
    if (m.id !== key) add("id-mismatch", `Material key ${key} ≠ id ${m.id}`);
    for (const texture of Object.values(m.maps ?? {})) {
      if (!texture) continue;
      if (texture.source.kind === "asset") asset(texture.source.assetId, "image");
      else if (!doc.compositions || !has(doc.compositions, texture.source.compId)) {
        add("missing-composition", `Composition ${texture.source.compId} does not exist`);
      }
    }
  }
  if (scene.environment.source.kind === "asset") {
    asset(scene.environment.source.assetId, "environment");
  }
  return out;
}

export function compositionIssues(doc: RuneDocument, comp: Composition): Issue[] {
  const out: Issue[] = [];
  const path = `compositions.${comp.id}`;
  tokenIssues(doc, comp.background, `${path}.background`, out);
  const ids = Object.keys(comp.layers);
  const order = new Set(comp.layerOrder);
  if (
    order.size !== comp.layerOrder.length ||
    order.size !== ids.length ||
    ids.some((id) => !order.has(id))
  ) {
    out.push({ code: "layer-order", message: "layerOrder must list every layer once", path });
  }
  for (const [key, layer] of Object.entries(comp.layers)) {
    if (layer.id !== key) {
      out.push({ code: "id-mismatch", message: `Layer key ${key} ≠ id ${layer.id}`, path });
    }
    out.push(...layerIssues(doc, comp, layer));
  }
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
    if (page.overlay) tokenIssues(doc, page.overlay, `pages.${page.id}.overlay`, out);
    if (slugs.has(page.slug)) {
      out.push({ code: "duplicate-slug", message: `Slug "${page.slug}" is used twice` });
    }
    slugs.add(page.slug);
  }

  const { tablet, mobile } = doc.settings.breakpoints;
  if (tablet <= mobile) {
    out.push({ code: "breakpoints", message: "Tablet breakpoint must be larger than mobile" });
  }

  const start = doc.settings.prototype?.startPageId;
  if (start && !isScreen(doc, start)) {
    out.push({ code: "prototype", message: "The first screen of the prototype is not a page" });
  }

  // Tree: DFS from every page root. Each node must be reached exactly once.
  const reached = new Set<string>();
  let anchors = new Set<string>();
  type Step = [id: string, expectedParent: string | null, parentType: RuneNode["type"] | null];
  const visit = ([id, expectedParent, parentType]: Step): Step[] => {
    const node = has(doc.nodes, id) ? doc.nodes[id] : undefined;
    if (!node) {
      out.push({ code: "missing-node", message: `Node ${id} does not exist` });
      return [];
    }
    if (reached.has(id)) {
      out.push({ code: "tree", message: `Node ${id} has more than one parent or forms a cycle` });
      return [];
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
    if (parentType && !canContain(parentType, node.type) && !fillsSlot(parentType, node)) {
      out.push({ code: "containment", message: `${node.type} cannot be inside ${parentType}` });
    }
    return node.children.map((child) => [child, node.id, node.type]);
  };
  // Without recursion, so that no depth is too much for it.
  const walk = (rootId: string) => {
    const stack: Step[] = [[rootId, null, null]];
    for (let step = stack.pop(); step; step = stack.pop()) stack.push(...visit(step).reverse());
  };
  for (const page of Object.values(doc.pages)) {
    const root = has(doc.nodes, page.rootId) ? doc.nodes[page.rootId] : undefined;
    if (root?.type !== "root") {
      out.push({ code: "page-root", message: `Page ${page.id} root must be a root node` });
      continue;
    }
    anchors = new Set();
    walk(page.rootId);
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
    walk(component.rootId);
  }
  for (const id of Object.keys(doc.nodes)) {
    if (!reached.has(id)) out.push({ code: "orphan", message: `Node ${id} is not on any page` });
  }

  for (const node of Object.values(doc.nodes)) {
    out.push(...nodeReferenceIssues(doc, node), ...instanceIssues(doc, node));
  }
  out.push(...editorialIssues(doc));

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
  out.push(...componentSetIssues(doc), ...modeIssues(doc), ...variableIssues(doc));
  out.push(...languageIssues(doc));
  visitWords(doc, (words, { lang }) => tokenIssues(doc, words.runs, `languages.${lang}`, out));
  for (const [key, comp] of Object.entries(doc.compositions ?? {})) {
    if (comp.id !== key) {
      out.push({ code: "id-mismatch", message: `Composition key ${key} ≠ id ${comp.id}` });
    }
    out.push(...compositionIssues(doc, comp));
  }
  for (const [key, scene] of Object.entries(doc.scenes ?? {})) {
    if (scene.id !== key) {
      out.push({ code: "id-mismatch", message: `Scene key ${key} ≠ id ${scene.id}` });
    }
    out.push(...sceneIssues(doc, scene));
  }
  return out;
}
