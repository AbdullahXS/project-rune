import { z } from "zod";
import { actionsOf, mapRules, variableKind, variablesOf } from "../interactions.ts";
import type { RuneDocument } from "../schema/document.ts";
import {
  type Action,
  BindingsSchema,
  InteractionsSchema,
  OverlaySchema,
  VariableIdSchema,
  VariableSchema,
} from "../schema/interactions.ts";
import type { RuneNode } from "../schema/nodes.ts";
import { NodeIdSchema, PageIdSchema, TOKEN_GROUPS } from "../schema/primitives.ts";
import {
  ALL_ACTORS,
  asDoc,
  assertEditable,
  assertValidNode,
  type DocDraft,
  defineOp,
  getNode,
  OpError,
  plainCopy,
} from "./core.ts";
import { variesElsewhere } from "./mode-ops.ts";

/** Takes the actions for which `gone` holds off a node; a rule left with nothing goes too. */
function dropActions(node: RuneNode, gone: (action: Action) => boolean): void {
  if (!node.interactions || !actionsOf(node).some(gone)) return;
  const left = mapRules(plainCopy(node.interactions), (rules) =>
    rules.flatMap((rule) => {
      const actions = rule.actions.filter((a) => !gone(a));
      return actions.length > 0 || rule.actions.length === 0 ? [{ ...rule, actions }] : [];
    }),
  );
  if (left) node.interactions = left;
  else delete node.interactions;
}

export function dropFromAll(draft: DocDraft, gone: (action: Action) => boolean): void {
  for (const node of Object.values(draft.nodes)) dropActions(node as RuneNode, gone);
}

/** Nothing can open this page as an overlay any more. */
export const dropOverlay = (draft: DocDraft, pageId: string): void =>
  dropFromAll(draft, (a) => (a.do === "open" || a.do === "swap") && a.pageId === pageId);

/**
 * For nodes brought back from an earlier version: brings the variables and mode groups they need,
 * and lets go of what cannot come back with them, such as an overlay that is gone.
 */
export function bringVariables(
  draft: DocDraft,
  from: RuneDocument,
  nodes: readonly RuneNode[],
): void {
  for (const { id } of nodes) {
    const node = getNode(draft, id) as RuneNode;
    for (const key of variablesOf(node)) {
      const then = from.variables?.[key];
      if (!then || draft.variables?.[key]) continue;
      draft.variables ??= {};
      draft.variables[key] = plainCopy(then);
    }
    const wanted = new Set([
      ...Object.keys(node.modes ?? {}),
      ...actionsOf(node).flatMap((a) => (a.do === "mode" ? a.groupId : [])),
    ]);
    for (const groupId of wanted) {
      const then = from.modeGroups?.[groupId];
      if (!then || draft.modeGroups?.[groupId]) continue;
      const group = plainCopy(then);
      for (const mode of group.modes) {
        for (const name of TOKEN_GROUPS) {
          const values = mode.values[name] as Record<string, unknown> | undefined;
          for (const key of Object.keys(values ?? {})) {
            const value = values?.[key];
            const font = name === "font" ? value : (value as { font?: string }).font;
            if (
              !Object.hasOwn(draft.dna[name], key) ||
              variesElsewhere(asDoc(draft), groupId, name, key) ||
              (typeof font === "string" && !Object.hasOwn(draft.dna.font, font))
            ) {
              delete values?.[key];
            }
          }
        }
      }
      draft.modeGroups ??= {};
      draft.modeGroups[groupId] = group;
    }
    const known = (groupId: string, modeId: string) =>
      draft.modeGroups?.[groupId]?.modes.some((m) => m.id === modeId) ?? false;
    for (const [groupId, modeId] of Object.entries(node.modes ?? {})) {
      if (!known(groupId, modeId)) delete node.modes?.[groupId];
    }
    if (node.modes && Object.keys(node.modes).length === 0) delete node.modes;
    dropActions(
      node,
      (a) =>
        ((a.do === "open" || a.do === "swap") && !draft.pages[a.pageId]?.overlay) ||
        (a.do === "mode" && !known(a.groupId, a.modeId)),
    );
  }
}

export const nodeSetInteractions = defineOp({
  type: "node.setInteractions",
  summary:
    "Set what happens when an element is clicked, when the pointer comes over it, or some time after its screen appears: rules with an optional condition on variables, and actions (go to a link, open, swap or close an overlay, set a variable, change a mode); null removes them.",
  params: z.strictObject({ nodeId: NodeIdSchema, interactions: InteractionsSchema.nullable() }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const node = getNode(draft, p.nodeId);
    assertEditable(draft, node.id, ctx);
    const next = p.interactions && mapRules(p.interactions, (rules) => rules);
    if (next) node.interactions = structuredClone(next);
    else delete node.interactions;
    assertValidNode(draft, node);
  },
});

