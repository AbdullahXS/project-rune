/** Wording and fixing of findings. */
import { commit, type Operation, type RuneDocument } from "@rune/document";
import type { Finding, RuleId, Severity } from "@rune/quality";

export const SEVERITY_LABEL: Record<Severity, string> = {
  error: "Must fix",
  warning: "Should fix",
  info: "Suggestions",
};

export const RULE_LABEL: Record<RuleId, string> = {
  contrast: "Hard to read colours",
  "image-alt": "Image without a description",
  "empty-image": "Empty image",
  "missing-h1": "No main heading",
  "multiple-h1": "More than one main heading",
  "heading-order": "Heading levels skip",
  "empty-content": "Empty element",
  "icon-button-name": "Icon button without a name",
  "placeholder-link": "Link goes nowhere yet",
  "broken-link": "Broken link",
  "page-title": "Page title",
  "duplicate-title": "Two pages share a title",
  "page-description": "Search description",
  "image-weight": "Heavy image",
  "image-dimensions": "Image too small or too large",
  overflow: "Sticks out of the screen",
  "small-text": "Text too small",
  "tap-target": "Too small to tap",
  "broken-reference": "Missing item",
  "raw-color": "Colour outside the brand",
  "raw-spacing": "Spacing outside the system",
  "motion-conflict": "Motion effects clash",
};

/**
 * One list of operations for every fixable finding. A fix that no longer applies after the ones
 * before it is left out rather than failing the whole step.
 */
export function combineFixes(
  doc: RuneDocument,
  findings: readonly Finding[],
): { ops: Operation[]; count: number } {
  const ops: Operation[] = [];
  let working = doc;
  let count = 0;
  for (const finding of findings) {
    if (!finding.fix?.length) continue;
    const result = commit(working, finding.fix, { actor: "user" });
    if (!result.ok || result.patches.length === 0) continue;
    working = result.doc;
    ops.push(...finding.fix);
    count++;
  }
  return { ops, count };
}

/** The component that contains a node, when it is not on a page. */
export function componentOf(doc: RuneDocument, nodeId: string): string | null {
  let at = doc.nodes[nodeId];
  while (at?.parentId) at = doc.nodes[at.parentId];
  if (!at) return null;
  const rootId = at.id;
  return Object.values(doc.components ?? {}).find((c) => c.rootId === rootId)?.id ?? null;
}

export function pageOf(doc: RuneDocument, nodeId: string): string | null {
  let at = doc.nodes[nodeId];
  while (at?.parentId) at = doc.nodes[at.parentId];
  return doc.pageOrder.find((id) => doc.pages[id]?.rootId === at?.id) ?? null;
}
