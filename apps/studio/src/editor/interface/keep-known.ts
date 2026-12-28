import type { Condition, NodeSpec, RuneDocument } from "@rune/document";

/**
 * Pasted elements may come from another project: whatever they do with variables, modes or overlays
 * that this one does not have is left out.
 */
export function keepKnown(doc: RuneDocument, spec: NodeSpec): NodeSpec {
  const variable = (id: string, value?: unknown) => {
    const found = Object.hasOwn(doc.variables ?? {}, id) ? doc.variables?.[id] : undefined;
    return Boolean(found && (value === undefined || typeof found.value === typeof value));
  };
  const mode = (groupId: string, modeId: string) =>
    Object.hasOwn(doc.modeGroups ?? {}, groupId) &&
    doc.modeGroups?.[groupId]?.modes.some((m) => m.id === modeId);
  const condition = (c: Condition) => c.tests.every((t) => variable(t.variable, t.value));
  const { modes, interactions, bind, children, ...rest } = spec;
  const kept = Object.fromEntries(Object.entries(modes ?? {}).filter(([g, m]) => mode(g, m)));
  const click = (interactions?.click ?? []).flatMap((rule) => {
    if (rule.when && !condition(rule.when)) return [];
    const actions = rule.actions.filter((a) => {
      if (a.do === "open" || a.do === "swap") {
        return Object.hasOwn(doc.pages, a.pageId) && doc.pages[a.pageId]?.overlay !== undefined;
      }
      if (a.do === "mode") return mode(a.groupId, a.modeId);
      if (a.do === "set") return variable(a.variable, a.value);
      if (a.do === "add") return variable(a.variable, 0);
      if (a.do === "toggle") return variable(a.variable, false);
      return true;
    });
    return actions.length > 0 ? [{ ...rule, actions }] : [];
  });
  const follows = {
    ...(bind?.shown && condition(bind.shown) && { shown: bind.shown }),
    ...(bind?.text && variable(bind.text) && { text: bind.text }),
  };
  return {
    ...rest,
    ...(Object.keys(kept).length > 0 && { modes: kept }),
    ...(click.length > 0 && { interactions: { click } }),
    ...(Object.keys(follows).length > 0 && { bind: follows }),
    ...(children && { children: children.map((c) => keepKnown(doc, c)) }),
  };
}
