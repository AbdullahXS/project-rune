import { type RuneDocument, setOf, variantLabel, variantOf } from "@rune/document";

/** Components that can stand among other elements, as choices grouped by their set. */
export function placeable(doc: RuneDocument, without: ReadonlySet<string>) {
  return Object.values(doc.components ?? {})
    .filter((c) => !without.has(c.id) && doc.nodes[c.rootId]?.type !== "section")
    .map((c) => {
      const set = setOf(doc, c.id);
      const variant = set && variantOf(set, c.id);
      return set && variant
        ? { value: c.id, label: variantLabel(set, variant), group: set.name }
        : { value: c.id, label: c.name };
    });
}
