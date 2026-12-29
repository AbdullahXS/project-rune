import { z } from "zod";
import {
  ComponentPropertyIdSchema,
  type ComponentSet,
  ComponentSetIdSchema,
  type ComponentVariant,
  ComponentVariantSchema,
} from "../schema/component-sets.ts";
import type { RuneDocument } from "../schema/document.ts";
import type { InstanceOverride, RuneNode } from "../schema/nodes.ts";
import { ComponentIdSchema, NodeIdSchema } from "../schema/primitives.ts";
import {
  canBind,
  carryOverrides,
  isPartProperty,
  matchParts,
  partsOf,
  pickVariant,
  propertyOverride,
  setOf,
  variantLabel,
  variantOf,
} from "../variants.ts";
import { cloneSubtree } from "./clone.ts";
import {
  ALL_ACTORS,
  asDoc,
  assertEditable,
  assertInstancesFit,
  assertValidNode,
  type DocDraft,
  defineOp,
  getNode,
  OpError,
  plainCopy,
} from "./core.ts";
import { copyWords } from "./language-ops.ts";

const Name = z.string().min(1).max(60);

function getSet(draft: DocDraft, id: string): ComponentSet {
  const set =
    draft.componentSets && Object.hasOwn(draft.componentSets, id)
      ? draft.componentSets[id]
      : undefined;
  if (!set) throw new OpError("NOT_FOUND", `Component set ${id} does not exist`);
  return set as ComponentSet;
}

function getProperty(set: ComponentSet, id: string) {
  const property = set.properties.find((p) => p.id === id);
  if (!property) throw new OpError("NOT_FOUND", `Property ${id} does not exist`);
  return property;
}

function getVariant(draft: DocDraft, componentId: string) {
  const set = setOf(asDoc(draft), componentId);
  const variant = set && variantOf(set, componentId);
  if (!set || !variant) throw new OpError("INVALID_TARGET", "This component has no variants");
  return { set, variant };
}

function dropSet(draft: DocDraft, id: string): void {
  delete draft.componentSets?.[id];
  if (draft.componentSets && Object.keys(draft.componentSets).length === 0) {
    delete draft.componentSets;
  }
}

/** The component stops being a variant. A set without variants goes. */
export function leaveSet(draft: DocDraft, componentId: string): void {
  const set = setOf(asDoc(draft), componentId);
  if (!set) return;
  set.variants.splice(
    set.variants.findIndex((v) => v.componentId === componentId),
    1,
  );
  if (set.variants.length === 0) dropSet(draft, set.id);
}

/** Every option is kept only while the choice lists it, so an unknown one is added to the list. */
function addOptions(set: ComponentSet, values: Readonly<Record<string, string>>): void {
  for (const [id, value] of Object.entries(values)) {
    const property = getProperty(set, id);
    if (property.kind !== "choice") {
      throw new OpError("INVALID_TARGET", `"${property.name}" does not choose a variant`);
    }
    if (property.options.includes(value)) continue;
    if (property.options.length >= 50) throw new OpError("LIMIT", "A choice can have 50 options");
    property.options.push(value);
  }
}

const freeName = (taken: readonly string[], wanted: string): string => {
  const base = wanted.slice(0, 54);
  let name = base;
  for (let i = 2; taken.includes(name); i++) name = `${base} ${i}`;
  return name;
};

