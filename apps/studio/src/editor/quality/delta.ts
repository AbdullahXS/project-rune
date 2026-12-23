/**
 * Sends the worker only what changed. Its copy keeps the identity of everything else, which is how
 * it knows what it has already checked, and the editor never copies a large document twice.
 */
import type { RuneDocument } from "@rune/document";

export interface DocumentDelta {
  /** Top-level fields that changed, except `nodes`. */
  fields: Partial<RuneDocument>;
  nodes: RuneDocument["nodes"];
  removed: string[];
}

export function documentDelta(previous: RuneDocument, next: RuneDocument): DocumentDelta {
  const fields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(next)) {
    if (key !== "nodes" && previous[key as keyof RuneDocument] !== value) fields[key] = value;
  }
  const nodes: RuneDocument["nodes"] = {};
  const removed: string[] = [];
  if (previous.nodes !== next.nodes) {
    for (const [id, node] of Object.entries(next.nodes)) {
      if (previous.nodes[id] !== node) nodes[id] = node;
    }
    for (const id of Object.keys(previous.nodes)) if (!next.nodes[id]) removed.push(id);
  }
  return { fields, nodes, removed };
}

export function applyDelta(doc: RuneDocument, delta: DocumentDelta): RuneDocument {
  const nodes = { ...doc.nodes, ...delta.nodes };
  for (const id of delta.removed) delete nodes[id];
  return { ...doc, ...delta.fields, nodes };
}
