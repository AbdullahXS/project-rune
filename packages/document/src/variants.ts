import { applyOverride } from "./components.ts";
import type { Issue } from "./integrity.ts";
import { matchTrees } from "./match-parts.ts";
import type {
  ComponentProperty,
  ComponentSet,
  ComponentVariant,
  PartProperty,
} from "./schema/component-sets.ts";
import type { RuneDocument } from "./schema/document.ts";
import type { InstanceOverride, RuneNode } from "./schema/nodes.ts";

type Doc = Pick<RuneDocument, "nodes" | "components" | "componentSets">;
type Overrides = Record<string, InstanceOverride>;

export function setOf(doc: Doc, componentId: string): ComponentSet | null {
  for (const set of Object.values(doc.componentSets ?? {})) {
    if (set.variants.some((v) => v.componentId === componentId)) return set;
  }
  return null;
}

export const variantOf = (set: ComponentSet, componentId: string): ComponentVariant | undefined =>
  set.variants.find((v) => v.componentId === componentId);

export const isPartProperty = (p: ComponentProperty): p is PartProperty => p.kind !== "choice";

/** Which kinds of element a property can control. */
export function canBind(kind: PartProperty["kind"], node: RuneNode): boolean {
  if (kind === "switch") return true;
  if (kind === "slot") {
    // What draws something of its own holds no elements.
    return node.type === "frame" && !node.props.table && !node.props.contents && !node.props.form;
  }
  if (kind === "text") return ["text", "heading", "link", "button"].includes(node.type);
  return ["instance", "vector", "icon", "image"].includes(node.type);
}

/** Every element of a component, in document order. */
export function partsOf(doc: Doc, componentId: string): RuneNode[] {
  const out: RuneNode[] = [];
  const visit = (id: string) => {
    const node = doc.nodes[id];
    if (!node) return;
    out.push(node);
    node.children.forEach(visit);
  };
  const root = doc.components?.[componentId]?.rootId;
  if (root) visit(root);
  return out;
}

export interface Slot {
  /** The frame of the component whose contents an instance may replace. */
  id: string;
  /** Of the property. */
  name: string;
}

/** The slots of one component, in the order of its properties. */
export function slotsOf(doc: Doc, componentId: string): Slot[] {
  const slots = (setOf(doc, componentId)?.properties ?? []).filter(
    (p): p is PartProperty => p.kind === "slot",
  );
  if (slots.length === 0) return [];
  const own = partsOf(doc, componentId).filter((n) => canBind("slot", n));
  return slots.flatMap(({ name, parts }) =>
    own.flatMap(({ id }) => (parts.includes(id) ? [{ id, name }] : [])),
  );
}

/** What an instance puts into its slots, by slot. Of the others the component's own content shows. */
export function slotContents(doc: Pick<Doc, "nodes">, node: RuneNode): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (node.type !== "instance") return out;
  for (const id of node.children) {
    const slot = doc.nodes[id]?.fills;
    if (slot) out.set(slot, [...(out.get(slot) ?? []), id]);
  }
  return out;
}

/** For each part of one variant, the same part in another; parts without one are left out. */
export function matchParts(
  doc: Doc,
  from: ComponentVariant,
  to: ComponentVariant,
): Map<string, string> {
  const origin = (variant: ComponentVariant, id: string) => variant.lineage?.[id] ?? id;
  const old = partsOf(doc, from.componentId);
  const next = partsOf(doc, to.componentId);
  const known = new Map(next.map((n) => [origin(to, n.id), n.id]));
  const related = old.flatMap((n) => {
    const twin = known.get(origin(from, n.id));
    return twin ? [[n.id, twin] as const] : [];
  });
  // Copies know their parts. What was replaced since needs good evidence to count as the same.
  if (related.length > 0) return matchTrees(old, next, new Map(related), 3);
  // Drawn separately and combined later.
  const [a, b] = [old[0], next[0]];
  return matchTrees(old, next, new Map(a && b ? [[a.id, b.id]] : []), 1);
}

/** What a property writes into the overrides of a part. Slots are filled with elements instead. */
export function propertyOverride(
  kind: PartProperty["kind"],
  part: RuneNode,
  value: string | boolean,
): InstanceOverride | null {
  if (kind === "switch") return typeof value === "boolean" ? { hidden: !value } : null;
  if (typeof value !== "string") return null;
  if (kind === "text") return { text: value };
  if (kind === "slot") return null;
  return part.type === "instance" ? { componentId: value } : { assetId: value };
}