export const nodeSetBindings = defineOp({
  type: "node.setBindings",
  summary:
    "Make an element follow variables: shown only while a condition holds, or showing a variable as its text; null removes both.",
  params: z.strictObject({ nodeId: NodeIdSchema, bind: BindingsSchema.nullable() }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const node = getNode(draft, p.nodeId);
    assertEditable(draft, node.id, ctx);
    if (p.bind && (p.bind.shown || p.bind.text)) node.bind = structuredClone(p.bind);
    else delete node.bind;
    assertValidNode(draft, node);
  },
});

export const pageSetOverlay = defineOp({
  type: "page.setOverlay",
  summary:
    "Make a page an overlay that opens on top of other pages, with its position, backdrop and ways to close; null makes it an ordinary page again and removes what opened it.",
  params: z.strictObject({ pageId: PageIdSchema, overlay: OverlaySchema.nullable() }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    const page = Object.hasOwn(draft.pages, p.pageId) ? draft.pages[p.pageId] : undefined;
    if (!page) throw new OpError("NOT_FOUND", `Page ${p.pageId} does not exist`);
    if (p.overlay === null) {
      delete page.overlay;
      dropOverlay(draft, page.id);
      return;
    }
    if (!page.overlay) {
      if (page.slug === "")
        throw new OpError("INVALID_TARGET", "The home page cannot be an overlay");
      if (page.role) throw new OpError("INVALID_TARGET", "A parent page cannot be an overlay");
      if (Object.values(draft.pages).every((o) => o.id === page.id || o.overlay || o.role)) {
        throw new OpError("INVALID_TARGET", "One page has to stay an ordinary page");
      }
    }
    const color = p.overlay.backdrop?.color;
    if (typeof color === "object" && !Object.hasOwn(draft.dna.color, color.token.slice(6))) {
      throw new OpError("NOT_FOUND", `Token "${color.token}" does not exist`);
    }
    page.overlay = structuredClone(p.overlay);
  },
});

const getVariable = (draft: DocDraft, id: string) => {
  const variable =
    draft.variables && Object.hasOwn(draft.variables, id) ? draft.variables[id] : undefined;
  if (!variable) throw new OpError("NOT_FOUND", `Variable ${id} does not exist`);
  return variable;
};

export const variableAdd = defineOp({
  type: "variable.add",
  summary: "Add a variable (text, number or on/off) with its first value.",
  params: VariableSchema.partial({ id: true }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const id = p.id ?? ctx.ids("y");
    draft.variables ??= {};
    if (Object.hasOwn(draft.variables, id)) {
      throw new OpError("CONFLICT", `Variable ${id} already exists`);
    }
    if (Object.keys(draft.variables).length >= 200) {
      throw new OpError("LIMIT", "A project can have 200 variables");
    }
    draft.variables[id] = { id, name: p.name, value: p.value };
  },
});

export const variableUpdate = defineOp({
  type: "variable.update",
  summary: "Rename a variable or change its first value, which keeps its type.",
  params: VariableSchema.partial({ name: true, value: true }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    const variable = getVariable(draft, p.id);
    if (p.value !== undefined) {
      if (variableKind(p.value) !== variableKind(variable.value)) {
        throw new OpError("INVALID_TARGET", "A variable keeps its type");
      }
      variable.value = p.value;
    }
    if (p.name !== undefined) variable.name = p.name;
  },
});

export const variableDelete = defineOp({
  type: "variable.delete",
  summary: "Delete a variable that nothing uses any more.",
  params: z.strictObject({ id: VariableIdSchema }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    const variable = getVariable(draft, p.id);
    const uses = Object.values(draft.nodes).filter((n) =>
      variablesOf(n as RuneNode).has(p.id),
    ).length;
    if (uses > 0) throw new OpError("IN_USE", `"${variable.name}" is used by ${uses} element(s)`);
    delete draft.variables?.[p.id];
    if (draft.variables && Object.keys(draft.variables).length === 0) delete draft.variables;
  },
});

export const INTERACTION_OPS = [
  nodeSetInteractions,
  nodeSetBindings,
  pageSetOverlay,
  variableAdd,
  variableUpdate,
  variableDelete,
] as const;
