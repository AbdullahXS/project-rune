import { outputPages } from "./editorial/pages.ts";
import type { Issue } from "./integrity.ts";
import type { RuneDocument } from "./schema/document.ts";
import type { Action, Condition, VariableValue } from "./schema/interactions.ts";
import type { RuneNode } from "./schema/nodes.ts";

export type VariableKind = "text" | "number" | "switch";

export const variableKind = (value: VariableValue): VariableKind =>
  typeof value === "string" ? "text" : typeof value === "number" ? "number" : "switch";

/** What can be asked of a variable of each kind. */
export const COMPARISONS_FOR = {
  text: ["is", "is-not", "contains"],
  number: ["is", "is-not", "above", "below"],
  switch: ["is"],
} as const satisfies Record<VariableKind, readonly string[]>;

/** The elements whose text can follow a variable. */
export const showsVariable = (node: RuneNode): boolean =>
  node.type === "text" || node.type === "heading" || node.type === "link";

export const actionsOf = (node: Pick<RuneNode, "interactions">): Action[] =>
  (node.interactions?.click ?? []).flatMap((rule) => rule.actions);

export const conditionsOf = (node: Pick<RuneNode, "interactions" | "bind">): Condition[] => [
  ...(node.interactions?.click ?? []).flatMap((rule) => rule.when ?? []),
  ...(node.bind?.shown ? [node.bind.shown] : []),
];

/** The variables an element reads or changes. */
export function variablesOf(node: Pick<RuneNode, "interactions" | "bind">): Set<string> {
  const out = new Set<string>();
  for (const condition of conditionsOf(node)) for (const t of condition.tests) out.add(t.variable);
  for (const action of actionsOf(node)) if ("variable" in action) out.add(action.variable);
  if (node.bind?.text) out.add(node.bind.text);
  return out;
}

/** Pages that are published as pages of their own: no parent pages and no overlays. A project of nothing but overlays has them all. */
export function publishedPages(doc: RuneDocument): string[] {
  const all = outputPages(doc);
  const pages = all.filter((id) => !doc.pages[id]?.overlay);
  return pages.length > 0 ? pages : all;
}

/** Rules for what an element does when it is clicked and which variables it follows. */
export function interactionIssues(doc: RuneDocument, node: RuneNode): Issue[] {
  if (!node.interactions && !node.bind) return [];
  const out: Issue[] = [];
  const path = `nodes.${node.id}`;
  const add = (code: string, message: string) => out.push({ code, message, path });
  if (node.type === "root") {
    add("interaction", "A page itself cannot be clicked or hidden");
    return out;
  }
  const kindOf = (id: string): VariableKind | null => {
    const variable =
      doc.variables && Object.hasOwn(doc.variables, id) ? doc.variables[id] : undefined;
    if (!variable) {
      add("missing-variable", `Variable ${id} does not exist`);
      return null;
    }
    return variableKind(variable.value);
  };
  const matches = (id: string, value: VariableValue) => {
    const kind = kindOf(id);
    if (kind && kind !== variableKind(value)) add("variable-kind", `A ${kind} variable is needed`);
    return kind;
  };
  for (const { tests } of conditionsOf(node)) {
    for (const test of tests) {
      const kind = matches(test.variable, test.value);
      if (kind && !(COMPARISONS_FOR[kind] as readonly string[]).includes(test.is)) {
        add("variable-kind", `"${test.is}" cannot be asked of a ${kind} variable`);
      }
    }
  }
  const needs = (id: string, wanted: VariableKind) => {
    const kind = kindOf(id);
    if (kind && kind !== wanted) add("variable-kind", `A ${wanted} variable is needed`);
  };
  for (const action of actionsOf(node)) {
    if (action.do === "open" || action.do === "swap") {
      const page = Object.hasOwn(doc.pages, action.pageId) ? doc.pages[action.pageId] : undefined;
      if (!page?.overlay) add("missing-overlay", `Page ${action.pageId} is not an overlay`);
    } else if (action.do === "set") matches(action.variable, action.value);
    else if (action.do === "add") needs(action.variable, "number");
    else if (action.do === "toggle") needs(action.variable, "switch");
    else if (action.do === "mode") {
      const group =
        doc.modeGroups && Object.hasOwn(doc.modeGroups, action.groupId)
          ? doc.modeGroups[action.groupId]
          : undefined;
      if (!group?.modes.some((m) => m.id === action.modeId)) {
        add("missing-mode", `Mode ${action.modeId} does not exist`);
      }
    }
  }
  if (node.bind?.text) {
    kindOf(node.bind.text);
    if (!showsVariable(node)) add("interaction", `A ${node.type} cannot show a variable`);
  }
  return out;
}

export function variableIssues(doc: RuneDocument): Issue[] {
  return Object.entries(doc.variables ?? {}).flatMap(([key, variable]) =>
    variable.id === key
      ? []
      : [{ code: "id-mismatch", message: `Variable key ${key} ≠ id ${variable.id}` }],
  );
}
