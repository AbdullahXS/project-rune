import { z } from "zod";
import { applyOverride, instanceComponents, PLACEMENT_KEYS } from "../components.ts";
import { releaseBoxes } from "../editorial/flows.ts";
import { ComponentIdSchema, NodeIdSchema } from "../schema/primitives.ts";
import { STYLE_TARGETS, type StyleSet } from "../schema/style.ts";
import { cloneSubtree } from "./clone.ts";
import { leaveSet } from "./component-set-ops.ts";
import {
  ALL_ACTORS,
  assertEditable,
  assertInstancesFit,
  assertValidNode,
  type DocDraft,
  defineOp,
  getNode,
  OpError,
  plainCopy,
  subtreeIds,
} from "./core.ts";

const NameSchema = z.string().min(1).max(120);

const getComponent = (draft: DocDraft, id: string) => {
  const component =
    draft.components && Object.hasOwn(draft.components, id) ? draft.components[id] : undefined;
  if (!component) throw new OpError("NOT_FOUND", `Component ${id} does not exist`);
  return component;
};

/** Move placement styles from one style set to another. */
function transferPlacement(from: StyleSet, to: StyleSet) {
  for (const target of STYLE_TARGETS) {
    const source = from[target] as Record<string, unknown> | undefined;
    if (!source) continue;
    for (const key of PLACEMENT_KEYS) {
      if (source[key] === undefined) continue;
      to[target] ??= {};
      (to[target] as Record<string, unknown>)[key] = plainCopy(source[key]);
      delete source[key];
    }
    if (target !== "base" && Object.keys(source).length === 0) delete from[target];
  }
}

export const componentCreate = defineOp({
  type: "component.create",
  summary: "Turn a node into a reusable component and leave an instance of it in place.",
  params: z.strictObject({
    nodeId: NodeIdSchema,
    name: NameSchema,
    componentId: ComponentIdSchema.optional(),
    instanceId: NodeIdSchema.optional(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const node = getNode(draft, p.nodeId);
    if (node.parentId === null) {
      throw new OpError("INVALID_TARGET", "Page and component roots cannot become components");
    }
    if (node.type === "instance") {
      throw new OpError("INVALID_TARGET", "This is already an instance of a component");
    }
    assertEditable(draft, node.id, ctx, "subtree");
    releaseBoxes(draft, subtreeIds(draft, node.id));
    const componentId = p.componentId ?? ctx.ids("c");
    const instanceId = p.instanceId ?? ctx.ids("n");
    draft.components ??= {};
    if (Object.hasOwn(draft.components, componentId)) {
      throw new OpError("CONFLICT", `Component ${componentId} already exists`);
    }
    if (Object.keys(draft.components).length >= 500) {
      throw new OpError("LIMIT", "A project can have 500 components");
    }
    if (Object.hasOwn(draft.nodes, instanceId)) {
      throw new OpError("CONFLICT", `Node id ${instanceId} is already in use`);
    }
    const parent = getNode(draft, node.parentId);
    const style: StyleSet = { base: {} };
    transferPlacement(node.style as StyleSet, style);
    parent.children[parent.children.indexOf(node.id)] = instanceId;
    draft.nodes[instanceId] = {
      id: instanceId,
      type: "instance",
      parentId: parent.id,
      children: [],
      props: { componentId },
      style: structuredClone(style),
    };
    node.parentId = null;
    draft.components[componentId] = { id: componentId, name: p.name, rootId: node.id };
    assertInstancesFit(draft, [instanceId, ...subtreeIds(draft, node.id)]);
  },
});

export const componentRename = defineOp({
  type: "component.rename",
  summary: "Rename a component.",
  params: z.strictObject({ componentId: ComponentIdSchema, name: NameSchema }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    getComponent(draft, p.componentId).name = p.name;
  },
});

export const componentDelete = defineOp({
  type: "component.delete",
  summary: "Delete a component that has no instances left.",
  params: z.strictObject({ componentId: ComponentIdSchema }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const component = getComponent(draft, p.componentId);
    const uses = Object.values(draft.nodes).filter(
      (n) => n.type === "instance" && instanceComponents(n).includes(component.id),
    ).length;
    if (uses > 0) throw new OpError("IN_USE", `"${component.name}" is used ${uses} time(s)`);
    assertEditable(draft, component.rootId, ctx, "subtree");
    for (const id of subtreeIds(draft, component.rootId)) delete draft.nodes[id];
    delete draft.components?.[component.id];
    leaveSet(draft, component.id);
    if (draft.components && Object.keys(draft.components).length === 0) delete draft.components;
  },
});

export const componentDetach = defineOp({
  type: "component.detach",
  summary: "Replace an instance with an independent copy of its component, keeping its overrides.",
  params: z.strictObject({ instanceId: NodeIdSchema, newId: NodeIdSchema.optional() }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const instance = getNode(draft, p.instanceId);
    if (instance.type !== "instance") {
      throw new OpError("INVALID_TARGET", "Only component instances can be detached");
    }
    if (instance.parentId === null) {
      throw new OpError("INVALID_TARGET", "A component root cannot be detached");
    }
    assertEditable(draft, instance.id, ctx);
    const component = getComponent(draft, instance.props.componentId);
    const overrides = plainCopy(instance.props.overrides ?? {});
    const parent = getNode(draft, instance.parentId);
    const copyId = cloneSubtree(draft, component.rootId, parent.id, ctx, {
      rootId: p.newId,
      edit(copy, originalId) {
        const next = applyOverride(copy, overrides[originalId]);
        copy.props = next.props;
        if (next.hidden) copy.hidden = true;
        else delete copy.hidden;
      },
    });
    const copy = getNode(draft, copyId);
    transferPlacement(instance.style as StyleSet, copy.style as StyleSet);
    if (instance.name) copy.name = instance.name;
    if (instance.hidden) copy.hidden = true;
    parent.children[parent.children.indexOf(instance.id)] = copyId;
    delete draft.nodes[instance.id];
    for (const id of subtreeIds(draft, copyId)) assertValidNode(draft, getNode(draft, id));
  },
});

export const COMPONENT_OPS = [
  componentCreate,
  componentRename,
  componentDelete,
  componentDetach,
] as const;
