import { z } from "zod";
import { canTake, flowKind, flowOf, releaseBoxes, spreadTextStyle } from "../editorial/flows.ts";
import {
  type Bindings,
  BindingsSchema,
  type Interactions,
  InteractionsSchema,
} from "../schema/interactions.ts";
import { type ModeChoice, ModeChoiceSchema } from "../schema/modes.ts";
import type { A11y, RuneNode } from "../schema/nodes.ts";
import {
  A11ySchema,
  AnchorSchema,
  canContain,
  DEFAULT_PROPS,
  fillsSlot,
  NODE_TYPES,
  type NodeType,
} from "../schema/nodes.ts";
import { NodeIdSchema } from "../schema/primitives.ts";
import { type NodeRules, NodeRulesSchema } from "../schema/rules.ts";
import {
  type MotionSpec,
  MotionSpecSchema,
  STYLE_KEYS,
  STYLE_TARGETS,
  type StyleKey,
  StylePropsSchema,
  type StyleSet,
  StyleSetSchema,
} from "../schema/style.ts";
import { adjustRuns } from "../text-runs.ts";
import {
  ALL_ACTORS,
  assertEditable,
  assertFlowsEditable,
  assertInstancesFit,
  assertPlace,
  assertValidNode,
  type DocDraft,
  defineOp,
  getNode,
  type OpContext,
  OpError,
  plainCopy,
  subtreeIds,
} from "./core.ts";
import { copyLinks } from "./editorial-ops.ts";
import { copyTreeWords } from "./language-ops.ts";

/** Upper bound on nodes created by a single insert/duplicate. */
export const MAX_SUBTREE_NODES = 2000;

// ── node.insert ───────────────────────────────────────────────────────────────

export interface NodeSpec {
  id?: string;
  type: Exclude<NodeType, "root">;
  name?: string;
  props?: Record<string, unknown>;
  style?: Partial<StyleSet>;
  motion?: MotionSpec;
  a11y?: A11y;
  hidden?: boolean;
  modes?: ModeChoice;
  interactions?: Interactions;
  bind?: Bindings;
  rules?: NodeRules;
  stays?: true;
  fills?: string;
  children?: NodeSpec[];
}

const INSERTABLE_TYPES = NODE_TYPES.filter((t) => t !== "root") as [
  Exclude<NodeType, "root">,
  ...Exclude<NodeType, "root">[],
];

/** A nested description of nodes to create. Props are validated per type when the node is built. */
export const NodeSpecSchema: z.ZodType<NodeSpec> = z.lazy(() =>
  z.strictObject({
    id: NodeIdSchema.optional(),
    type: z.enum(INSERTABLE_TYPES),
    name: z.string().max(120).optional(),
    props: z.record(z.string(), z.unknown()).optional(),
    style: StyleSetSchema.partial().optional(),
    motion: MotionSpecSchema.optional(),
    a11y: A11ySchema.optional(),
    hidden: z.boolean().optional(),
    modes: ModeChoiceSchema.optional(),
    interactions: InteractionsSchema.optional(),
    bind: BindingsSchema.optional(),
    rules: NodeRulesSchema.optional(),
    stays: z.literal(true).optional(),
    fills: NodeIdSchema.optional(),
    children: z.array(NodeSpecSchema).max(500).optional(),
  }),
);

function buildSubtree(
  draft: DocDraft,
  spec: NodeSpec,
  parentId: string,
  parentType: NodeType,
  ctx: OpContext,
  used: Set<string>,
): string {
  if (used.size >= MAX_SUBTREE_NODES) {
    throw new OpError("LIMIT", `Cannot create more than ${MAX_SUBTREE_NODES} nodes at once`);
  }
  if (!canContain(parentType, spec.type) && !fillsSlot(parentType, spec)) {
    throw new OpError("INVALID_TARGET", `A ${spec.type} cannot be placed inside a ${parentType}`);
  }
  const id = spec.id ?? ctx.ids("n");
  if (Object.hasOwn(draft.nodes, id) || used.has(id)) {
    throw new OpError("CONFLICT", `Node id ${id} is already in use`);
  }
  used.add(id);

  const children = (spec.children ?? []).map((child) =>
    buildSubtree(draft, child, id, spec.type, ctx, used),
  );
  const node = {
    id,
    type: spec.type,
    parentId,
    children,
    props: { ...structuredClone(DEFAULT_PROPS[spec.type]), ...structuredClone(spec.props ?? {}) },
    style: { base: {}, ...structuredClone(spec.style ?? {}) },
    ...(spec.name !== undefined && { name: spec.name }),
    ...(spec.hidden && { hidden: true }),
    ...(spec.motion && { motion: structuredClone(spec.motion) }),
    ...(spec.a11y && { a11y: structuredClone(spec.a11y) }),
    ...(spec.modes && { modes: { ...spec.modes } }),
    ...(spec.interactions && { interactions: structuredClone(spec.interactions) }),
    ...(spec.bind && { bind: structuredClone(spec.bind) }),
    ...(spec.rules && { rules: structuredClone(spec.rules) }),
    ...(spec.stays && { stays: true }),
    ...(spec.fills && parentType === "instance" && { fills: spec.fills }),
  } as RuneNode;
  assertValidNode(draft, node);
  draft.nodes[id] = node;
  return id;
}

