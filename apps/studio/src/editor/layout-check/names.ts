import type { RuneDocument } from "@rune/document";
import type { ArrangementKind } from "@rune/quality";

export const KIND_LABEL: Record<ArrangementKind, string> = {
  overlap: "Overlapping",
  covered: "Covered",
  cut: "Cut off",
  unsafe: "Outside the safe area",
};

/** What a person would call an element: its name, else its words, else its kind. */
export function elementName(doc: RuneDocument, nodeId: string): string {
  const node = doc.nodes[nodeId];
  if (!node) return "Element";
  const props = node.props as { text?: string; label?: string };
  const words = (props.text ?? props.label ?? "").replace(/\s+/g, " ").trim();
  const short = words.length > 28 ? `${words.slice(0, 27)}…` : words;
  return node.name || short || node.type[0]!.toUpperCase() + node.type.slice(1);
}