export const componentSetCreate = defineOp({
  type: "componentSet.create",
  summary:
    "Make a component the first variant of a set, or combine several components as variants of one. Several get a choice named Variant with an option for each.",
  params: z.strictObject({
    setId: ComponentSetIdSchema.optional(),
    name: z.string().min(1).max(120).optional(),
    componentIds: z.array(ComponentIdSchema).min(1).max(200),
    propertyId: ComponentPropertyIdSchema.optional(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const id = p.setId ?? ctx.ids("t");
    if (draft.componentSets && Object.hasOwn(draft.componentSets, id)) {
      throw new OpError("CONFLICT", `Component set ${id} already exists`);
    }
    if (new Set(p.componentIds).size !== p.componentIds.length) {
      throw new OpError("INVALID_PARAMS", "Name every component once");
    }
    const components = p.componentIds.map((componentId) => {
      const component =
        draft.components && Object.hasOwn(draft.components, componentId)
          ? draft.components[componentId]
          : undefined;
      if (!component) throw new OpError("NOT_FOUND", `Component ${componentId} does not exist`);
      if (setOf(asDoc(draft), componentId)) {
        throw new OpError("CONFLICT", `"${component.name}" already has variants`);
      }
      return component;
    });
    const sections = components.map((c) => getNode(draft, c.rootId).type === "section");
    if (new Set(sections).size > 1) {
      throw new OpError("INVALID_TARGET", "Sections and smaller parts cannot be one component");
    }
    const variants: ComponentVariant[] = components.map((c) => ({
      componentId: c.id,
      values: {},
    }));
    const properties: ComponentSet["properties"] = [];
    if (components.length > 1) {
      const propertyId = p.propertyId ?? ctx.ids("q");
      const options: string[] = [];
      components.forEach((c, i) => {
        const option = freeName(options, c.name);
        options.push(option);
        (variants[i] as ComponentVariant).values[propertyId] = option;
      });
      if (options.length > 50) throw new OpError("LIMIT", "A choice can have 50 options");
      properties.push({ kind: "choice", id: propertyId, name: "Variant", options });
    }
    draft.componentSets ??= {};
    draft.componentSets[id] = {
      id,
      name: p.name ?? (components[0]?.name as string),
      properties,
      variants,
    };
  },
});

export const componentSetInclude = defineOp({
  type: "componentSet.include",
  summary:
    "Make an existing component a variant of a set. Without values its name becomes a new option of the first choice.",
  params: z.strictObject({
    setId: ComponentSetIdSchema,
    componentId: ComponentIdSchema,
    values: ComponentVariantSchema.shape.values.optional(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const set = getSet(draft, p.setId);
    const component =
      draft.components && Object.hasOwn(draft.components, p.componentId)
        ? draft.components[p.componentId]
        : undefined;
    if (!component) throw new OpError("NOT_FOUND", `Component ${p.componentId} does not exist`);
    if (setOf(asDoc(draft), p.componentId)) {
      throw new OpError("CONFLICT", `"${component.name}" already has variants`);
    }
    if (set.variants.length >= 200) throw new OpError("LIMIT", "A set can have 200 variants");
    const section = (id: string) =>
      getNode(draft, draft.components?.[id]?.rootId as string).type === "section";
    if (set.variants.some((v) => section(v.componentId) !== section(p.componentId))) {
      throw new OpError("INVALID_TARGET", "Sections and smaller parts cannot be one component");
    }
    const values: Record<string, string> = {};
    let choice = set.properties.find((q) => q.kind === "choice");
    if (!choice) {
      if (set.properties.length >= 30) throw new OpError("LIMIT", "A set can have 30 properties");
      choice = { kind: "choice", id: ctx.ids("q"), name: "Variant", options: ["Default"] };
      set.properties.unshift(choice);
      for (const v of set.variants) v.values[choice.id] = "Default";
    }
    for (const property of set.properties) {
      if (property.kind !== "choice") continue;
      values[property.id] =
        property.id === choice.id
          ? freeName(property.options, component.name)
          : (property.options[0] as string);
    }
    Object.assign(values, p.values);
    addOptions(set, values);
    const doc = asDoc(draft);
    const made: ComponentVariant = { componentId: p.componentId, values };
    set.variants.push(made);
    const home = set.variants[0] as ComponentVariant;
    // What is set on the first variant is set on the same parts here.
    const twins = matchParts(doc, home, made);
    for (const property of set.properties) {
      if (!isPartProperty(property)) continue;
      for (const id of [...property.parts]) {
        const twin = twins.get(id);
        if (!twin || !canBind(property.kind, getNode(draft, twin) as RuneNode)) continue;
        if (!property.parts.includes(twin) && property.parts.length < 1000) {
          property.parts.push(twin);
        }
      }
    }
  },
});

export const componentSetRename = defineOp({
  type: "componentSet.rename",
  summary: "Rename a set of variants.",
  params: z.strictObject({ setId: ComponentSetIdSchema, name: z.string().min(1).max(120) }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    getSet(draft, p.setId).name = p.name;
  },
});

export const componentSetSeparate = defineOp({
  type: "componentSet.separate",
  summary:
    "Take a component out of its set, or with no component take the whole set apart. The components and their instances stay.",
  params: z.strictObject({
    setId: ComponentSetIdSchema,
    componentId: ComponentIdSchema.optional(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    const set = getSet(draft, p.setId);
    if (p.componentId === undefined) return dropSet(draft, set.id);
    if (!variantOf(set, p.componentId)) {
      throw new OpError("NOT_FOUND", `Component ${p.componentId} is not in this set`);
    }
    leaveSet(draft, p.componentId);
  },
});

export const componentSetAddVariant = defineOp({
  type: "componentSet.addVariant",
  summary:
    "Copy a variant as a new one with other options. Options that do not exist yet are added.",
  params: z.strictObject({
    fromId: ComponentIdSchema,
    componentId: ComponentIdSchema.optional(),
    values: ComponentVariantSchema.shape.values.optional(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const { set, variant } = getVariant(draft, p.fromId);
    const id = p.componentId ?? ctx.ids("c");
    if (draft.components && Object.hasOwn(draft.components, id)) {
      throw new OpError("CONFLICT", `Component ${id} already exists`);
    }
    if (Object.keys(draft.components ?? {}).length >= 500) {
      throw new OpError("LIMIT", "A project can have 500 components");
    }
    if (set.variants.length >= 200) throw new OpError("LIMIT", "A set can have 200 variants");
    addOptions(set, p.values ?? {});
    const source = draft.components?.[p.fromId];
    const lineage: Record<string, string> = {};
    const twins = new Map<string, string>();
    const rootId = cloneSubtree(draft, source?.rootId as string, null, ctx, {
      edit(copy, originalId) {
        lineage[copy.id] = variant.lineage?.[originalId] ?? originalId;
        twins.set(originalId, copy.id);
      },
    });
    copyWords(draft, twins);
    const made: ComponentVariant = {
      componentId: id,
      values: { ...plainCopy(variant.values), ...p.values },
      lineage,
    };
    set.variants.push(made);
    for (const property of set.properties) {
      if (!isPartProperty(property)) continue;
      const more = property.parts.flatMap((part) => twins.get(part) ?? []);
      if (property.parts.length + more.length > 1000) {
        throw new OpError("LIMIT", `"${property.name}" controls too many parts`);
      }
      property.parts.push(...more);
    }
    draft.components ??= {};
    draft.components[id] = {
      id,
      name: `${set.name} / ${variantLabel(set, made)}`.slice(0, 120),
      rootId,
    };
  },
});

export const componentSetSetVariant = defineOp({
  type: "componentSet.setVariant",
  summary: "Say which options a variant stands for. Options that do not exist yet are added.",
  params: z.strictObject({
    componentId: ComponentIdSchema,
    values: ComponentVariantSchema.shape.values,
  }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    const { set, variant } = getVariant(draft, p.componentId);
    addOptions(set, p.values);
    Object.assign(variant.values, p.values);
  },
});

export const componentSetAddProperty = defineOp({
  type: "componentSet.addProperty",
  summary:
    "Add a property that instances can set: a choice between variants, or a switch, text, swap or slot (a frame that instances fill) bound to parts of the component.",
  params: z.strictObject({
    setId: ComponentSetIdSchema,
    propertyId: ComponentPropertyIdSchema.optional(),
    name: Name,
    kind: z.enum(["choice", "switch", "text", "swap", "slot"]),
    /** Choices only. Every variant so far gets the first one. */
    options: z.array(Name).min(1).max(50).optional(),
    /** The elements the others control. */
    parts: z.array(NodeIdSchema).max(1000).optional(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const set = getSet(draft, p.setId);
    const id = p.propertyId ?? ctx.ids("q");
    if (set.properties.some((q) => q.id === id)) throw new OpError("CONFLICT", `${id} exists`);
    if (set.properties.length >= 30) throw new OpError("LIMIT", "A set can have 30 properties");
    if (p.kind === "choice") {
      const options = p.options ?? ["Default"];
      if (new Set(options).size !== options.length) {
        throw new OpError("INVALID_PARAMS", "Every option needs its own name");
      }
      set.properties.push({ kind: "choice", id, name: p.name, options: [...options] });
      for (const variant of set.variants) variant.values[id] = options[0] as string;
      return;
    }
    set.properties.push({ kind: p.kind, id, name: p.name, parts: [] });
    for (const part of p.parts ?? []) bind(draft, set, id, part);
  },
});

/** Binds a part and the same part in the set's other variants. */
function bind(draft: DocDraft, set: ComponentSet, propertyId: string, nodeId: string): void {
  const property = getProperty(set, propertyId);
  if (!isPartProperty(property)) {
    throw new OpError("INVALID_TARGET", `"${property.name}" chooses between variants`);
  }
  const node = getNode(draft, nodeId) as RuneNode;
  if (!canBind(property.kind, node)) {
    throw new OpError("INVALID_TARGET", `"${property.name}" cannot control a ${node.type}`);
  }
  const doc = asDoc(draft);
  const home = set.variants.find((v) =>
    partsOf(doc, v.componentId).some((part) => part.id === nodeId),
  );
  if (!home) throw new OpError("INVALID_TARGET", "The element is not part of this component");
  for (const id of [nodeId, ...twinsOf(doc, set, home, nodeId)]) {
    if (property.parts.includes(id) || !canBind(property.kind, getNode(draft, id) as RuneNode)) {
      continue;
    }
    if (property.parts.length >= 1000) {
      throw new OpError("LIMIT", `"${property.name}" controls too many parts`);
    }
    property.parts.push(id);
  }
}

/** The same part in the other variants. */
const twinsOf = (doc: RuneDocument, set: ComponentSet, home: ComponentVariant, id: string) =>
  set.variants.flatMap((v) => (v === home ? [] : (matchParts(doc, home, v).get(id) ?? [])));

export const componentSetUpdateProperty = defineOp({
  type: "componentSet.updateProperty",
  summary:
    "Rename a property, rename one of its options, remove an option no variant has, or bind and unbind parts.",
  params: z.strictObject({
    setId: ComponentSetIdSchema,
    propertyId: ComponentPropertyIdSchema,
    name: Name.optional(),
    renameOption: z.strictObject({ from: Name, to: Name }).optional(),
    removeOption: Name.optional(),
    bind: z.array(NodeIdSchema).max(1000).optional(),
    unbind: z.array(NodeIdSchema).max(1000).optional(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    const set = getSet(draft, p.setId);
    const property = getProperty(set, p.propertyId);
    if (p.name !== undefined) property.name = p.name;
    if (p.renameOption || p.removeOption !== undefined) {
      if (property.kind !== "choice") throw new OpError("INVALID_TARGET", "It has no options");
      if (p.renameOption) {
        const { from, to } = p.renameOption;
        const at = property.options.indexOf(from);
        if (at < 0) throw new OpError("NOT_FOUND", `There is no option "${from}"`);
        if (from !== to && property.options.includes(to)) {
          throw new OpError("CONFLICT", `There already is an option "${to}"`);
        }
        property.options[at] = to;
        for (const v of set.variants) {
          if (v.values[property.id] === from) v.values[property.id] = to;
        }
      }
      if (p.removeOption !== undefined) {
        const at = property.options.indexOf(p.removeOption);
        if (at < 0) throw new OpError("NOT_FOUND", `There is no option "${p.removeOption}"`);
        if (set.variants.some((v) => v.values[property.id] === p.removeOption)) {
          throw new OpError("IN_USE", `A variant is "${p.removeOption}"`);
        }
        property.options.splice(at, 1);
      }
    }
    for (const id of p.bind ?? []) bind(draft, set, property.id, id);
    if (p.unbind && isPartProperty(property)) {
      const doc = asDoc(draft);
      const gone = new Set(
        p.unbind.flatMap((id) => {
          const home = set.variants.find((v) =>
            partsOf(doc, v.componentId).some((part) => part.id === id),
          );
          return home ? [id, ...twinsOf(doc, set, home, id)] : [id];
        }),
      );
      property.parts = property.parts.filter((id) => !gone.has(id));
    }
  },
});

export const componentSetRemoveProperty = defineOp({
  type: "componentSet.removeProperty",
  summary: "Remove a property. Variants stay; instances keep what they show.",
  params: z.strictObject({
    setId: ComponentSetIdSchema,
    propertyId: ComponentPropertyIdSchema,
  }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    const set = getSet(draft, p.setId);
    const property = getProperty(set, p.propertyId);
    set.properties.splice(set.properties.indexOf(property), 1);
    for (const variant of set.variants) delete variant.values[p.propertyId];
  },
});

function getInstance(draft: DocDraft, id: string) {
  const node = getNode(draft, id) as RuneNode;
  if (node.type !== "instance") {
    throw new OpError("INVALID_TARGET", "Only component instances have properties");
  }
  return node;
}

export const instanceChoose = defineOp({
  type: "instance.choose",
  summary:
    "Show the variant of an instance that has these options, by property id. What was changed on the instance stays wherever the variant has the same part.",
  params: z.strictObject({
    nodeId: NodeIdSchema,
    values: ComponentVariantSchema.shape.values,
  }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const node = getInstance(draft, p.nodeId);
    assertEditable(draft, node.id, ctx);
    const { set, variant } = getVariant(draft, node.props.componentId);
    const next = pickVariant(set, variant, p.values);
    if (!next) throw new OpError("NOT_FOUND", "No variant has these options");
    if (next.componentId === variant.componentId) return;
    const overrides = plainCopy(node.props.overrides ?? {});
    const carried = carryOverrides(
      asDoc(draft),
      set,
      variant.componentId,
      next.componentId,
      overrides,
    );
    if (node.children.length > 0) {
      const doc = asDoc(draft);
      const twins = matchParts(doc, variant, next);
      // As with changes: what has no slot in this variant is kept aside for the old one.
      for (const id of node.children) {
        const child = getNode(draft, id);
        child.fills = twins.get(child.fills ?? "") ?? child.fills;
      }
    }
    node.props.componentId = next.componentId;
    if (Object.keys(carried).length > 0) node.props.overrides = carried;
    else delete node.props.overrides;
    assertValidNode(draft, node);
    assertInstancesFit(draft, [node.id]);
  },
});

export const instanceSetProperty = defineOp({
  type: "instance.setProperty",
  summary:
    "Set a switch (true or false), text or swap (a component or asset id) of an instance; null goes back to what the component shows.",
  params: z.strictObject({
    nodeId: NodeIdSchema,
    propertyId: ComponentPropertyIdSchema,
    value: z.union([z.string().max(10000), z.boolean(), z.null()]),
  }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const node = getInstance(draft, p.nodeId);
    assertEditable(draft, node.id, ctx);
    const { set } = getVariant(draft, node.props.componentId);
    const property = getProperty(set, p.propertyId);
    if (!isPartProperty(property)) {
      throw new OpError("INVALID_TARGET", `"${property.name}" is set with instance.choose`);
    }
    if (property.kind === "slot") {
      throw new OpError("INVALID_TARGET", `"${property.name}" is filled with elements`);
    }
    const doc = asDoc(draft);
    const parts = partsOf(doc, node.props.componentId).filter((n) => property.parts.includes(n.id));
    if (parts.length === 0) {
      throw new OpError("NOT_FOUND", `This variant has nothing for "${property.name}"`);
    }
    const all: Record<string, InstanceOverride> = plainCopy(node.props.overrides ?? {});
    for (const part of parts) {
      const own: InstanceOverride = { ...all[part.id] };
      if (property.kind === "switch") delete own.hidden;
      else if (property.kind === "text") delete own.text;
      else {
        const shown = own.componentId;
        delete own.assetId;
        delete own.componentId;
        // Changes made inside the part follow it from one variant to another.
        if (part.type === "instance") {
          const before = shown ?? part.props.componentId;
          const after = typeof p.value === "string" ? p.value : part.props.componentId;
          const inner = { ...part.props.overrides, ...own.parts };
          const swapSet = setOf(doc, before);
          if (swapSet && variantOf(swapSet, after)) {
            const carried = carryOverrides(doc, swapSet, before, after, inner);
            const mine = Object.entries(carried).filter(
              ([id]) => !Object.hasOwn(part.props.overrides ?? {}, id),
            );
            if (mine.length > 0) own.parts = Object.fromEntries(mine);
            else delete own.parts;
          }
        }
      }
      if (p.value !== null) {
        const value = propertyOverride(property.kind, part, p.value);
        if (!value) throw new OpError("INVALID_PARAMS", `"${property.name}" needs another value`);
        const same =
          (value.hidden !== undefined && value.hidden === (part.hidden ?? false)) ||
          (value.componentId !== undefined &&
            part.type === "instance" &&
            value.componentId === part.props.componentId);
        if (!same) Object.assign(own, value);
      }
      if (Object.keys(own).length > 0) all[part.id] = own;
      else delete all[part.id];
    }
    if (Object.keys(all).length > 0) node.props.overrides = all;
    else delete node.props.overrides;
    assertValidNode(draft, node);
    assertInstancesFit(draft, [node.id]);
  },
});

export const COMPONENT_SET_OPS = [
  componentSetCreate,
  componentSetRename,
  componentSetSeparate,
  componentSetInclude,
  componentSetAddVariant,
  componentSetSetVariant,
  componentSetAddProperty,
  componentSetUpdateProperty,
  componentSetRemoveProperty,
  instanceChoose,
  instanceSetProperty,
] as const;