/** The value a property has on an instance: its override, or what the component shows. A slot has none. */
export function propertyValue(
  doc: Doc,
  property: PartProperty,
  componentId: string,
  overrides: Overrides | undefined,
): { value: string | boolean | null; changed: boolean; part: RuneNode } | null {
  const part = partsOf(doc, componentId).find((n) => property.parts.includes(n.id));
  if (!part || property.kind === "slot") return null;
  const own = overrides?.[part.id];
  const shown = applyOverride(part, own);
  if (property.kind === "switch") {
    return { value: !shown.hidden, changed: own?.hidden !== undefined, part };
  }
  if (property.kind === "text") {
    const value =
      shown.type === "button" ? shown.props.label : "text" in shown.props ? shown.props.text : "";
    return { value, changed: own?.text !== undefined, part };
  }
  const value =
    shown.type === "instance"
      ? shown.props.componentId
      : "assetId" in shown.props
        ? shown.props.assetId
        : null;
  return { value, changed: (own?.componentId ?? own?.assetId) !== undefined, part };
}

/**
 * The overrides of an instance after it changes variant. A change follows its part; one whose part
 * is missing from the new variant is kept aside, and applies again when the old one comes back.
 */
export function carryOverrides(
  doc: Doc,
  set: ComponentSet,
  fromId: string,
  toId: string,
  overrides: Overrides,
): Overrides {
  const from = variantOf(set, fromId);
  const to = variantOf(set, toId);
  if (!from || !to || fromId === toId) return overrides;
  const out: Overrides = { ...overrides };
  for (const [id, twin] of matchParts(doc, from, to)) {
    const own = overrides[id];
    if (!own || twin === id) {
      // Left at the default here, so an older change in the other variant must not come back.
      if (twin !== id) delete out[twin];
      continue;
    }
    delete out[id];
    out[twin] = own;
  }
  const next = partsOf(doc, toId);
  for (const property of set.properties) {
    if (!isPartProperty(property)) continue;
    const now = propertyValue(doc, property, fromId, overrides);
    if (!now?.changed || now.value === null) continue;
    for (const part of next) {
      if (!property.parts.includes(part.id) || !canBind(property.kind, part)) continue;
      if (property.kind === "swap" && (part.type === "instance") !== (now.part.type === "instance"))
        continue;
      const value = propertyOverride(property.kind, part, now.value);
      if (value) out[part.id] = { ...out[part.id], ...value };
    }
  }
  return out;
}

/**
 * The variant that has what was asked for and otherwise differs least from the present one, or
 * null when no variant has it.
 */
export function pickVariant(
  set: ComponentSet,
  current: ComponentVariant,
  asked: Readonly<Record<string, string>>,
): ComponentVariant | null {
  let best: { variant: ComponentVariant; score: number } | null = null;
  for (const variant of set.variants) {
    if (Object.entries(asked).some(([id, value]) => variant.values[id] !== value)) continue;
    const score = set.properties.filter(
      (p) => p.kind === "choice" && variant.values[p.id] === current.values[p.id],
    ).length;
    if (!best || score > best.score) best = { variant, score };
  }
  return best?.variant ?? null;
}

/** "Button / Primary, Large": how a variant is called wherever it appears on its own. */
export const variantLabel = (set: ComponentSet, variant: ComponentVariant): string =>
  set.properties
    .flatMap((p) => (p.kind === "choice" ? (variant.values[p.id] ?? []) : []))
    .join(", ") || set.name;

export function componentSetIssues(doc: RuneDocument): Issue[] {
  const out: Issue[] = [];
  const claimed = new Set<string>();
  for (const [key, set] of Object.entries(doc.componentSets ?? {})) {
    const add = (code: string, message: string) =>
      out.push({ code, message, path: `componentSets.${key}` });
    if (set.id !== key) add("id-mismatch", `Component set key ${key} ≠ id ${set.id}`);
    const properties = new Set(set.properties.map((p) => p.id));
    if (properties.size !== set.properties.length) add("id-mismatch", "Properties need own ids");
    const choices = set.properties.flatMap((p) => (p.kind === "choice" ? [p] : []));
    for (const choice of choices) {
      if (new Set(choice.options).size !== choice.options.length) {
        add("variant", `"${choice.name}" has the same option twice`);
      }
    }
    for (const { componentId, values } of set.variants) {
      if (claimed.has(componentId)) add("variant", `Component ${componentId} is in two sets`);
      claimed.add(componentId);
      if (!doc.components || !Object.hasOwn(doc.components, componentId)) {
        add("missing-component", `Component ${componentId} does not exist`);
      }
      if (
        Object.keys(values).length !== choices.length ||
        choices.some((c) => !Object.hasOwn(values, c.id) || !c.options.includes(values[c.id] ?? ""))
      ) {
        add("variant", "A variant needs one option of every choice");
      }
    }
  }
  return out;
}