export const nodeInsert = defineOp({
  type: "node.insert",
  summary: "Create a node (with optional nested children) inside a parent at an index.",
  params: z.strictObject({
    parentId: NodeIdSchema,
    index: z.number().int().min(0).optional(),
    node: NodeSpecSchema,
  }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const parent = getNode(draft, p.parentId);
    assertEditable(draft, parent.id, ctx);
    assertPlace(draft, parent.id, p.node);
    const index = p.index ?? parent.children.length;
    if (index > parent.children.length) {
      throw new OpError("INVALID_TARGET", `Index ${index} is out of range`);
    }
    const id = buildSubtree(draft, p.node, parent.id, parent.type, ctx, new Set());
    parent.children.splice(index, 0, id);
    assertInstancesFit(draft, subtreeIds(draft, id));
  },
});

const treeRoot = (draft: DocDraft, id: string): string => {
  let node = getNode(draft, id);
  while (node.parentId !== null) node = getNode(draft, node.parentId);
  return node.id;
};

// ── node.delete / move / duplicate ────────────────────────────────────────────

export const nodeDelete = defineOp({
  type: "node.delete",
  summary: "Delete a node and everything inside it.",
  params: z.strictObject({ nodeId: NodeIdSchema }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const node = getNode(draft, p.nodeId);
    if (node.type === "root" || node.parentId === null) {
      throw new OpError("INVALID_TARGET", "Page roots are deleted with page.delete");
    }
    assertEditable(draft, node.id, ctx, "subtree");
    const parent = getNode(draft, node.parentId);
    const ids = subtreeIds(draft, node.id);
    assertFlowsEditable(draft, ids, ctx);
    releaseBoxes(draft, ids);
    parent.children.splice(parent.children.indexOf(node.id), 1);
    for (const id of ids) delete draft.nodes[id];
  },
});

export const nodeMove = defineOp({
  type: "node.move",
  summary:
    "Move a node to a new parent and index (index counts positions after the node is removed).",
  params: z.strictObject({
    nodeId: NodeIdSchema,
    parentId: NodeIdSchema,
    index: z.number().int().min(0).optional(),
    /** When it goes into an instance: the slot it fills. Absent: the one it fills already. */
    fills: NodeIdSchema.optional(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const node = getNode(draft, p.nodeId);
    if (node.parentId === null) throw new OpError("INVALID_TARGET", "Page roots cannot be moved");
    const target = getNode(draft, p.parentId);
    if (subtreeIds(draft, node.id).includes(target.id)) {
      throw new OpError("INVALID_TARGET", "A node cannot be moved inside itself");
    }
    const fills = target.type === "instance" ? (p.fills ?? node.fills) : undefined;
    const moving = { type: node.type, fills };
    assertPlace(draft, target.id, moving, node.parentId === target.id ? 0 : 1);
    assertEditable(draft, node.id, ctx, "subtree");
    assertEditable(draft, target.id, ctx);
    const targetRoot = treeRoot(draft, target.id);
    // Boxes in a component cannot be linked.
    if (Object.values(draft.components ?? {}).some((c) => c.rootId === targetRoot)) {
      const ids = subtreeIds(draft, node.id);
      assertFlowsEditable(draft, ids, ctx);
      releaseBoxes(draft, ids);
    }
    if (treeRoot(draft, node.id) !== targetRoot) {
      // Anchors are unique per page: a clashing one is dropped rather than blocking the move.
      const taken = new Set(subtreeIds(draft, targetRoot).map((id) => getNode(draft, id).anchor));
      for (const id of subtreeIds(draft, node.id)) {
        const moved = getNode(draft, id);
        if (moved.anchor !== undefined && taken.has(moved.anchor)) delete moved.anchor;
      }
    }
    const source = getNode(draft, node.parentId);
    source.children.splice(source.children.indexOf(node.id), 1);
    const index = p.index ?? target.children.length;
    if (index > target.children.length) {
      throw new OpError("INVALID_TARGET", `Index ${index} is out of range`);
    }
    target.children.splice(index, 0, node.id);
    node.parentId = target.id;
    if (fills) node.fills = fills;
    else delete node.fills;
    assertInstancesFit(draft, subtreeIds(draft, node.id));
  },
});

export const nodeDuplicate = defineOp({
  type: "node.duplicate",
  summary: "Deep-copy a node and insert the copy right after the original.",
  params: z.strictObject({ nodeId: NodeIdSchema, newId: NodeIdSchema.optional() }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const original = getNode(draft, p.nodeId);
    if (original.parentId === null) {
      throw new OpError("INVALID_TARGET", "Page roots cannot be duplicated");
    }
    const parent = getNode(draft, original.parentId);
    assertEditable(draft, parent.id, ctx);
    assertPlace(draft, parent.id, original);
    if (subtreeIds(draft, original.id).length > MAX_SUBTREE_NODES) {
      throw new OpError("LIMIT", `Cannot duplicate more than ${MAX_SUBTREE_NODES} nodes`);
    }
    const clone = (id: string, parentId: string, newId?: string): string => {
      const copy = plainCopy(getNode(draft, id)) as RuneNode;
      const cloneId = newId ?? ctx.ids("n");
      if (Object.hasOwn(draft.nodes, cloneId)) {
        throw new OpError("CONFLICT", `Node id ${cloneId} is already in use`);
      }
      copy.id = cloneId;
      copy.parentId = parentId;
      delete copy.anchor;
      // A copy made by the AI never inherits a lock it isn't allowed to set.
      if (ctx.actor === "ai") delete copy.locked;
      draft.nodes[cloneId] = copy;
      copy.children = copy.children.map((child) => clone(child, cloneId));
      return cloneId;
    };
    const copyId = clone(original.id, parent.id, p.newId);
    parent.children.splice(parent.children.indexOf(original.id) + 1, 0, copyId);
    copyLinks(draft, original.id, copyId, ctx);
    copyTreeWords(draft, original.id, copyId);
  },
});

// ── property updates ──────────────────────────────────────────────────────────

export const nodeUpdateProps = defineOp({
  type: "node.updateProps",
  summary:
    "Merge new values into a node's type-specific props (text, href, level, assetId…) and/or remove optional props listed in unset.",
  params: z.strictObject({
    nodeId: NodeIdSchema,
    props: z.record(z.string(), z.unknown()).optional(),
    unset: z
      .array(z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,63}$/))
      .max(64)
      .optional(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const node = getNode(draft, p.nodeId);
    assertEditable(draft, node.id, ctx);
    const props = node.props as Record<string, unknown>;
    const formatted =
      "runs" in node.props && node.props.runs && !(p.props && "runs" in p.props)
        ? { text: node.props.text, runs: plainCopy(node.props.runs) }
        : null;
    for (const [key, value] of Object.entries(structuredClone(p.props ?? {}))) {
      // An undefined value means "remove"; never store undefined in the document.
      if (value === undefined) delete props[key];
      else props[key] = value;
    }
    for (const key of p.unset ?? []) delete props[key];
    // Whoever changes only the words keeps the formatting of those that stay.
    if (formatted && props.runs && typeof props.text === "string") {
      const runs = adjustRuns(formatted.text, formatted.runs, props.text);
      if (runs.length > 0) props.runs = runs;
      else delete props.runs;
    }
    // Removing a required prop fails validation here and rolls back the whole transaction.
    assertValidNode(draft, node);
    assertInstancesFit(draft, [node.id]);
    const head = flowOf(draft, node.id)?.boxes[0];
    if (head) {
      const kind = flowKind(getNode(draft, head));
      if (!kind || (head !== node.id && !canTake(node, kind))) {
        throw new OpError("INVALID_TARGET", "Unlink this box first", `nodes.${node.id}`);
      }
    }
  },
});

export const nodeUpdateStyle = defineOp({
  type: "node.updateStyle",
  summary:
    "Set and/or unset style properties of a node for one target: base (all sizes), tablet, mobile, or a state (hover, focus, pressed, disabled).",
  params: z.strictObject({
    nodeId: NodeIdSchema,
    target: z.enum(STYLE_TARGETS),
    set: StylePropsSchema.optional(),
    unset: z.array(z.enum(STYLE_KEYS as [StyleKey, ...StyleKey[]])).optional(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const node = getNode(draft, p.nodeId);
    assertEditable(draft, node.id, ctx);
    assertFlowsEditable(draft, [node.id], ctx);
    const style = node.style;
    style[p.target] ??= {};
    const props = style[p.target] as Record<string, unknown>;
    if (p.set) Object.assign(props, structuredClone(p.set));
    for (const key of p.unset ?? []) delete props[key];
    if (p.target !== "base" && Object.keys(props).length === 0) delete style[p.target];
    spreadTextStyle(draft, node.id, [...Object.keys(p.set ?? {}), ...(p.unset ?? [])]);
    assertValidNode(draft, node);
  },
});

export const nodeUpdateMotion = defineOp({
  type: "node.updateMotion",
  summary: "Replace a node's motion presets (entrance, hover, scroll, loop); null removes them.",
  params: z.strictObject({ nodeId: NodeIdSchema, motion: MotionSpecSchema.nullable() }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const node = getNode(draft, p.nodeId);
    assertEditable(draft, node.id, ctx);
    if (p.motion === null || Object.keys(p.motion).length === 0) delete node.motion;
    else node.motion = structuredClone(p.motion);
    assertValidNode(draft, node);
  },
});

export const nodeUpdateA11y = defineOp({
  type: "node.updateA11y",
  summary: "Merge accessibility metadata (label, alt text, decorative flag) into a node.",
  params: z.strictObject({ nodeId: NodeIdSchema, a11y: A11ySchema }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const node = getNode(draft, p.nodeId);
    assertEditable(draft, node.id, ctx);
    node.a11y = { ...(node.a11y ?? {}), ...p.a11y };
    assertValidNode(draft, node);
  },
});

export const nodeRename = defineOp({
  type: "node.rename",
  summary: "Rename a node in the layer list; null clears the custom name.",
  params: z.strictObject({ nodeId: NodeIdSchema, name: z.string().max(120).nullable() }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const node = getNode(draft, p.nodeId);
    assertEditable(draft, node.id, ctx);
    if (p.name === null || p.name === "") delete node.name;
    else node.name = p.name;
  },
});

export const nodeSetAnchor = defineOp({
  type: "node.setAnchor",
  summary: "Set the in-page link target (HTML id) of a node; null removes it.",
  params: z.strictObject({ nodeId: NodeIdSchema, anchor: AnchorSchema.nullable() }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const node = getNode(draft, p.nodeId);
    assertEditable(draft, node.id, ctx);
    if (p.anchor === null) {
      delete node.anchor;
      return;
    }
    if (node.type === "root") throw new OpError("INVALID_TARGET", "Pages cannot have an anchor");
    for (const id of subtreeIds(draft, treeRoot(draft, node.id))) {
      if (id !== node.id && getNode(draft, id).anchor === p.anchor) {
        throw new OpError("CONFLICT", `Anchor "${p.anchor}" is already used on this page`);
      }
    }
    node.anchor = p.anchor;
  },
});

export const nodeSetHidden = defineOp({
  type: "node.setHidden",
  summary: "Hide or show a node.",
  params: z.strictObject({ nodeId: NodeIdSchema, hidden: z.boolean() }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const node = getNode(draft, p.nodeId);
    assertEditable(draft, node.id, ctx);
    if (p.hidden) node.hidden = true;
    else delete node.hidden;
  },
});

export const nodeSetLocked = defineOp({
  type: "node.setLocked",
  summary: "Lock or unlock a node against AI changes (user only).",
  params: z.strictObject({ nodeId: NodeIdSchema, locked: z.boolean() }),
  actors: ["user", "system"],
  apply(draft, p) {
    const node = getNode(draft, p.nodeId);
    if (p.locked) node.locked = true;
    else delete node.locked;
  },
});

export const nodeSetStays = defineOp({
  type: "node.setStays",
  summary: "Keep an element in its place on the screen while the page scrolls, or let it scroll.",
  params: z.strictObject({ nodeId: NodeIdSchema, stays: z.boolean() }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const node = getNode(draft, p.nodeId);
    assertEditable(draft, node.id, ctx);
    if (node.type === "root") throw new OpError("INVALID_TARGET", "A page itself cannot stay");
    if (p.stays) node.stays = true;
    else delete node.stays;
  },
});

export const nodeSetRules = defineOp({
  type: "node.setRules",
  summary:
    "Set what an element may become (type size range, most lines, colours); null removes it.",
  params: z.strictObject({ nodeId: NodeIdSchema, rules: NodeRulesSchema.nullable() }),
  // Only a person decides the rules; nothing else may loosen or remove them.
  actors: ["user"],
  apply(draft, p) {
    const node = getNode(draft, p.nodeId);
    const { note: _note, ...limits } = p.rules ?? {};
    if (Object.values(limits).every((v) => v === undefined)) delete node.rules;
    else node.rules = structuredClone(p.rules as NodeRules);
    assertValidNode(draft, node);
  },
});

export const NODE_OPS = [
  nodeInsert,
  nodeDelete,
  nodeMove,
  nodeDuplicate,
  nodeUpdateProps,
  nodeUpdateStyle,
  nodeUpdateMotion,
  nodeUpdateA11y,
  nodeRename,
  nodeSetAnchor,
  nodeSetHidden,
  nodeSetLocked,
  nodeSetStays,
  nodeSetRules,
] as const;
